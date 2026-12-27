import { json, one, query } from "../db";
import { addEvent, type CaseRow } from "../cases";
import { maskObject } from "../privacy";
import { tmsRequest, TmsError } from "../tms/client";
import { tenantById } from "../tms/tenants";
import { writeToTms, type WriteResult } from "../tms/writes";
import { availableSlots, dateProblem } from "./dates";
import type { Plan, Slot } from "./types";

/**
 * The agent's tools. Every call goes through `run`, which records name, masked input, masked output,
 * success and duration in agent_actions: that table is the audit trail of what the agent did.
 */
export interface ToolContext {
  conversationId: string;
  case: CaseRow;
  actor: string;
  now: Date;
}

async function run<T>(ctx: ToolContext, tool: string, input: Record<string, unknown>, fn: () => Promise<T>, ok: (r: T) => boolean = () => true): Promise<T> {
  const started = Date.now();
  const record = (success: boolean, output: unknown) =>
    query("INSERT INTO agent_actions (conversation_id, tool, input, output, ok, duration_ms) VALUES ($1,$2,$3::jsonb,$4::jsonb,$5,$6)", [
      ctx.conversationId, tool, json(maskObject(input)), json(maskObject(output ?? {})), success, Date.now() - started,
    ]);
  try {
    const result = await fn();
    await record(ok(result), result);
    return result;
  } catch (e) {
    await record(false, { error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
const write = (ctx: ToolContext, action: Parameters<typeof writeToTms>[0]["action"], payload: Record<string, unknown>) =>
  writeToTms({ tenantId: ctx.case.tenant_id, caseId: ctx.case.id, ndrId: ctx.case.ndr_id, awb: ctx.case.awb, action, payload, actor: ctx.actor });
const wrote = (r: WriteResult) => r.status === "succeeded";

export const get_order_details = (ctx: ToolContext) =>
  run(ctx, "get_order_details", { awb: ctx.case.awb }, async () => {
    const c = ctx.case;
    return { brand: c.brand, items: c.items, cod_amount: c.cod_amount, payment_mode: c.payment_mode, address: c.address };
  });

export const get_ndr_details = (ctx: ToolContext) =>
  run(ctx, "get_ndr_details", { ndr_id: ctx.case.ndr_id }, async () => {
    const c = ctx.case;
    return { reason_code: c.reason_code, courier_remark: c.courier_remark, attempt_no: c.attempt_no, status: c.tms_status };
  });

/** Live read of the shipment and its timeline from the TMS. */
export const get_delivery_status = (ctx: ToolContext) =>
  run(ctx, "get_delivery_status", { awb: ctx.case.awb }, async () => {
    const tenant = await tenantById(ctx.case.tenant_id);
    return (await tmsRequest(tenant.apiKey, "GET", `/v1/shipments/${encodeURIComponent(ctx.case.awb)}`, { budgetMs: 30_000 })).data;
  });

export const initiate_customer_contact = (ctx: ToolContext, language: string, send: () => Promise<string>) =>
  run(ctx, "initiate_customer_contact", { language, reason: ctx.case.reason_code }, async () => ({ text: await send() }));

/** Format check, then the TMS serviceability endpoint. Positive and negative answers are cached for a day. */
export const validate_address = (ctx: ToolContext, pincode: string) =>
  run(ctx, "validate_address", { pincode }, async (): Promise<{ serviceable: boolean; city?: string; unknown?: boolean }> => {
    const cached = await one("SELECT serviceable, city FROM pincodes WHERE pincode = $1 AND checked_at > now() - interval '1 day'", [pincode]);
    if (cached) return { serviceable: cached.serviceable, city: cached.city ?? undefined };
    const tenant = await tenantById(ctx.case.tenant_id);
    let result: { serviceable: boolean; city?: string };
    try {
      const { data } = await tmsRequest(tenant.apiKey, "GET", `/v1/pincodes/${pincode}`, { budgetMs: 30_000 });
      result = { serviceable: data?.serviceable !== false && data?.is_serviceable !== false, city: data?.city ?? data?.data?.city };
    } catch (e) {
      if (!(e instanceof TmsError) || e.uncertain) return { serviceable: true, unknown: true }; // TMS down: the write itself will validate
      if (![400, 404, 422].includes(e.status)) throw e;
      result = { serviceable: false };
    }
    await query(
      `INSERT INTO pincodes (pincode, serviceable, city) VALUES ($1,$2,$3)
       ON CONFLICT (pincode) DO UPDATE SET serviceable = excluded.serviceable, city = excluded.city, checked_at = now()`,
      [pincode, result.serviceable, result.city ?? null],
    );
    return result;
  });

export const get_available_delivery_slots = (ctx: ToolContext) => run(ctx, "get_available_delivery_slots", {}, async () => ({ slots: availableSlots(ctx.now) }));

export const confirm_customer_intent = (ctx: ToolContext, plan: Plan) =>
  run(ctx, "confirm_customer_intent", { plan }, async () => {
    await addEvent(ctx.case.tenant_id, ctx.case.id, "customer.confirmed", "Customer confirmed the change", "customer", { actions: Object.keys(plan) });
    return { confirmed: true };
  });

export const update_delivery_address = (ctx: ToolContext, address: NonNullable<Plan["address"]>) =>
  run(ctx, "update_delivery_address", address, () => write(ctx, "address", address), wrote);

export const reschedule_delivery = (ctx: ToolContext, slot: { date: string; slot: Slot; note?: string }) =>
  run(ctx, "reschedule_delivery", slot, async (): Promise<WriteResult> => {
    const problem = dateProblem(slot.date, slot.slot, ctx.now);
    if (problem) return { status: "rejected", error: `Slot not allowed: ${problem}`, attempts: 0 };
    // One re-attempt per NDR. A pending write counts too: its response may be lost although it was booked.
    const other = await one(
      `SELECT payload FROM tms_writes WHERE case_id = $1 AND action = 'reattempt' AND status IN ('succeeded','pending')
        AND (payload->>'date' <> $2 OR payload->>'slot' <> $3)`,
      [ctx.case.id, slot.date, slot.slot],
    );
    if (other) return { status: "rejected", error: `Already booked for ${other.payload.date} ${other.payload.slot}`, attempts: 0 };
    return write(ctx, "reattempt", { date: slot.date, slot: slot.slot, note: slot.note ?? "Confirmed by customer on chat" });
  }, wrote);

/** Status changes other than address and slot: prepaid, RTO, opt-out. */
export const update_tms_status = (ctx: ToolContext, action: "payment-mode" | "rto" | "opt-out", payload: Record<string, unknown>) =>
  run(ctx, "update_tms_status", { action, ...payload }, () => write(ctx, action, payload), wrote);

export const escalate_to_human = (ctx: ToolContext, reason: string, soft: boolean) =>
  run(ctx, "escalate_to_human", { reason }, async () => {
    await query("UPDATE conversations SET escalation_reason = $2, mode = CASE WHEN $3 THEN mode ELSE 'human' END WHERE id = $1", [ctx.conversationId, reason, soft]);
    await addEvent(ctx.case.tenant_id, ctx.case.id, "conversation.escalated", "Handed to the ops desk", "agent", { reason });
    return { escalated: true };
  });

export const close_ndr_case = (ctx: ToolContext, outcome: string) =>
  run(ctx, "close_ndr_case", { outcome }, async () => {
    await query("UPDATE conversations SET outcome = $2, resolved_at = coalesce(resolved_at, now()) WHERE id = $1", [ctx.conversationId, outcome]);
    await addEvent(ctx.case.tenant_id, ctx.case.id, "case.resolved", `Case closed: ${outcome.replaceAll("_", " ")}`, "agent", { outcome });
    return { closed: true };
  });
