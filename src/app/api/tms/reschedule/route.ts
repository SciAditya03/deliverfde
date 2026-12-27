import { z } from "zod";
import { opsWrite } from "@/lib/agent/orchestrator";
import { body, HttpError, route, uuid } from "@/lib/http";
export const maxDuration = 120;
export const POST = route(async ({ req, user }) => {
  const b = await body(req, z.object({ conversation_id: uuid, date: z.iso.date(), slot: z.enum(["morning", "afternoon", "evening"]) }));
  const result = await opsWrite(b.conversation_id, { reattempt: { date: b.date, slot: b.slot, note: "Scheduled by ops desk" } }, user.email);
  if (result.status === "rejected") throw new HttpError(422, result.error ?? "Rejected");
  return result;
}, { auth: "any" });
