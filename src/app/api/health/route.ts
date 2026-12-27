import { config } from "@/lib/config";
import { one } from "@/lib/db";
import { route } from "@/lib/http";
export const dynamic = "force-dynamic";
export const GET = route(async () => {
  const s = await one("SELECT (SELECT count(*)::int FROM ndr_cases) AS cases, (SELECT max(last_run_at) FROM sync_state) AS last_sync, (SELECT count(*)::int FROM tms_writes WHERE status = 'pending') AS pending_writes");
  return { ok: true, database: config.databaseUrl ? "postgres" : "pglite (local)", llm: config.llm.enabled ? config.llm.model : "off (rules only)", eval_hooks: config.evalHooks, ...s };
});
