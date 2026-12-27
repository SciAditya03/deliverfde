import { cityOf } from "./address";
import { addDays, availableSlots, dateProblem, nearestSlot, todayIst } from "./dates";
import { calendarDate, dateLabel, lastDay, say, slotName, slotOption, type Reply } from "./replies";
import type { Awaiting, Draft, Language, Memory, Plan, Signal, Understanding } from "./types";

/**
 * The decision maker: a pure function from (what the customer said, what we remember, the rules of the
 * business) to (what to say, what to write). No I/O, no model, no clock of its own. Everything that costs
 * money or books a courier passes through here, and nothing is written before the customer said yes.
 */
export interface CaseInfo {
  brand: string;
  awb: string;
  reason: string;
  item: string;
  items: string;
  amount: number;
  paymentMode: string;
  address: { line1: string; landmark?: string; city: string; pincode: string };
}
export interface PolicyContext {
  now: Date;
  language: Language;
  info: CaseInfo;
  allowed: string[]; // brand config: reattempt, address, prepaid, rto
  /** Result of validate_address for a pincode in this message, if there was one. */
  pincode?: { pincode: string; serviceable: boolean; city?: string };
}
export interface Decision {
  memory: Memory;
  replies: Reply[];
  options: string[];
  plan?: Plan;
  effect?: "opt_out" | "close" | "escalate";
  /** Soft: waiting for a person, but the agent may still act on a clear request. */
  soft?: boolean;
  reason?: string;
  /** Short, factual explanation for the audit trail. */
  why: string;
}

export function summary(draft: Draft, ctx: PolicyContext): string {
  const { language: l, now, info } = ctx;
  const parts: string[] = [];
  if (draft.address?.line1) parts.push(say("sum_address", l, { address: formatAddress(draft.address) }));
  if (draft.prepaid) parts.push(say("sum_prepaid", l, { amount: info.amount }));
  if (draft.reattempt?.date && draft.reattempt.slot)
    parts.push(say("sum_reattempt", l, { date: dateLabel(draft.reattempt.date, l, now), slot: slotName(draft.reattempt.slot, l) }));
  if (draft.rto) parts.push(say("sum_rto", l));
  return parts.join("; ");
}
export const formatAddress = (a: { line1?: string; landmark?: string; city?: string; pincode?: string }) =>
  [a.line1, a.landmark && `(${a.landmark})`, a.city, a.pincode].filter(Boolean).join(", ").replace(", (", " (");

export function decide(u: Understanding, memory: Memory, ctx: PolicyContext): Decision {
  const { now, language: l, info } = ctx;
  const has = (...s: Signal[]) => s.some((x) => u.signals.includes(x));
  const m: Memory = structuredClone(memory);
  const notes: Reply[] = [];
  const stay = (over: Partial<Decision> & { why: string }): Decision => ({ memory: m, replies: [], options: [], ...over });

  // --- 1. Safety gates, before anything else -------------------------------------------------
  if (has("stop")) return stay({ effect: "opt_out", replies: [{ key: "opted_out" }], why: "Customer asked us to stop messaging" });
  if (has("sensitive"))
    return stay({ effect: "escalate", reason: "Legal, safety or courier conduct complaint", replies: [{ key: "handover_serious" }], why: "Sensitive topic: only a person may answer" });

  const actionable = u.dayOffset !== undefined || u.slot || u.address || has("prepaid", "wrong_address", "rto", "not_ordered", "asap", "any_slot");
  if (has("received", "paid") && u.dayOffset === undefined)
    return stay({ effect: "escalate", reason: has("paid") ? "Customer says the order is already paid" : "Customer says the order was already delivered", replies: [{ key: "handover_check" }], why: "Customer's claim contradicts the TMS" });
  if (has("human") && !actionable)
    return stay({ effect: "escalate", soft: true, reason: "Customer asked for a person", replies: [{ key: "handover" }], why: "Customer asked for a person" });
  if (has("abuse") && !actionable && !has("yes", "want", "discount"))
    return stay({ effect: "close", replies: [{ key: "close_politely" }], why: "Abusive message without a request: close politely, write nothing" });

  // --- 2. Merge what we just learned into the draft --------------------------------------------
  const before = JSON.stringify(m.draft);
  if (has("discount")) notes.push({ key: "note_no_promise" });
  if (has("no_attempt")) notes.push({ key: "note_no_attempt" });
  if (u.altPhone) m.draft.note = `Alternate contact: ${u.altPhone}`;
  else if (has("human") && actionable) m.draft.note = "Customer asked for a call before delivery";

  const wantsReturn = has("rto", "not_ordered") && u.dayOffset === undefined && !u.slot && !u.address && !has("prepaid");
  if (wantsReturn) m.draft = { rto: true, ...(has("not_ordered") || m.draft.notOrdered ? { notOrdered: true } : {}) };
  else {
    if (m.draft.rto && (actionable || has("want", "no"))) { delete m.draft.rto; delete m.draft.notOrdered; }

    if (u.address || has("wrong_address", "wrong_pincode") || (has("address_ok") && info.reason === "ADDRESS_ISSUE" && memory.awaiting !== "confirm" && !m.done.address)) {
      const a = (m.draft.address ??= {});
      if (u.address?.line1) a.line1 = u.address.line1;
      if (u.address?.street) a.line1 = a.line1 ? `${a.line1}, ${u.address.street}` : u.address.street;
      if (u.address?.landmark) a.landmark = u.address.landmark;
      if (u.address?.pincode && ctx.pincode?.serviceable) {
        a.pincode = u.address.pincode;
        a.city = ctx.pincode.city || cityOf(a.pincode) || info.address.city;
      }
      if (has("address_ok") && !a.line1 && memory.awaiting !== "confirm") a.line1 = info.address.line1;
      if (has("wrong_pincode") && a.pincode && !a.line1) {
        a.line1 = info.address.line1; // only the pincode was wrong: nothing else to collect
        a.noLandmark = true;
      }
      if (u.address && !u.address.badPincode && !a.line1 && (a.landmark || a.pincode) && !has("wrong_address") && memory.awaiting !== "line1") a.line1 = info.address.line1;
      if (has("wrong_address") && u.address?.pincode && !a.line1) a.line1 = info.address.line1; // "the pincode is wrong, it is 560038"
      if (a.line1 === info.address.line1 && !a.pincode && !u.address?.badPincode && !u.address?.pincode) {
        a.pincode = info.address.pincode; // only the landmark was missing
        a.city = info.address.city;
      }
    }
    if (m.draft.address?.line1 && m.draft.address.city) m.draft.address.line1 = m.draft.address.line1.replace(new RegExp(`[,\\s]+${m.draft.address.city}$`, "i"), "");
    if (m.draft.address && !m.draft.address.landmark && (has("no_landmark") || (memory.awaiting === "landmark" && has("no") && !u.address))) m.draft.address.noLandmark = true;

    if (has("prepaid")) {
      if (/prepaid/i.test(info.paymentMode) || m.done.prepaid) notes.push({ key: "note_already_prepaid" });
      else m.draft.prepaid = true;
    }

    // "Today works. Morning, afternoon or evening?" - "Yes please": take the first slot of that day and confirm it.
    const anyIsFine = has("any_slot") || (memory.awaiting === "slot" && has("yes"));
    if (u.dayOffset !== undefined || u.slot || has("asap") || anyIsFine) {
      const old = m.draft.reattempt ?? m.done.reattempt; // "evening instead" keeps the booked day
      let date = u.dayOffset !== undefined ? addDays(todayIst(now), u.dayOffset) : old?.date;
      let slot = u.slot ?? (u.dayOffset !== undefined && old?.date && old.date !== date ? old.slot : old?.slot);
      if (!date && has("asap")) ({ date, slot } = availableSlots(now).find((s) => !slot || s.slot === slot)!);
      else if (!date) date = nearestSlot(addDays(todayIst(now), 1), slot, now).date; // "evening is fine": propose the next working day
      if (!slot && (anyIsFine || has("asap"))) slot = availableSlots(now).find((s) => s.date === date)?.slot;
      const problem = dateProblem(date!, slot, now);
      if (problem) {
        notes.push({ key: `note_${problem}` });
        const next = nearestSlot(date!, slot, now);
        date = next.date;
        if (slot) slot = next.slot;
      }
      m.draft.reattempt = { date, slot };
    }
  }
  const changed = JSON.stringify(m.draft) !== before;
  const pending = Object.keys(m.draft).some((k) => k !== "note" && k !== "notOrdered");

  // --- 3. Brand rules and requests that contradict what is already booked ----------------------
  const wants: [boolean, string][] = [[!!m.draft.reattempt, "reattempt"], [!!m.draft.address, "address"], [!!m.draft.prepaid, "prepaid"], [!!m.draft.rto, "rto"]];
  const forbidden = wants.find(([on, action]) => on && !ctx.allowed.includes(action));
  if (forbidden) return stay({ effect: "escalate", reason: `${info.brand} does not allow the agent to do: ${forbidden[1]}`, replies: [...notes, { key: "handover" }], why: "Action is switched off for this brand" });

  if (changed && (m.done.reattempt || m.done.rto)) {
    const r = m.draft.reattempt;
    const same = m.done.reattempt && r?.date === m.done.reattempt.date && (!r.slot || r.slot === m.done.reattempt.slot) && !m.draft.address && !m.draft.prepaid && !m.draft.rto;
    const doneSummary = summary({ reattempt: m.done.reattempt, rto: m.done.rto }, ctx);
    if (same || m.done.rto) m.draft = {};
    if (same || (wantsReturn && m.done.rto)) return stay({ replies: [{ key: "already_done", params: { summary: doneSummary } }], why: "Same request again: nothing to write" });
    // A return is final for the agent: the parcel may already be moving. A booked re-attempt is not: the TMS
    // replaces it, so we confirm the new wish like any other (section 6) and write only after a fresh yes.
    if (m.done.rto) return stay({ effect: "escalate", reason: "Customer wants the order after confirming a return", replies: [{ key: "handover_change", params: { summary: doneSummary } }], why: "A confirmed return can only be undone by a person" });
  }

  // --- 4. Pincode problems ---------------------------------------------------------------------
  if (u.address?.badPincode && !u.address.pincode) {
    m.awaiting = "pincode"; m.unclear = 0;
    return stay({ replies: [...notes, { key: "bad_pincode", params: { pincode: u.address.badPincode } }], why: "Pincode is not 6 digits" });
  }
  if (ctx.pincode && !ctx.pincode.serviceable) {
    m.awaiting = "pincode"; m.unclear = 0;
    return stay({ replies: [...notes, { key: "unserviceable", params: { pincode: ctx.pincode.pincode } }], options: [say("opt_return", l)], why: "TMS says the pincode is not serviceable" });
  }

  // --- 5. Yes and no to a pending confirmation -------------------------------------------------
  if (pending && memory.awaiting === "confirm" && !changed) {
    if (has("yes") || (has("rto", "not_ordered") && m.draft.rto)) {
      m.unclear = 0;
      return stay({ plan: toPlan(m.draft, info), replies: notes, why: "Customer confirmed the summary" });
    }
    if (has("no")) {
      m.draft = {}; m.awaiting = "open"; m.unclear = 0;
      return stay({ replies: [...notes, { key: "change_what" }], options: slotOptions(ctx), why: "Customer said the summary is wrong" });
    }
  }

  // --- 6. Something new: ask for what is missing, or confirm it back ---------------------------
  if (pending && (changed || !hasSmallTalk(u.signals))) {
    if (changed) m.unclear = 0;
    if (changed || has("yes", "want", "no")) return stay({ ...nextQuestion(m, ctx, notes), why: changed ? "Collected new details" : "Details still missing" });
  }

  // --- 7. Questions and small talk: answer, then come back to the delivery ----------------------
  const answers: Reply[] = [...notes];
  if (has("ask_identity")) answers.push({ key: "identity", params: { brand: info.brand, awb: info.awb } });
  if (has("ask_order")) answers.push({ key: "order_info", params: orderParams(ctx) });
  if (has("off_topic")) answers.push({ key: "redirect", params: { brand: info.brand } });
  const finished = Object.keys(m.done).length > 0;
  if (finished && !pending) {
    if (!answers.length) answers.push(has("ask_when", "want") ? { key: "already_done", params: { summary: doneText(m, ctx) } } : has("yes", "thanks", "no", "greeting") ? { key: "welcome" } : { key: "clarify" });
    return stay({ replies: answers, why: "Request already completed" });
  }
  if (has("ask_when")) answers.push({ key: "when_info" });
  if (answers.length || has("yes", "want", "greeting", "thanks", "no", "abuse")) {
    // Off-topic chatter is bounded too: after four rounds without progress a person takes over.
    if (!has("yes", "want", "greeting", "discount") && ++m.unclear >= 4) return giveUp(m, answers);
    const question = has("discount") || (has("no") && !answers.length)
      ? { replies: [...answers, { key: "options" } as Reply], options: [...slotOptions(ctx).slice(0, 2), say("opt_return", l)], memory: m }
      : nextQuestion(m, ctx, answers);
    return stay({ ...question, why: "Answered the customer and returned to the delivery" });
  }

  // --- 8. Not understood -----------------------------------------------------------------------
  if (++m.unclear >= 3) return giveUp(m, []);
  return stay({ replies: [{ key: "clarify" }], options: slotOptions(ctx), why: "Message not understood" });
}

const giveUp = (memory: Memory, notes: Reply[]): Decision => ({
  memory, options: [], effect: "escalate", soft: true, reason: "Agent could not understand the customer", replies: [...notes, { key: "handover" }], why: "Several messages without progress",
});
const hasSmallTalk = (s: Signal[]) => s.some((x) => ["ask_identity", "ask_order", "ask_when", "off_topic"].includes(x));

function doneText(m: Memory, ctx: PolicyContext) {
  return summary({ reattempt: m.done.reattempt, rto: m.done.rto, prepaid: m.done.prepaid, address: m.done.address ? ctx.info.address : undefined }, ctx);
}

export function orderParams({ info, language: l }: PolicyContext) {
  const pay = /prepaid/i.test(info.paymentMode) ? say("pay_prepaid", l) : say("pay_cod", l, { amount: info.amount });
  return { brand: info.brand, items: info.items, pay_line: pay };
}

export function slotOptions({ now, language: l }: PolicyContext): string[] {
  const all = availableSlots(now);
  const picks = [all[0], ...all.filter((s) => s.date !== all[0].date && s.slot !== "afternoon")];
  return picks.slice(0, 4).map((s) => slotOption(s.date, s.slot, l, now));
}

/** What to ask next, given the draft. Also used for the opening, so chat buttons always match the state. */
export function nextQuestion(m: Memory, ctx: PolicyContext, notes: Reply[] = []): Pick<Decision, "memory" | "replies" | "options"> {
  const { language: l, now, info } = ctx;
  const d = m.draft;
  const ask = (awaiting: Awaiting, reply: Reply, options: string[] = []) => {
    m.awaiting = awaiting;
    return { memory: m, replies: [...notes, reply], options };
  };
  if (d.rto) return ask("confirm", { key: d.notOrdered ? "confirm_rto_not_ordered" : "confirm_rto", params: { brand: info.brand } }, [say("opt_yes", l), slotOptions(ctx)[0]]);

  const needsAddress = d.address || (info.reason === "ADDRESS_ISSUE" && !m.done.address && !d.reattempt && !d.prepaid);
  if (needsAddress) {
    const a = d.address ?? {};
    const missing = ([["line1", !a.line1], ["landmark", !a.landmark && !a.noLandmark], ["pincode", !a.pincode]] as [("line1" | "landmark" | "pincode"), boolean][]).filter(([, x]) => x).map(([k]) => k);
    if (missing.length)
      return ask(missing[0], { key: "ask_address", params: { missing: missing.map((k) => say(`need_${k}`, l)).join(", ") } }, missing.length === 1 && missing[0] === "landmark" ? [say("opt_no_landmark", l)] : []);
  }
  if (d.reattempt && !d.reattempt.slot) {
    const date = d.reattempt.date!;
    const open = availableSlots(now).filter((s) => s.date === date);
    return ask("slot", { key: "ask_slot", params: { date: dateLabel(date, l, now) } }, open.map((s) => slotName(s.slot, l)));
  }
  if (d.address || d.prepaid || d.reattempt)
    return ask("confirm", { key: "confirm", params: { summary: summary(d, ctx) } }, [say("opt_yes", l), say("opt_change", l)]);

  const options = slotOptions(ctx);
  if (info.reason === "COD_NOT_READY" && !m.done.prepaid) options.splice(3, 1, say("opt_online", l));
  if (info.reason === "CUSTOMER_REFUSED") options.splice(3, 1, say("opt_return", l));
  return ask("date", { key: "ask_when", params: { last: calendarDate(lastDay(now), l) } }, options);
}

function toPlan(d: Draft, info: CaseInfo): Plan {
  if (d.rto) return { rto: { reason: d.notOrdered ? "Customer says not ordered" : "Customer refused, confirmed on chat" } };
  const plan: Plan = {};
  if (d.address?.line1) plan.address = { line1: d.address.line1, landmark: d.address.landmark ?? "", city: d.address.city ?? info.address.city, pincode: d.address.pincode ?? info.address.pincode };
  if (d.prepaid) plan.prepaid = true;
  if (d.reattempt?.date && d.reattempt.slot) plan.reattempt = { date: d.reattempt.date, slot: d.reattempt.slot, ...(d.note ? { note: d.note } : {}) };
  return plan;
}
