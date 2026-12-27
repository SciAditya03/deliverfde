import { z } from "zod";
import { handleCustomerMessage } from "@/lib/agent/orchestrator";
import { body, HttpError, route, uuid } from "@/lib/http";
import { allow } from "@/lib/tms/limiter";
export const maxDuration = 120;
/** The customer channel. The unguessable conversation id is the credential, like a link sent on WhatsApp. */
export const POST = route(async ({ req }) => {
  const b = await body(req, z.object({ conversation_id: uuid, text: z.string().trim().min(1).max(1000), client_id: z.string().max(64).optional() }));
  if (!(await allow(`chat:${b.conversation_id}`, 20, 8))) throw new HttpError(429, "Too many messages, please wait a moment");
  const result = await handleCustomerMessage(b.conversation_id, b.text, b.client_id ?? null);
  if (!result) throw new HttpError(404, "Unknown conversation");
  return result;
});
