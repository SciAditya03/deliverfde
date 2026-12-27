import { config } from "./config";
import { one, query } from "./db";

/** A rescue = a fix the customer confirmed AND the TMS accepted. It is not a delivery: the courier still has to go. */
const RESCUED = "c.outcome IN ('rescheduled','address_updated','prepaid')";
export type Source = "live" | "eval" | "all";
const scope = (alias: string) => `($1 = 'all' OR ${alias}.tenant_id IN (SELECT id FROM tenants WHERE kind = $1))`;

export async function overview(source: Source) {
  const n = (await one(
    `SELECT count(*)::int AS total_ndr,
            count(*) FILTER (WHERE n.tms_status = 'open')::int AS open_ndr,
            count(c.contacted_at)::int AS contacted,
            count(c.first_reply_at)::int AS replied,
            count(*) FILTER (WHERE c.state = 'RESOLVED')::int AS resolved,
            count(*) FILTER (WHERE ${RESCUED})::int AS rescued,
            count(*) FILTER (WHERE c.outcome = 'rto')::int AS rto,
            count(*) FILTER (WHERE c.state = 'FAILED')::int AS not_recovered,
            count(*) FILTER (WHERE c.outcome = 'opted_out')::int AS opted_out,
            count(*) FILTER (WHERE c.state = 'ESCALATED' OR c.mode = 'human')::int AS with_desk,
            count(*) FILTER (WHERE c.id IS NOT NULL AND c.state NOT IN ('RESOLVED','FAILED','ESCALATED') AND c.mode = 'bot')::int AS in_progress,
            (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM c.resolved_at - c.contacted_at)) FILTER (WHERE c.resolved_at IS NOT NULL))::float8 AS median_seconds_to_resolve,
            (avg(extract(epoch FROM c.resolved_at - c.contacted_at)) FILTER (WHERE c.resolved_at IS NOT NULL))::float8 AS avg_seconds_to_resolve
       FROM ndr_cases n LEFT JOIN conversations c ON c.case_id = n.id WHERE ${scope("n")}`,
    [source],
  ))!;
  const cost = (await one(
    `SELECT (SELECT coalesce(sum(l.cost_inr),0)::float8 FROM llm_calls l JOIN conversations c ON c.id = l.conversation_id WHERE ${scope("c")}) AS llm_inr,
            (SELECT count(*)::int FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.meta->>'kind' IN ('opening','reminder') AND ${scope("c")}) AS proactive`,
    [source],
  ))!;
  const totalCost = cost.llm_inr + cost.proactive * config.proactiveMessageInr;
  return {
    ...n,
    rescued_pct: n.contacted ? n.rescued / n.contacted : null,
    reply_pct: n.contacted ? n.replied / n.contacted : null,
    savings_inr: n.rescued * config.rtoCostInr,
    cost_inr: totalCost,
    cost_per_rescue_inr: n.rescued ? totalCost / n.rescued : null,
    assumptions: { rto_cost_inr: config.rtoCostInr, proactive_message_inr: config.proactiveMessageInr, llm: config.llm.enabled ? config.llm.model : null },
  };
}

export async function analytics(source: Source) {
  const group = (expr: string, contactedOnly: boolean) =>
    query(
      `SELECT ${expr} AS label, count(*)::int AS total, count(c.contacted_at)::int AS contacted, count(*) FILTER (WHERE ${RESCUED})::int AS rescued,
              count(*) FILTER (WHERE c.outcome = 'rto')::int AS rto
         FROM ndr_cases n LEFT JOIN conversations c ON c.case_id = n.id WHERE ${scope("n")} ${contactedOnly ? "AND c.contacted_at IS NOT NULL" : ""}
        GROUP BY 1 ORDER BY 2 DESC, 1`,
      [source],
    );
  const [summary, reasons, languages, brands, cities, outcomes, daily, engines, tms] = await Promise.all([
    overview(source),
    group("n.reason_code", false),
    group("c.language", true),
    group("n.brand", false),
    group("n.address->>'city'", false),
    query(`SELECT coalesce(c.outcome, 'in_progress') AS label, count(*)::int AS total FROM conversations c WHERE c.contacted_at IS NOT NULL AND ${scope("c")} GROUP BY 1 ORDER BY 2 DESC`, [source]),
    query(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
              count(c.id) FILTER (WHERE (c.contacted_at AT TIME ZONE 'Asia/Kolkata')::date = d.day)::int AS contacted,
              count(c.id) FILTER (WHERE (c.resolved_at AT TIME ZONE 'Asia/Kolkata')::date = d.day AND ${RESCUED})::int AS rescued
         FROM generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 13, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') AS d(day)
         LEFT JOIN conversations c ON ${scope("c")} AND c.contacted_at IS NOT NULL
        GROUP BY d.day ORDER BY d.day`,
      [source],
    ),
    query(`SELECT coalesce(m.meta->>'engine','template') AS label, count(*)::int AS total FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.sender = 'agent' AND ${scope("c")} GROUP BY 1 ORDER BY 2 DESC`, [source]),
    query(`SELECT w.status AS label, count(*)::int AS total, sum(w.attempts)::int AS attempts FROM tms_writes w WHERE ${scope("w")} GROUP BY 1 ORDER BY 2 DESC`, [source]),
  ]);
  return { summary, reasons, languages, brands, cities, outcomes, daily, engines, tms };
}

const SORTS: Record<string, string> = { attempted_at: "n.attempted_at", cod_amount: "n.cod_amount", customer: "n.customer_name", brand: "n.brand", activity: "c.last_message_at" };
export interface CaseFilters { source: Source; q?: string; reason?: string; status?: string; brand?: string; language?: string; sort?: string; dir?: string; page: number; per_page: number }

export async function listCases(f: CaseFilters) {
  const where = [scope("n")];
  const params: unknown[] = [f.source];
  const add = (sql: string, value: unknown) => { params.push(value); where.push(sql.replaceAll("?", `$${params.length}`)); };
  if (f.q) add("(n.awb ILIKE ? OR n.ndr_id ILIKE ? OR n.customer_name ILIKE ? OR n.address->>'pincode' ILIKE ?)", `%${f.q.replace(/[%_\\]/g, "\\$&")}%`);
  if (f.reason) add("n.reason_code = ?", f.reason);
  if (f.brand) add("n.brand = ?", f.brand);
  if (f.language) add("c.language = ?", f.language);
  const STATUS: Record<string, string> = {
    not_contacted: "c.contacted_at IS NULL", in_progress: "c.contacted_at IS NOT NULL AND c.mode = 'bot' AND c.state NOT IN ('RESOLVED','FAILED','ESCALATED')",
    needs_attention: "(c.state = 'ESCALATED' OR c.mode = 'human')", rescued: RESCUED, rto: "c.outcome = 'rto'", not_recovered: "c.state = 'FAILED'", contacted: "c.contacted_at IS NOT NULL",
  };
  if (f.status && STATUS[f.status]) where.push(STATUS[f.status]);
  const from = `FROM ndr_cases n LEFT JOIN conversations c ON c.case_id = n.id WHERE ${where.join(" AND ")}`;
  const total = (await one<{ n: number }>(`SELECT count(*)::int AS n ${from}`, params))!.n;
  const order = `${SORTS[f.sort ?? ""] ?? "n.attempted_at"} ${f.dir === "asc" ? "ASC" : "DESC"} NULLS LAST, n.id`;
  const rows = await query(
    `SELECT n.id, n.ndr_id, n.awb, n.brand, n.reason_code, n.courier_remark, n.attempt_no, n.attempted_at, n.payment_mode, n.cod_amount, n.customer_name, n.phone_masked, n.address, n.tms_status, n.reattempt,
            c.id AS conversation_id, c.state, c.outcome, c.mode, c.language, c.last_message_at, c.escalation_reason, c.assigned_to, c.origin
       ${from} ORDER BY ${order} LIMIT ${f.per_page} OFFSET ${(f.page - 1) * f.per_page}`,
    params,
  );
  return { rows, total, page: f.page, per_page: f.per_page, next_page: f.page * f.per_page < total ? f.page + 1 : null };
}

export async function caseDetail(id: string) {
  const row = await one(
    `SELECT n.*, to_jsonb(c) - 'lock_until' AS conversation, t.kind AS source, EXISTS (SELECT 1 FROM opt_outs o WHERE o.tenant_id = n.tenant_id AND o.phone_hash = n.phone_hash) AS opted_out
       FROM ndr_cases n JOIN tenants t ON t.id = n.tenant_id LEFT JOIN conversations c ON c.case_id = n.id WHERE n.id = $1`, [id]);
  if (!row) return undefined;
  delete row.phone_hash;
  const conversationId = row.conversation?.id ?? null;
  const [messages, events, actions, writes] = await Promise.all([
    query("SELECT id::int AS id, sender, text, meta, created_at FROM messages WHERE conversation_id = $1 ORDER BY id", [conversationId]),
    query("SELECT id::int AS id, type, title, detail, actor, created_at FROM events WHERE case_id = $1 ORDER BY id", [id]),
    query("SELECT id::int AS id, tool, input, output, ok, duration_ms, created_at FROM agent_actions WHERE conversation_id = $1 ORDER BY id", [conversationId]),
    query("SELECT id::int AS id, action, payload, idempotency_key, status, attempts, last_error, actor, created_at, completed_at FROM tms_writes WHERE case_id = $1 ORDER BY id", [id]),
  ]);
  return { ...row, messages, events, actions, writes };
}

export const activity = (source: Source, limit: number) =>
  query(
    `SELECT e.id::int AS id, e.type, e.title, e.detail, e.actor, e.created_at, n.id AS case_id, n.awb, n.brand, n.customer_name
       FROM events e JOIN ndr_cases n ON n.id = e.case_id WHERE ${scope("e")} AND e.type <> 'agent.decided' ORDER BY e.id DESC LIMIT ${Math.min(200, limit)}`, [source]);
