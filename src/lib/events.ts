import { json, query } from "./db";

/** Appends to the per-shipment timeline. The table is append-only (enforced by a trigger). */
export async function addEvent(
  tenantId: string,
  caseId: string | null,
  type: string,
  title: string,
  actor: string,
  detail: Record<string, unknown> = {},
) {
  await query("INSERT INTO events (tenant_id, case_id, type, title, detail, actor) VALUES ($1,$2,$3,$4,$5::jsonb,$6)", [
    tenantId, caseId, type, title, json(detail), actor,
  ]);
}
