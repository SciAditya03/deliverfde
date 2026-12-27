import { z } from "zod";
import { giveToDesk, opsWrite, releaseToAgent, sendOpsMessage, sendReminder, takeOver } from "@/lib/agent/orchestrator";
import { makesPromise } from "@/lib/agent/replies";
import { body, HttpError, route, uuid } from "@/lib/http";
export const maxDuration = 120;
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("takeover") }), z.object({ action: z.literal("release") }), z.object({ action: z.literal("remind") }), z.object({ action: z.literal("to_desk") }),
  z.object({ action: z.literal("message"), text: z.string().trim().min(1).max(1000) }),
  z.object({ action: z.literal("prepaid") }), z.object({ action: z.literal("rto"), reason: z.string().trim().min(3).max(200) }),
]);
export const POST = route(async ({ req, params, user }) => {
  const id = uuid.parse(params.id);
  const b = await body(req, Body);
  const must = (ok: boolean, message: string) => { if (!ok) throw new HttpError(409, message); };
  if (b.action === "takeover") must(await takeOver(id, user.email), "Conversation not found");
  if (b.action === "release") must(await releaseToAgent(id, user.email), "Conversation not found");
  if (b.action === "remind") must(await sendReminder(id, user.email), "A reminder was already sent, or this conversation is closed");
  if (b.action === "to_desk") must(await giveToDesk(id), "This conversation is already with the desk or closed");
  if (b.action === "message") {
    if (makesPromise(b.text)) throw new HttpError(422, "This message seems to promise a refund, discount or free service. Nobody may promise that to a customer. Please rephrase.");
    const result = await sendOpsMessage(id, b.text, user.email);
    must(result !== "opted_out", "The customer opted out. No message can be sent.");
    must(result !== "not_found", "Conversation not found");
  }
  if (b.action === "prepaid" || b.action === "rto") {
    const result = await opsWrite(id, b.action === "prepaid" ? { prepaid: true } : { rto: { reason: b.reason } }, user.email);
    if (result.status === "rejected") throw new HttpError(422, result.error ?? "The TMS rejected this change");
    return result;
  }
  return { ok: true };
}, { auth: "any" });
