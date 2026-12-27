import { z } from "zod";
import { startConversation } from "@/lib/agent/orchestrator";
import { fetchCase, listOf } from "@/lib/cases";
import { body, HttpError, ip, route } from "@/lib/http";
import { randomUUID } from "node:crypto";
import { allow } from "@/lib/tms/limiter";
import { tmsRequest } from "@/lib/tms/client";
import { liveTenant } from "@/lib/tms/tenants";
export const maxDuration = 120;
const Body = z.object({
  reason_code: z.enum(["CUSTOMER_NOT_REACHABLE", "ADDRESS_ISSUE", "FUTURE_DELIVERY_REQUESTED", "CUSTOMER_REFUSED", "COD_NOT_READY"]),
  language: z.enum(["en", "hinglish", "hi", "ta"]), customer_name: z.string().trim().min(1).max(40).default("Asha Rao"),
});
/** Evaluator demo: creates a fresh NDR in the TMS sandbox and starts the agent on it. */
export const POST = route(async ({ req }) => {
  const b = await body(req, Body);
  if (!(await allow(`demo:${ip(req)}`, 6, 4)) || !(await allow("demo:all", 10, 8))) throw new HttpError(429, "Too many demo shipments at once. Please wait a few seconds.");
  const tenant = await liveTenant();
  const { data } = await tmsRequest(tenant.apiKey, "POST", "/v1/sandbox/ndr", { body: b, idempotencyKey: randomUUID() });
  const awb = data?.awb ?? data?.ndr?.awb ?? listOf(data)[0]?.awb;
  if (!awb) throw new HttpError(502, "The TMS did not return a shipment");
  const c = await fetchCase(tenant, awb, "demo");
  if (!c) throw new HttpError(502, "The new shipment is not visible in the TMS yet");
  const { conversationId } = await startConversation(c.id, "demo");
  return { conversation_id: conversationId, case_id: c.id, awb };
});
