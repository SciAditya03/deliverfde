import { config } from "./config";
import { migrations } from "./schema";

/**
 * One tiny query interface over two drivers:
 *  - DATABASE_URL set  -> node-postgres (Neon, Supabase, any Postgres)
 *  - not set           -> PGlite, a real Postgres compiled to WASM, for local dev and tests
 * The SQL is identical for both.
 */
type Row = Record<string, any>;
interface Driver {
  query(sql: string, params: unknown[]): Promise<Row[]>;
  exec(sql: string): Promise<void>;
}

async function connect(): Promise<Driver> {
  let driver: Driver;
  if (config.databaseUrl) {
    const { Pool } = await import("pg");
    const local = /localhost|127\.0\.0\.1|sslmode=disable/.test(config.databaseUrl);
    const pool = new Pool({
      connectionString: config.databaseUrl,
      max: 5,
      idleTimeoutMillis: 10_000,
      ssl: local ? undefined : { rejectUnauthorized: process.env.DATABASE_SSL_NO_VERIFY !== "true" },
    });
    pool.on("error", (e) => console.error("postgres pool error", e.message));
    driver = {
      query: async (sql, params) => (await pool.query(sql, params as any[])).rows,
      exec: async (sql) => void (await pool.query(sql)),
    };
  } else {
    if (process.env.VERCEL) throw new Error("DATABASE_URL is not set. Attach a Postgres database to this project.");
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite(process.env.PGLITE_DIR || undefined);
    driver = {
      query: async (sql, params) => (await db.query<Row>(sql, params)).rows,
      exec: async (sql) => void (await db.exec(sql)),
    };
  }
  await migrate(driver);
  return driver;
}

async function migrate(driver: Driver) {
  await driver.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz DEFAULT now())");
  const done = new Set((await driver.query("SELECT id FROM schema_migrations", [])).map((r) => r.id));
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    // One multi-statement string = one implicit transaction. The lock serialises cold starts;
    // the primary-key insert makes a second runner fail and roll back instead of half-applying.
    try {
      await driver.exec(
        `SELECT pg_advisory_xact_lock(7242026); INSERT INTO schema_migrations (id) VALUES ('${m.id}'); ${m.sql}`,
      );
    } catch (e) {
      const applied = await driver.query("SELECT 1 FROM schema_migrations WHERE id = $1", [m.id]);
      if (!applied.length) throw e;
    }
  }
}

// Survives Next.js hot reloads and is shared by all route bundles in one process.
const globalDb = globalThis as unknown as { __ndrDb?: Promise<Driver> };

function driver() {
  globalDb.__ndrDb ??= connect().catch((e) => {
    globalDb.__ndrDb = undefined; // let the next request retry
    throw e;
  });
  return globalDb.__ndrDb;
}

export async function query<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await (await driver()).query(sql, params)) as T[];
}
export async function one<T = Row>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await query<T>(sql, params))[0];
}
/** Pass JSON values as `$n::jsonb` with this helper, so both drivers treat them the same way. */
export const json = (value: unknown) => JSON.stringify(value ?? null);
