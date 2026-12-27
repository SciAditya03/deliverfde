import { z } from "zod";
import { startConversation } from "@/lib/agent/orchestrator";
import { fetchCase } from "@/lib/cases";
import { config } from "@/lib/config";
import { body, HttpError, route } from "@/lib/http";
import { tenantForKey } from "@/lib/tms/tenants";
export const maxDuration = 120;

/** Test hook: starts the conversation for one shipment, read from the TMS with the caller's key. */
export const POST = route(async ({ req }) => {
  if (!config.evalHooks) throw new HttpError(404, "Test hooks are disabled (EVAL_HOOKS_ENABLED)");
  const { awb, tms_api_key } = await body(req, z.object({ awb: z.string().min(1).max(100), tms_api_key: z.string().min(1).max(500) }));
  const ndrCase = await fetchCase(await tenantForKey(tms_api_key), awb, "eval");
  if (!ndrCase) throw new HttpError(404, "No NDR for this awb");
  const { conversationId, messages } = await startConversation(ndrCase.id, "eval");
  return { conversation_id: conversationId, messages: messages.map(({ text }) => ({ text })) };
});
