import { one } from "@/lib/db";
import { HttpError, route, uuid } from "@/lib/http";
import { tmsRequest } from "@/lib/tms/client";
import { tenantById } from "@/lib/tms/tenants";
import { allow } from "@/lib/tms/limiter";
import { maskPhone } from "@/lib/privacy";
export const maxDuration = 60;
/** Live read from the TMS, to prove what is really stored there. The conversation id is the credential (used by the demo). */
export const GET = route(async ({ req }) => {
  const id = uuid.parse(new URL(req.url).searchParams.get("conversation_id"));
  if (!(await allow(`shipment:${id}`, 6, 3))) throw new HttpError(429, "Please wait a few seconds before reading the TMS again");
  const c = await one("SELECT n.awb, n.tenant_id FROM conversations c JOIN ndr_cases n ON n.id = c.case_id WHERE c.id = $1", [id]);
  if (!c) throw new HttpError(404, "Unknown conversation");
  const { data } = await tmsRequest((await tenantById(c.tenant_id)).apiKey, "GET", `/v1/shipments/${encodeURIComponent(c.awb)}`, { budgetMs: 25_000 });
  return JSON.parse(JSON.stringify(data, (k, v) => (/phone/i.test(k) && v ? maskPhone(String(v)) : v)));
});
