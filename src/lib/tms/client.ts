import { config } from "../config";
import { fingerprint } from "../crypto";
import { log } from "../privacy";
import { penalise, reserve } from "./limiter";

/** Raised for a definite answer from the TMS (4xx) or when the time budget ran out (status 0). */
export class TmsError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: any = null,
    readonly attempts = 0,
  ) {
    super(message);
  }
  /** We do not know whether the write happened. The same idempotency key must be used again. */
  get uncertain() {
    return this.status === 0;
  }
}

export interface RequestOptions {
  body?: unknown;
  idempotencyKey?: string;
  /** Total time allowed, including waits and retries. */
  budgetMs?: number;
  /** Background work leaves room in the rate limit for live conversations. */
  background?: boolean;
}

const ATTEMPT_TIMEOUT_MS = 10_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Exponential backoff with full jitter: 0..0.4s, 0..0.8s ... capped at 5s. */
const backoff = (attempt: number) => 100 + Math.random() * Math.min(5_000, 400 * 2 ** (attempt - 1));

/**
 * The only function that talks to the TMS.
 *  - 5xx, timeouts and dropped connections: retry with backoff
 *  - 429: wait Retry-After, and slow down every other instance using the same key
 *  - other 4xx: a definite answer, never retried
 * A write without an Idempotency-Key is refused here, because retrying it could double-book a courier.
 */
export async function tmsRequest<T = any>(
  apiKey: string,
  method: "GET" | "POST",
  path: string,
  options: RequestOptions = {},
): Promise<{ data: T; attempts: number }> {
  if (method === "POST" && !options.idempotencyKey) throw new Error("TMS writes need an idempotency key");
  const deadline = Date.now() + (options.budgetMs ?? 45_000);
  const keyId = fingerprint(apiKey);
  let lastError = "no attempt made";
  let attempt = 0;

  while (Date.now() < deadline) {
    const slotWait = await reserve(keyId, deadline - Date.now(), options.background);
    if (slotWait === null) {
      lastError = "rate limit budget exhausted";
      break;
    }
    if (slotWait > 0) await sleep(slotWait);
    attempt++;
    let wait = backoff(attempt);
    try {
      const response = await fetch(config.tmsBaseUrl + path, {
        method,
        headers: {
          authorization: `Bearer ${apiKey}`,
          accept: "application/json",
          ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
          ...(options.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(Math.max(1_000, Math.min(ATTEMPT_TIMEOUT_MS, deadline - Date.now()))),
        cache: "no-store",
      });
      const text = await response.text(); // a dropped connection can also surface here
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        if (response.ok) throw new Error("invalid JSON from TMS"); // truncated body: outcome unknown, retry
      }
      if (response.ok) return { data, attempts: attempt };
      if (response.status === 429) {
        const seconds = Number(response.headers.get("retry-after")) || 5;
        wait = seconds * 1000 + Math.random() * 500;
        await penalise(keyId, seconds);
        lastError = "HTTP 429";
      } else if (response.status >= 500 || response.status === 408) {
        lastError = `HTTP ${response.status}`;
      } else {
        throw new TmsError(errorText(data) || `HTTP ${response.status}`, response.status, data, attempt);
      }
    } catch (e) {
      if (e instanceof TmsError) throw e;
      lastError = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    }
    log("warn", "tms retry", { method, path: path.split("?")[0], attempt, reason: lastError });
    if (Date.now() + wait >= deadline) break;
    await sleep(wait);
  }
  throw new TmsError(`TMS unavailable (${lastError})`, 0, null, attempt);
}

function errorText(data: any): string {
  const e = data?.error ?? data?.message ?? data?.detail;
  return typeof e === "string" ? e : (e?.message ?? (e ? JSON.stringify(e) : ""));
}
