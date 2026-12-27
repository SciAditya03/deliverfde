import { one, query } from "../db";

/**
 * The TMS allows 30 requests per minute per key. Serverless instances share no memory, so the
 * limiter lives in Postgres: one row per key, one atomic UPDATE per request (GCRA algorithm).
 *
 * `tat` is the time at which the key would be "fully recovered". Each request pushes it forward by
 * INTERVAL. A request may run at once while tat is less than BURST intervals ahead.
 * Worst case in any 60 seconds: BURST + 60 / INTERVAL = 6 + 24 = 30 requests.
 */
const INTERVAL = 2.5; // seconds
const BURST = 6;
const BACKGROUND_BURST = 2;

/** Reserves one request. Returns the milliseconds to wait first, or null if that exceeds maxWaitMs. */
export async function reserve(keyId: string, maxWaitMs: number, background = false): Promise<number | null> {
  const allowance = ((background ? BACKGROUND_BURST : BURST) - 1) * INTERVAL;
  await query("INSERT INTO rate_limits (key_hash, tat) VALUES ($1, clock_timestamp()) ON CONFLICT DO NOTHING", [keyId]);
  const row = await one<{ wait: number }>(
    `UPDATE rate_limits
        SET tat = greatest(tat, clock_timestamp()) + make_interval(secs => $2::float8)
      WHERE key_hash = $1
        AND greatest(tat, clock_timestamp()) - clock_timestamp()
            <= make_interval(secs => $3::float8 + $4::float8)
      RETURNING extract(epoch FROM tat - clock_timestamp())::float8 - $2::float8 - $3::float8 AS wait`,
    [keyId, INTERVAL, allowance, Math.max(0, maxWaitMs) / 1000],
  );
  return row ? Math.max(0, row.wait * 1000) : null;
}

/** The server said 429: nobody using this key may send until Retry-After has passed. */
export async function penalise(keyId: string, retryAfterSeconds: number) {
  await query(
    `UPDATE rate_limits
        SET tat = greatest(tat, clock_timestamp() + make_interval(secs => $2::float8))
      WHERE key_hash = $1`,
    [keyId, Math.min(60, retryAfterSeconds) + (BURST - 1) * INTERVAL],
  );
}

/** Same algorithm for our own public endpoints. Returns false when the caller should get a 429. */
export async function allow(key: string, perMinute: number, burst: number): Promise<boolean> {
  const interval = 60 / perMinute;
  await query("INSERT INTO rate_limits (key_hash, tat) VALUES ($1, clock_timestamp()) ON CONFLICT DO NOTHING", [key]);
  const row = await one(
    `UPDATE rate_limits SET tat = greatest(tat, clock_timestamp()) + make_interval(secs => $2::float8)
      WHERE key_hash = $1 AND greatest(tat, clock_timestamp()) - clock_timestamp() <= make_interval(secs => $3::float8) RETURNING key_hash`,
    [key, interval, (burst - 1) * interval],
  );
  return Boolean(row);
}
