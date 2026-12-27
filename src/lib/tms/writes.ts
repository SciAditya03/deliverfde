import { json, one, query } from "../db";
import { fingerprint } from "../crypto";
import { addEvent } from "../events";
import { tmsRequest, TmsError } from "./client";
import { tenantById } from "./tenants";

export type WriteAction = "reattempt" | "address" | "payment-mode" | "rto" | "opt-out";
export interface WriteResult {
  status: "succeeded" | "rejected" | "pending";
  error?: string;
  response?: any;
  attempts: number;
  /** True when an identical write had already succeeded, so nothing was sent. */
  duplicate?: boolean;
}
interface WriteRow {
  id: number;
  tenant_id: string;
  case_id: string;
  action: WriteAction;
  payload: any;
  idempotency_key: string;
  status: "pending" | "succeeded" | "rejected" | "dead";
  attempts: number;
  last_error: string | null;
  response: any;
  actor: string;
}

const MAX_ATTEMPTS = 40; // HTTP attempts across all sweeps, then a person has to look
const TITLES: Record<WriteAction, string> = {
  reattempt: "Re-attempt scheduled in TMS",
  address: "Address updated in TMS",
  "payment-mode": "Switched to prepaid in TMS",
  rto: "RTO confirmed in TMS",
  "opt-out": "Opt-out recorded in TMS",
};

/**
 * Transactional outbox. The write and its idempotency key are stored BEFORE the TMS is called, so
 *  - a repeated "yes" finds the finished row and sends nothing,
 *  - a lost response is retried with the same key, which the TMS de-duplicates,
 *  - a crash or an outage leaves a pending row that the sweeper finishes later.
 * The key is derived from the content plus a revision number: repeating the latest decision reuses its key,
 * while a real change of mind (evening -> morning -> evening) gets a new one and replaces the booking in the TMS.
 */
export async function writeToTms(args: {
  tenantId: string;
  caseId: string;
  ndrId: string;
  awb: string;
  action: WriteAction;
  payload: Record<string, unknown>;
  actor: string;
  budgetMs?: number;
}): Promise<WriteResult> {
  // For a re-attempt only date and slot identify the decision: a different note must not book twice.
  // Stored with sorted keys, because Postgres does not keep the key order of a jsonb value.
  const identity = (p: any) => json(args.action === "reattempt" ? [p.date, p.slot] : Object.entries(p).sort());
  const latest = await one<WriteRow>("SELECT * FROM tms_writes WHERE case_id = $1 AND action = $2 ORDER BY id DESC LIMIT 1", [args.caseId, args.action]);
  const same = latest && identity(latest.payload) === identity(args.payload);
  if (latest?.status === "pending" && !same) {
    // Its response may be lost although it was accepted. A newer write could be overtaken by its retry.
    return { status: "rejected", error: "An earlier change is still being sent to the TMS", attempts: 0 };
  }
  const revisions = (await one<{ n: number }>("SELECT count(*)::int AS n FROM tms_writes WHERE case_id = $1 AND action = $2", [args.caseId, args.action]))!.n;
  const idempotencyKey = same ? latest.idempotency_key : `ndr-${args.ndrId}-${args.action}-${fingerprint(identity(args.payload)).slice(0, 16)}-${revisions + 1}`;
  await query(
    `INSERT INTO tms_writes (tenant_id, case_id, action, payload, idempotency_key, actor)
     VALUES ($1,$2,$3,$4::jsonb,$5,$6) ON CONFLICT DO NOTHING`,
    [args.tenantId, args.caseId, args.action, json(args.payload), idempotencyKey, args.actor],
  );
  const row = (await one<WriteRow>("SELECT * FROM tms_writes WHERE tenant_id = $1 AND idempotency_key = $2", [
    args.tenantId,
    idempotencyKey,
  ]))!;
  if (row.status === "succeeded") return { status: "succeeded", response: row.response, attempts: 0, duplicate: true };
  return send(row, args.awb, args.budgetMs ?? 45_000);
}

async function send(row: WriteRow, awb: string, budgetMs: number, background = false): Promise<WriteResult> {
  // Claim the row so that the sweeper and a live request never send it at the same time.
  const claimed = await one(
    `UPDATE tms_writes SET lock_until = now() + make_interval(secs => $2::float8)
      WHERE id = $1 AND (lock_until IS NULL OR lock_until < now()) RETURNING id`,
    [row.id, budgetMs / 1000 + 15],
  );
  if (!claimed) return { status: "pending", attempts: 0, error: "already being sent" };
  const tenant = await tenantById(row.tenant_id);
  let accepted: { data: any; attempts: number };
  try {
    accepted = await tmsRequest(tenant.apiKey, "POST", `/v1/shipments/${encodeURIComponent(awb)}/${row.action}`, {
      body: row.payload,
      idempotencyKey: row.idempotency_key,
      budgetMs,
      background,
    });
  } catch (e) {
    const err = e instanceof TmsError ? e : new TmsError(String(e), 0);
    const total = row.attempts + err.attempts;
    const status = !err.uncertain ? "rejected" : total >= MAX_ATTEMPTS ? "dead" : "pending";
    await finish(row.id, status, err.attempts, err.message, err.body);
    const title =
      status === "rejected" ? `TMS rejected ${row.action}` : status === "dead" ? `TMS write gave up: ${row.action}` : `TMS unavailable, ${row.action} queued`;
    if (status !== "pending" || row.attempts === 0)
      await addEvent(row.tenant_id, row.case_id, "tms.write_failed", title, row.actor, { action: row.action, error: err.message, attempts: total });
    if (status === "dead")
      await query("UPDATE conversations SET mode = 'human', state = 'ESCALATED', escalation_reason = 'TMS write failed repeatedly' WHERE case_id = $1", [row.case_id]);
    return { status: err.uncertain ? "pending" : "rejected", error: err.message, response: err.body, attempts: err.attempts };
  }
  // Outside the try: an error of our own after the TMS said yes must never be recorded as a TMS failure.
  const { data, attempts } = accepted;
  await finish(row.id, "succeeded", attempts, null, data);
  await applyToCase(row, data);
  await addEvent(row.tenant_id, row.case_id, "tms.write", TITLES[row.action], row.actor, {
    action: row.action, payload: row.payload, attempts, idempotency_key: row.idempotency_key,
  });
  return { status: "succeeded", response: data, attempts };
}

async function finish(id: number, status: string, attempts: number, error: string | null, response: unknown) {
  await query(
    `UPDATE tms_writes SET status = $2, attempts = attempts + $3, last_error = $4, response = $5::jsonb, lock_until = NULL,
            completed_at = CASE WHEN $2 = 'pending' THEN NULL ELSE now() END WHERE id = $1`,
    [id, status, attempts, error, json(response)],
  );
}

/** Mirrors a confirmed write into our copy of the shipment. Runs only after the TMS said yes. */
async function applyToCase(row: WriteRow, response: any) {
  const set: Record<WriteAction, [string, unknown[]]> = {
    reattempt: ["reattempt = $2::jsonb, tms_status = 'closed'", [json(row.payload)]],
    address: ["address = address || $2::jsonb", [json(row.payload)]],
    "payment-mode": ["payment_mode = $2", [response?.payment_mode ?? "PREPAID"]],
    rto: ["tms_status = 'closed'", []],
    "opt-out": ["tms_status = tms_status", []], // nothing to mirror: opt_outs already has it
  };
  const [sql, params] = set[row.action];
  await query(`UPDATE ndr_cases SET ${sql}, updated_at = now() WHERE id = $1`, [row.case_id, ...params]);
}

/** Finishes writes that were interrupted by an outage. Called from the scheduled tick. */
export async function sweepWrites(limit = 5): Promise<{ case_id: string; action: WriteAction; result: WriteResult }[]> {
  const rows = await query<WriteRow & { awb: string }>(
    `SELECT w.*, c.awb FROM tms_writes w JOIN ndr_cases c ON c.id = w.case_id
      WHERE w.status = 'pending' AND (w.lock_until IS NULL OR w.lock_until < now()) ORDER BY w.created_at LIMIT $1`,
    [limit],
  );
  const out = [];
  for (const row of rows) out.push({ case_id: row.case_id, action: row.action, result: await send(row, row.awb, 20_000, true) });
  return out;
}
