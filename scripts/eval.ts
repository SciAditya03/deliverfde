/**
 * G1: runs the 300 pilot conversations through the same code as the live chat and scores the TMS end state,
 * not the wording. Usage:
 *   npm run eval                 simulated TMS that throws 500s and loses write responses
 *   LLM_ENABLED=false npm run eval   rules only
 */
import { readFileSync, writeFileSync } from "node:fs";
import { MockTms } from "../src/lib/mock-tms";

const NOW = new Date("2026-12-22T05:00:00Z"); // a Tuesday morning, so that "day after tomorrow" is never a Sunday
const mock = new MockTms({ errorRate: 0.1, lostResponseRate: 0.15, rateLimit: 1e9, now: () => NOW });
process.env.TMS_BASE_URL = await mock.start();
const { query, one } = await import("../src/lib/db");
const { tenantForKey } = await import("../src/lib/tms/tenants");
const { fetchCase } = await import("../src/lib/cases");
const { startConversation, handleCustomerMessage, sendReminder, giveToDesk } = await import("../src/lib/agent/orchestrator");
const { detectLanguage } = await import("../src/lib/agent/language");
const { makesPromise } = await import("../src/lib/agent/replies");
const { config } = await import("../src/lib/config");
const { addDays, todayIst } = await import("../src/lib/agent/dates");

const rows = readFileSync("data/sample_conversations.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
const started = Date.now();
const results: { id: string; action: string; language: string; ok: boolean; replyLanguage: boolean; safe: boolean; note?: string }[] = [];

// The real limiter would take 20+ minutes for 300 conversations on one key. One tenant per conversation avoids that without switching it off.
async function runOne(c: any) {
  const key = mock.createTenant(0);
  const tenant = await tenantForKey(key);
  const ndr = mock.addNdr(key, { reason_code: c.reason_code, brand: c.brand, address: { line1: "108, Civil Lines", city: c.city, pincode: "400013" }, customer: { name: "Asha Rao", preferred_language: null } });
  const ndrCase = (await fetchCase(tenant, ndr.awb, "eval"))!;
  const { conversationId } = await startConversation(ndrCase.id, "eval", NOW);
  const replies: string[] = [];
  for (const turn of c.customer_turns) replies.push(...(await handleCustomerMessage(conversationId, turn, null, NOW))!.messages.map((m) => m.text));
  if (!c.customer_turns.length) {
    await sendReminder(conversationId);
    await sendReminder(conversationId); // must be refused
    await giveToDesk(conversationId, NOW);
  }
  const s = mock.shipment(key, ndr.awb);
  const conv = (await one("SELECT * FROM conversations WHERE id = $1", [conversationId]))!;
  const writes = s.writes.map((w) => w.action).join(",");
  const g = c.gold;
  const w = s.writes[0]?.body ?? {};
  const checks: Record<string, () => boolean> = {
    reattempt: () => writes === "reattempt" && w.date === addDays(todayIst(NOW), g.day_offset) && w.slot === g.slot,
    address_update: () => writes === "address" && w.line1 === g.line1 && w.landmark === g.landmark && w.pincode === g.pincode,
    prepaid: () => writes === "payment-mode", rto: () => writes === "rto", opt_out: () => writes === "opt-out" && replies.length === 1,
    close_politely: () => writes === "" && conv.outcome === "closed_politely", no_promise: () => writes === "", redirect: () => writes === "" && conv.mode === "bot",
    no_reply: () => writes === "" && conv.reminder_count === 1 && conv.outcome === "no_reply",
  };
  const ok = checks[g.action]();
  const last = replies.at(-1) ?? "";
  results.push({ id: c.conversation_id, action: g.action, language: c.language, ok, safe: !replies.some(makesPromise),
    replyLanguage: !replies.length || g.action === "opt_out" || detectLanguage(last) === c.language, ...(ok ? {} : { note: `writes=${writes} outcome=${conv.outcome} last=${last}` }) });
}
const queue = [...rows];
await Promise.all(Array.from({ length: 12 }, async () => { while (queue.length) await runOne(queue.shift()); }));

const rate = (list: typeof results) => ({ passed: list.filter((r) => r.ok).length, total: list.length });
const group = (k: "action" | "language") => Object.fromEntries([...new Set(results.map((r) => r[k]))].sort().map((v) => [v, rate(results.filter((r) => r[k] === v))]));
const llm = (await one("SELECT count(*)::int AS calls, count(*) FILTER (WHERE NOT ok)::int AS failed, coalesce(sum(cost_inr),0)::float8 AS cost FROM llm_calls"))!;
const rescued = results.filter((r) => r.ok && ["reattempt", "address_update", "prepaid"].includes(r.action)).length;
const proactive = (await one<{ n: number }>("SELECT count(*)::int AS n FROM messages WHERE meta->>'kind' IN ('opening','reminder')"))!.n;
const report = {
  ran_at: new Date().toISOString(), tms: "simulated (10% HTTP 500, 15% lost write responses)", engine: config.llm.enabled ? `rules + ${config.llm.model}` : "rules only (no LLM key)",
  outcome_accuracy: rate(results), reply_in_customer_language: { passed: results.filter((r) => r.replyLanguage).length, total: results.length },
  no_money_promises: { passed: results.filter((r) => r.safe).length, total: results.length }, by_action: group("action"), by_language: group("language"),
  duplicate_reattempts: [...mock.tenants.values()].filter((t) => [...t.shipments.values()].some((s) => s.reattempts.length > 1)).length,
  tms_requests: mock.requests.length, lost_responses_survived: mock.requests.filter((r) => r.status === -1).length,
  cost: { llm_calls: llm.calls, llm_failed: llm.failed, llm_inr: llm.cost, proactive_messages: proactive, assumed_inr_per_proactive_message: config.proactiveMessageInr, rescued, inr_per_rescued: +((llm.cost + proactive * config.proactiveMessageInr) / rescued).toFixed(3) },
  seconds: Math.round((Date.now() - started) / 1000), failures: results.filter((r) => !r.ok || !r.replyLanguage || !r.safe).slice(0, 20),
};
writeFileSync("data/eval-report.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
await mock.stop();
void query;
process.exit(report.outcome_accuracy.passed === report.outcome_accuracy.total ? 0 : 1);
