import { z } from "zod";
import { opsWrite } from "@/lib/agent/orchestrator";
import { body, HttpError, route, uuid } from "@/lib/http";
export const maxDuration = 120;
export const PATCH = route(async ({ req, user }) => {
  const b = await body(req, z.object({
    conversation_id: uuid, line1: z.string().trim().min(3).max(200), landmark: z.string().trim().max(100).default(""), city: z.string().trim().min(2).max(60),
    pincode: z.string().regex(/^[1-9]\d{5}$/, "must be 6 digits"),
  }));
  const { conversation_id, ...address } = b;
  const result = await opsWrite(conversation_id, { address }, user.email);
  if (result.status === "rejected") throw new HttpError(422, result.error ?? "Rejected");
  return result;
}, { auth: "any" });
