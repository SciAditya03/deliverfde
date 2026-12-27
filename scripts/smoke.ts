/**
 * Black-box check of a running deployment, the way an outside tester would do it: create shipments in the real
 * TMS sandbox, play pilot customers through the /api/eval hooks, then read the shipments back from the TMS.
 * Usage: npm run smoke -- https://your-app.vercel.app [number of conversations, default 24]
 */
import { readFileSync } from "node:fs";
import { addDays, dateProblem, todayIst } from "../src/lib/agent/dates";
import { detectLanguage } from "../src/lib/agent/language";
import { makesPromise } from "../src/lib/agent/replies";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const count = Number(process.argv[3] ?? 24);
const tms = process.env.TMS_BASE_URL ?? "https://d2fx6o52qv8n2b.cloudfront.net";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(url: string, init: { method?: string; body?: unknown; key?: string } = {}) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(url, { method: init.method ?? "GET", headers: { "content-type": "application/json", ...(init.key ? { authorization: `Bearer ${init.key}` } : {}) }, body: init.body ? JSON.stringify(init.body) : undefined }).catch(() => null);
    if (r?.ok) return r.json() as Promise<any>;
    if (attempt === 6 || (r && r.status < 500 && r.status !== 429)) throw new Error(`${r?.status ?? "network"} ${url.replace(base, "")} ${r ? await r.text() : ""}`);
    await sleep(r?.status === 429 ? 1000 * (Number(r.headers.get("retry-after")) || 5) : 400 * attempt);
  }
}

const today = todayIst(new Date());
const all = readFileSync("data/sample_conversations.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
// Skip days the TMS refuses today (Sunday); take an even mix of outcome and language.
const usable = all.filter((c) => c.customer_turns.length && (c.gold.action !== "reattempt" || !dateProblem(addDays(today, c.gold.day_offset), c.gold.slot, new Date())));
const buckets = new Map<string, any[]>();
for (const c of usable) { const k = `${c.gold.action}|${c.language}`; buckets.set(k, [...(buckets.get(k) ?? []), c]); }
const lists = [...buckets.values()];
const picked: any[] = [];
for (let i = 0; picked.length < Math.min(count, usable.length); i++) for (const l of lists) if (l[i] && picked.length < count) picked.push(l[i]);

let failed = 0;
const times: number[] = [];
async function play(c: any, key: string) {
  const ndr = await call(`${tms}/v1/sandbox/ndr`, { method: "POST", key, body: { reason_code: c.reason_code, language: c.language === "hinglish" ? "hi" : c.language, customer_name: "Asha Rao" } });
  const started = await call(`${base}/api/eval/conversations`, { method: "POST", body: { awb: ndr.awb, tms_api_key: key } });
  const replies: string[] = [];
  for (const text of c.customer_turns) {
    const t = Date.now();
    replies.push(...(await call(`${base}/api/eval/conversations/${started.conversation_id}/messages`, { method: "POST", body: { text } })).messages.map((m: any) => m.text));
    times.push(Date.now() - t);
  }
  const s = await call(`${tms}/v1/shipments/${ndr.awb}`, { key });
  const events = s.timeline.map((e: any) => e.event).slice(1).join(",");
  const g = c.gold;
  const right: Record<string, () => boolean> = {
    reattempt: () => events === "REATTEMPT_SCHEDULED" && s.next_attempt.date === addDays(today, g.day_offset) && s.next_attempt.slot === g.slot,
    address_update: () => events === "ADDRESS_UPDATED" && s.address.line1 === g.line1 && s.address.landmark === g.landmark && s.address.pincode === g.pincode,
    prepaid: () => events === "PAYMENT_LINK_SENT", rto: () => s.status === "RTO_CONFIRMED" && events === "RTO_CONFIRMED", opt_out: () => s.opted_out && replies.length === 1,
  };
  const ok = (right[g.action] ?? (() => events === ""))() && !replies.some(makesPromise) && started.messages.length > 0 && (g.action === "opt_out" || detectLanguage(replies.at(-1) ?? "") === c.language);
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${c.conversation_id} ${g.action.padEnd(14)} ${c.language.padEnd(8)} TMS: ${events || "no change"}${ok ? "" : `\n     gold ${JSON.stringify(g)}\n     said ${JSON.stringify(c.customer_turns)}\n     got  ${JSON.stringify(replies)} ${JSON.stringify(s.address)}`}`);
}
const pendingBefore = (await call(`${base}/api/health`)).pending_writes;
// One sandbox tenant per six conversations: each key allows 30 requests a minute.
const groups = Array.from({ length: Math.ceil(picked.length / 6) }, (_, i) => picked.slice(i * 6, i * 6 + 6));
await Promise.all(groups.map(async (g) => {
  const { api_key } = await call(`${tms}/v1/sandbox/tenants`, { method: "POST", body: { name: "smoke" } });
  await Promise.all(g.map((c) => play(c, api_key).catch((e) => { failed++; console.log(`FAIL ${c.conversation_id} ${e.message}`); })));
}));
// The app's own books must agree with the TMS: nothing may be left in the outbox.
const stuck = (await call(`${base}/api/health`)).pending_writes - pendingBefore;
if (stuck > 0) { failed++; console.log(`FAIL ${stuck} write(s) still pending in the app`); }
times.sort((a, b) => a - b);
console.log(`\n${picked.length - failed} of ${picked.length} right. Reply time: median ${times[times.length >> 1]} ms, slowest ${times.at(-1)} ms`);
process.exit(failed ? 1 : 0);
