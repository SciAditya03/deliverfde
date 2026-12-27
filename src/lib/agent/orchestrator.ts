import { addEvent, brandConfig, isOptedOut, type BrandConfig, type CaseRow } from "../cases";
import { json, one, query } from "../db";
import { log, looksLikeAddress } from "../privacy";
import type { WriteResult } from "../tms/writes";
import { openingLanguage } from "./language";
import { askLlm, shouldAskLlm } from "./llm";
import { decide, nextQuestion, summary, formatAddress, type CaseInfo, type Decision, type PolicyContext } from "./policy";
import { dateLabel, greeting, say, slotName, type Reply, type ReplyKey } from "./replies";
import { readWithRules } from "./rules";
import * as tools from "./tools";
import { canMove, newMemory, type AgentState, type Language, type Memory, type Plan, type Understanding } from "./types";

export interface Conversation {
  id: string; case_id: string; tenant_id: string; origin: string; state: AgentState; outcome: string | null; mode: "bot" | "human";
  language: Language; memory: Memory; reminder_count: number; escalation_reason: string | null; assigned_to: string | null;
  contacted_at: string | null; first_reply_at: string | null; last_message_at: string | null; resolved_at: string | null;
}
export interface OutMessage { id: number; text: string; options: string[] }

const TERMINAL: AgentState[] = ["RESOLVED", "ESCALATED", "FAILED"];

async function load(id: string) {
  const conversation = await one<Conversation>("SELECT * FROM conversations WHERE id = $1", [id]);
  if (!conversation) return undefined;
  const ndrCase = (await one<CaseRow>("SELECT * FROM ndr_cases WHERE id = $1", [conversation.case_id]))!;
  return { conversation, ndrCase, brand: await brandConfig(ndrCase.brand) };
}
type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;

/** One writer per conversation, across all serverless instances. The lock expires if an instance dies. */
async function withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const until = Date.now() + 90_000;
  for (;;) {
    const got = await one("UPDATE conversations SET lock_until = now() + interval '150 seconds' WHERE id = $1 AND (lock_until IS NULL OR lock_until < now()) RETURNING id", [id]);
    if (got) break;
    if (Date.now() > until) throw new Error("Conversation is busy");
    await new Promise((r) => setTimeout(r, 150));
  }
  try {
    return await fn();
  } finally {
    await query("UPDATE conversations SET lock_until = NULL WHERE id = $1", [id]);
  }
}

async function setState(l: Loaded, to: AgentState) {
  const from = l.conversation.state;
  if (from === to) return;
  if (!canMove(from, to)) throw new Error(`Illegal state change ${from} -> ${to}`);
  await query("UPDATE conversations SET state = $2 WHERE id = $1", [l.conversation.id, to]);
  l.conversation.state = to;
}

async function addMessage(conversationId: string, sender: "agent" | "customer" | "ops", text: string, meta: Record<string, unknown> = {}, clientId: string | null = null) {
  const row = await one<{ id: number }>(
    "INSERT INTO messages (conversation_id, sender, text, meta, client_id) VALUES ($1,$2,$3,$4::jsonb,$5) ON CONFLICT DO NOTHING RETURNING id::int AS id",
    [conversationId, sender, text, json(meta), clientId],
  );
  if (row) await query("UPDATE conversations SET last_message_at = now() WHERE id = $1", [conversationId]);
  return row?.id;
}

/** The single exit for agent messages: nothing is ever sent to a customer who opted out. */
async function send(l: Loaded, text: string, options: string[], meta: Record<string, unknown> = {}): Promise<OutMessage[]> {
  if (!text || (meta.kind !== "opt_out" && (await isOptedOut(l.ndrCase)))) return [];
  const id = await addMessage(l.conversation.id, "agent", text, { ...meta, options });
  return [{ id: id!, text, options }];
}

const toolContext = (l: Loaded, now: Date, actor = "agent"): tools.ToolContext => ({ conversationId: l.conversation.id, case: l.ndrCase, actor, now });

function caseInfo(c: CaseRow): CaseInfo {
  const items = c.items.map((i) => (i.qty > 1 ? `${i.name} × ${i.qty}` : i.name)).join(", ") || "your item";
  return { brand: c.brand, awb: c.awb, reason: c.reason_code, item: items, items, amount: c.cod_amount, paymentMode: c.payment_mode, address: c.address };
}
const policyContext = (l: Loaded, now: Date): PolicyContext => ({ now, language: l.conversation.language, info: caseInfo(l.ndrCase), allowed: l.brand.allowed_actions });
const render = (replies: Reply[], language: Language) => replies.map((r) => say(r.key, language, r.params)).join(" ");

/* ------------------------------------------------------------------ start ---------------------------- */

/** Creates the conversation for an NDR and sends the opening message. Safe to call twice: the customer is greeted once. */
export async function startConversation(caseId: string, origin: string, now = new Date()): Promise<{ conversationId: string; messages: OutMessage[]; created: boolean }> {
  const inserted = await one<{ id: string }>(
    "INSERT INTO conversations (case_id, tenant_id, origin, memory) SELECT id, tenant_id, $2, $3::jsonb FROM ndr_cases WHERE id = $1 ON CONFLICT (case_id) DO NOTHING RETURNING id",
    [caseId, origin, json(newMemory())],
  );
  const id = inserted?.id ?? (await one<{ id: string }>("SELECT id FROM conversations WHERE case_id = $1", [caseId]))?.id;
  if (!id) throw new Error("NDR case not found");
  return withLock(id, async () => {
    const l = (await load(id))!;
    if (l.conversation.state !== "CREATED") {
      // Already started. Repeat the opening to the caller (not to the customer) unless the customer opted out.
      const first = await one<any>("SELECT id::int AS id, text, meta FROM messages WHERE conversation_id = $1 AND sender = 'agent' ORDER BY id LIMIT 1", [id]);
      const quiet = !first || (await isOptedOut(l.ndrCase));
      return { conversationId: id, created: false, messages: quiet ? [] : [{ id: first.id, text: first.text, options: first.meta.options ?? [] }] };
    }
    if (await isOptedOut(l.ndrCase)) {
      await setState(l, "FAILED");
      await query("UPDATE conversations SET outcome = 'opted_out' WHERE id = $1", [id]);
      await addEvent(l.ndrCase.tenant_id, l.ndrCase.id, "contact.blocked", "Not contacted: customer opted out earlier", "agent");
      return { conversationId: id, messages: [], created: true };
    }
    await setState(l, "ANALYSING");
    const ctx = toolContext(l, now);
    await Promise.all([tools.get_ndr_details(ctx), tools.get_order_details(ctx)]);
    const c = l.ndrCase;
    l.conversation.language = openingLanguage(c.preferred_language, c.address.city ?? "", l.brand.languages);
    const lang = l.conversation.language;
    const info = caseInfo(c);
    const key = `open_${c.reason_code}` as ReplyKey;
    const pay = /prepaid/i.test(c.payment_mode) ? "prepaid" : `₹${c.cod_amount} COD`;
    const params = { brand: c.brand, item: info.item, pay: c.reason_code === "COD_NOT_READY" ? `₹${c.cod_amount}` : pay };
    const body = say(isKnownReason(c.reason_code) ? key : "open_CUSTOMER_NOT_REACHABLE", lang, params);
    const text = [greeting(l.brand.tone, lang, c.customer_name.split(" ")[0]), body, say("stop_line", lang)].join(" ");
    const first = nextQuestion(newMemory(), policyContext(l, now)); // sets what we are waiting for, and the buttons
    let messages: OutMessage[] = [];
    await tools.initiate_customer_contact(ctx, lang, async () => {
      messages = await send(l, text, first.options, { kind: "opening", engine: "template" });
      return text;
    });
    await query("UPDATE conversations SET language = $2, memory = $3::jsonb, contacted_at = now() WHERE id = $1", [id, lang, json(first.memory)]);
    await setState(l, "CONTACT_PENDING");
    await addEvent(c.tenant_id, c.id, "customer.contacted", "Customer contacted on chat", "agent", { language: lang, origin });
    return { conversationId: id, messages, created: true };
  });
}
const isKnownReason = (r: string) => ["CUSTOMER_NOT_REACHABLE", "ADDRESS_ISSUE", "FUTURE_DELIVERY_REQUESTED", "CUSTOMER_REFUSED", "COD_NOT_READY"].includes(r);

/* ------------------------------------------------------------------ one customer message -------------- */

/** Delivers one customer message and returns the agent's replies once all TMS writes have finished. */
export async function handleCustomerMessage(id: string, text: string, clientId: string | null = null, now = new Date()): Promise<{ messages: OutMessage[] } | undefined> {
  if (!(await one("SELECT 1 AS x FROM conversations WHERE id = $1", [id]))) return undefined;
  return withLock(id, async () => {
    const l = (await load(id))!;
    const { conversation: conv, ndrCase: c } = l;
    const messageId = await addMessage(id, "customer", text, {}, clientId);
    if (!messageId) {
      // The channel delivered the same message twice: return what we answered the first time.
      const again = await query<any>(
        `SELECT id::int AS id, text, meta FROM messages WHERE conversation_id = $1 AND sender = 'agent'
          AND id > (SELECT id FROM messages WHERE conversation_id = $1 AND client_id = $2)
          AND id < coalesce((SELECT min(id) FROM messages WHERE conversation_id = $1 AND sender = 'customer'
                              AND id > (SELECT id FROM messages WHERE conversation_id = $1 AND client_id = $2)), 9e18) ORDER BY id`,
        [id, clientId],
      );
      return { messages: again.map((m) => ({ id: m.id, text: m.text, options: m.meta.options ?? [] })) };
    }
    await query("UPDATE conversations SET first_reply_at = coalesce(first_reply_at, now()) WHERE id = $1", [id]);
    await addEvent(c.tenant_id, c.id, "message.received", "Customer replied", "customer");
    if (await isOptedOut(c)) return { messages: [] };

    let u = readWithRules(text, { awaiting: conv.memory.awaiting, now });
    const stop = u.signals.includes("stop");
    if (conv.mode === "human" && !stop) return { messages: [] }; // a person is handling it; STOP still works
    if (!stop && shouldAskLlm(text, u))
      u = await askLlm(text, u, { awaiting: conv.memory.awaiting, now, reason: c.reason_code, conversationId: id, known: { name: c.customer_name, address: c.address } });
    if (u.language && l.brand.languages.includes(u.language)) conv.language = u.language;

    // Waiting for a person (soft hand-over): the agent stays quiet unless the message is a clear request.
    const actionable = u.dayOffset !== undefined || u.slot || u.address || u.signals.some((s) => ["prepaid", "rto", "not_ordered", "stop", "sensitive", "asap"].includes(s)) || (u.signals.includes("yes") && conv.memory.awaiting === "confirm");
    if (conv.state === "ESCALATED" && conv.outcome !== "no_reply" && !actionable) return { messages: [] };

    // After a polite close we promised not to write again: answer only if there is something to answer.
    const talks = actionable || u.signals.some((s) => ["yes", "want", "human", "wrong_address", "discount", "ask_order", "ask_identity", "ask_when", "received", "paid"].includes(s));
    if (conv.outcome === "closed_politely" && conv.state === "FAILED" && !talks) return { messages: [] };

    if (conv.state !== "CUSTOMER_REPLIED") await setState(l, "CUSTOMER_REPLIED");
    const messages = await act(l, u, now);
    await query("UPDATE conversations SET language = $2, memory = $3::jsonb WHERE id = $1", [id, conv.language, json(conv.memory)]);
    return { messages };
  });
}

async function act(l: Loaded, u: Understanding, now: Date): Promise<OutMessage[]> {
  const { conversation: conv, ndrCase: c } = l;
  const lang = conv.language;
  const ctx = toolContext(l, now);
  const meta = { engine: u.engine };

  // A confirmed plan is still waiting for the TMS: finish that first, with the same idempotency keys.
  if (conv.memory.queued && !u.signals.includes("stop")) return execute(l, conv.memory.queued, [], meta, now, true);

  let pincode: PolicyContext["pincode"];
  if (u.address?.pincode) {
    const check = await tools.validate_address(ctx, u.address.pincode);
    pincode = { pincode: u.address.pincode, serviceable: check.serviceable, city: check.city };
  }
  const d = decide(u, conv.memory, { ...policyContext(l, now), pincode });
  conv.memory = d.memory;
  await addEvent(c.tenant_id, c.id, "agent.decided", d.why, "agent", { understood_by: u.engine, signals: u.signals, ...(u.slot ? { slot: u.slot } : {}), ...(u.dayOffset !== undefined ? { day_offset: u.dayOffset } : {}) });
  const text = render(d.replies, lang);

  if (d.effect === "opt_out") return optOut(l, ctx, text);
  if (d.effect === "close") {
    const sent = await send(l, text, [], meta);
    if (conv.outcome && conv.memory.done && Object.keys(conv.memory.done).length) await setState(l, "RESOLVED");
    else {
      await setState(l, "FAILED");
      await query("UPDATE conversations SET outcome = 'closed_politely' WHERE id = $1", [conv.id]);
      await addEvent(c.tenant_id, c.id, "conversation.closed", "Closed politely, nothing written to the TMS", "agent");
    }
    return sent;
  }
  if (d.effect === "escalate") return escalate(l, ctx, d, text, meta);
  if (d.plan) return execute(l, d.plan, d.replies, meta, now, false);

  const waiting = d.memory.awaiting === "confirm" && Object.keys(d.memory.draft).length > 0;
  if (waiting) await setState(l, "AWAITING_CONFIRMATION");
  else if (Object.keys(d.memory.done).length && !Object.keys(d.memory.draft).length) await setState(l, "RESOLVED");
  return send(l, text, d.options, meta);
}

async function optOut(l: Loaded, ctx: tools.ToolContext, text: string) {
  const { conversation: conv, ndrCase: c } = l;
  const sent = await send(l, text, [], { kind: "opt_out", engine: "rules" }); // confirmed once, then silence
  await query("INSERT INTO opt_outs (tenant_id, phone_hash) VALUES ($1,$2) ON CONFLICT DO NOTHING", [c.tenant_id, c.phone_hash]);
  await addEvent(c.tenant_id, c.id, "customer.opted_out", "Customer opted out: no more messages", "customer");
  if (Object.keys(conv.memory.done).length) await setState(l, "RESOLVED");
  else {
    await setState(l, "FAILED");
    await query("UPDATE conversations SET outcome = 'opted_out' WHERE id = $1", [conv.id]);
  }
  await tools.update_tms_status(ctx, "opt-out", {}); // queued and retried if the TMS is down; we are already silent
  return sent;
}

async function escalate(l: Loaded, ctx: tools.ToolContext, d: Pick<Decision, "reason" | "soft">, text: string, meta: Record<string, unknown>) {
  const sent = await send(l, text, [], { ...meta, kind: "handover" });
  await tools.escalate_to_human(ctx, d.reason ?? "Needs a person", Boolean(d.soft));
  await setState(l, "ESCALATED");
  await query("UPDATE conversations SET outcome = coalesce(outcome, 'handed_over') WHERE id = $1", [l.conversation.id]);
  return sent;
}

/* ------------------------------------------------------------------ write-back ------------------------ */

async function execute(l: Loaded, plan: Plan, notes: Reply[], meta: Record<string, unknown>, now: Date, retry: boolean): Promise<OutMessage[]> {
  const { conversation: conv, ndrCase: c } = l;
  const lang = conv.language;
  const ctx = toolContext(l, now);
  if (!retry) await tools.confirm_customer_intent(ctx, plan);
  await setState(l, "RESOLVING");

  // Address first, so that the re-attempt goes to the right place.
  const steps: [keyof Plan, () => Promise<WriteResult>][] = [];
  if (plan.address) steps.push(["address", () => tools.update_delivery_address(ctx, plan.address!)]);
  if (plan.prepaid) steps.push(["prepaid", () => tools.update_tms_status(ctx, "payment-mode", { mode: "prepaid" })]);
  if (plan.reattempt) steps.push(["reattempt", () => tools.reschedule_delivery(ctx, plan.reattempt!)]);
  if (plan.rto) steps.push(["rto", () => tools.update_tms_status(ctx, "rto", plan.rto!)]);

  const done: Reply[] = [];
  for (const [name, runStep] of steps) {
    const result = await runStep();
    if (result.status === "pending") {
      conv.memory.queued = plan;
      conv.memory.draft = {};
      log("warn", "tms write queued", { action: name, error: result.error });
      return send(l, render([...notes, ...done, { key: "queued" }], lang), [], meta);
    }
    if (result.status === "rejected") {
      conv.memory.draft = {};
      delete conv.memory.queued;
      if (name === "address" && /pin ?code|serviceable/i.test(result.error ?? "")) {
        conv.memory.draft = { address: { ...plan.address, pincode: undefined } };
        conv.memory.awaiting = "pincode";
        await setState(l, "CUSTOMER_REPLIED");
        return send(l, render([...notes, { key: "unserviceable", params: { pincode: plan.address!.pincode } }], lang), [], meta);
      }
      return escalate(l, ctx, { reason: `TMS rejected ${name}: ${result.error}` }, render([...notes, ...done, { key: "write_rejected" }], lang), meta);
    }
    done.push(...confirmationOf(name, plan, conv.memory, l, now, result.response));
  }
  conv.memory.draft = {};
  delete conv.memory.queued;
  conv.memory.unclear = 0;
  conv.memory.awaiting = "open";
  const outcome = plan.rto ? "rto" : plan.reattempt || conv.memory.done.reattempt ? "rescheduled" : plan.address ? "address_updated" : "prepaid";
  if (!plan.reattempt && !plan.rto && !conv.memory.done.reattempt) done.push({ key: "offer_slot" });
  await tools.close_ndr_case(ctx, outcome);
  await setState(l, "RESOLVED");
  return send(l, render([...notes, ...(retry ? [{ key: "late_success" } as Reply] : []), ...done], lang), [], { ...meta, kind: "resolution" });
}

/** Marks a step as done in memory and returns the sentence that tells the customer. */
function confirmationOf(name: keyof Plan, plan: Plan, memory: Memory, l: Loaded, now: Date, response: any): Reply[] {
  const lang = l.conversation.language;
  if (name === "address") {
    memory.done.address = true;
    l.ndrCase.address = { ...l.ndrCase.address, ...plan.address };
    return [{ key: "done_address", params: { address: formatAddress(plan.address!) } }];
  }
  if (name === "prepaid") {
    memory.done.prepaid = true;
    l.ndrCase.payment_mode = "PREPAID";
    const link = response?.payment_link; // from the TMS, never composed by us
    return [{ key: "done_prepaid", params: { amount: l.ndrCase.cod_amount } }, ...(typeof link === "string" ? [{ key: "payment_link", params: { link } } as Reply] : [])];
  }
  if (name === "rto") {
    memory.done.rto = true;
    delete memory.done.reattempt;
    return [{ key: "done_rto" }];
  }
  const { date, slot } = plan.reattempt!;
  memory.done.reattempt = { date, slot };
  return [{ key: "done_reattempt", params: { date: dateLabel(date, lang, now), slot: slotName(slot, lang) } }];
}

/** After the sweeper got a queued write through: finish the plan and tell the customer. */
export async function resumeQueued(conversationId: string, now = new Date()) {
  return withLock(conversationId, async () => {
    const l = await load(conversationId);
    if (!l?.conversation.memory.queued || l.conversation.mode === "human") return;
    await execute(l, l.conversation.memory.queued, [], { engine: "template" }, now, true);
    await query("UPDATE conversations SET memory = $2::jsonb WHERE id = $1", [conversationId, json(l.conversation.memory)]);
  });
}

/* ------------------------------------------------------------------ silence and ops actions ----------- */

/** One reminder, ever. The CHECK (reminder_count <= 1) in the schema backs this up. */
export async function sendReminder(conversationId: string, actor = "agent"): Promise<boolean> {
  return withLock(conversationId, async () => {
    const l = await load(conversationId);
    if (!l || TERMINAL.includes(l.conversation.state) || l.conversation.mode === "human") return false;
    const claimed = await one("UPDATE conversations SET reminder_count = 1 WHERE id = $1 AND reminder_count = 0 RETURNING id", [conversationId]);
    if (!claimed) return false;
    const info = caseInfo(l.ndrCase);
    const sent = await send(l, say("reminder", l.conversation.language, { brand: info.brand, item: info.item }), [], { kind: "reminder", engine: "template" });
    await addEvent(l.ndrCase.tenant_id, l.ndrCase.id, "customer.reminded", "Reminder sent (only one is allowed)", actor);
    return sent.length > 0;
  });
}

export async function giveToDesk(conversationId: string, now = new Date()) {
  return withLock(conversationId, async () => {
    const l = await load(conversationId);
    if (!l || TERMINAL.includes(l.conversation.state) || l.conversation.mode === "human") return false;
    await tools.escalate_to_human(toolContext(l, now), "No reply after one reminder", true);
    await setState(l, "ESCALATED");
    await query("UPDATE conversations SET outcome = 'no_reply' WHERE id = $1", [conversationId]);
    return true;
  });
}

export async function takeOver(conversationId: string, actor: string) {
  return withLock(conversationId, async () => {
    const l = await load(conversationId);
    if (!l) return false;
    await query("UPDATE conversations SET mode = 'human', assigned_to = $2 WHERE id = $1", [conversationId, actor]);
    await addEvent(l.ndrCase.tenant_id, l.ndrCase.id, "ops.takeover", "Ops took over the conversation", actor);
    return true;
  });
}

export async function releaseToAgent(conversationId: string, actor: string) {
  return withLock(conversationId, async () => {
    const l = await load(conversationId);
    if (!l) return false;
    await query("UPDATE conversations SET mode = 'bot', assigned_to = NULL WHERE id = $1", [conversationId]);
    if (l.conversation.state === "ESCALATED") await setState(l, Object.keys(l.conversation.memory.done).length ? "RESOLVED" : "CUSTOMER_REPLIED");
    await addEvent(l.ndrCase.tenant_id, l.ndrCase.id, "ops.release", "Conversation given back to the agent", actor);
    return true;
  });
}

export async function sendOpsMessage(conversationId: string, text: string, actor: string): Promise<"sent" | "opted_out" | "not_found"> {
  const l = await load(conversationId);
  if (!l) return "not_found";
  if (await isOptedOut(l.ndrCase)) return "opted_out";
  if (l.conversation.mode !== "human") await takeOver(conversationId, actor);
  await addMessage(conversationId, "ops", text, { by: actor });
  await addEvent(l.ndrCase.tenant_id, l.ndrCase.id, "message.ops", "Ops replied to the customer", actor);
  return "sent";
}

/** A write decided by the desk (after a call, for example). Uses the same tools, guards and outbox as the agent. */
export async function opsWrite(conversationId: string, plan: Plan, actor: string, now = new Date()): Promise<WriteResult> {
  return withLock(conversationId, async () => {
    const l = (await load(conversationId))!;
    const ctx = toolContext(l, now, actor);
    let result: WriteResult = { status: "rejected", error: "Nothing to do", attempts: 0 };
    if (plan.address) {
      const check = await tools.validate_address(ctx, plan.address.pincode);
      if (!check.serviceable) return { status: "rejected", error: `Pincode ${plan.address.pincode} is not serviceable`, attempts: 0 };
      result = await tools.update_delivery_address(ctx, { ...plan.address, city: check.city ?? plan.address.city });
    } else if (plan.prepaid) result = await tools.update_tms_status(ctx, "payment-mode", { mode: "prepaid" });
    else if (plan.reattempt) result = await tools.reschedule_delivery(ctx, plan.reattempt);
    else if (plan.rto) result = await tools.update_tms_status(ctx, "rto", plan.rto);
    if (result.status === "succeeded" && !result.duplicate) {
      const name = Object.keys(plan)[0] as keyof Plan;
      const replies = confirmationOf(name, plan, l.conversation.memory, l, now, result.response);
      l.conversation.memory.draft = {};
      delete l.conversation.memory.queued;
      await query("UPDATE conversations SET memory = $2::jsonb, state = 'RESOLVED' WHERE id = $1", [conversationId, json(l.conversation.memory)]);
      await tools.close_ndr_case(ctx, { address: "address_updated", prepaid: "prepaid", reattempt: "rescheduled", rto: "rto" }[name]);
      await send(l, render(replies, l.conversation.language), [], { kind: "resolution", engine: "template", by: actor });
    }
    return result;
  });
}
export { summary, looksLikeAddress };
