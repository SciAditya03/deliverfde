import { after } from "next/server";
import { startConversation } from "./agent/orchestrator";
import { fetchCase } from "./cases";
import { config } from "./config";
import { safeEqual, sign } from "./crypto";
import { one, query } from "./db";
import { HttpError } from "./http";
import { log } from "./privacy";
import { tmsRequest } from "./tms/client";
import { liveTenant } from "./tms/tenants";

export const webhookToken = () => sign("tms-webhook").slice(0, 32);

/**
 * ndr.created from the TMS. The payload is only a hint: we take the AWB and read the event back from the
 * TMS, so a forged call cannot create a case or message anyone. It answers at once and works afterwards.
 * If anything here is lost, the poller finds the same event (Karan: "it drops events sometimes").
 */
export async function receiveWebhook(req: Request, trusted = false) {
  const token = new URL(req.url).searchParams.get("token") ?? req.headers.get("x-webhook-token") ?? "";
  if (!trusted && !safeEqual(token, webhookToken())) throw new HttpError(401, "Unknown webhook token");
  const payload: any = await req.json().catch(() => null);
  const event = payload?.data?.ndr ?? payload?.ndr ?? payload?.data ?? payload;
  const awb = event?.awb;
  if (typeof awb !== "string" || !awb || awb.length > 100) throw new HttpError(400, "awb is required");
  const tenant = await liveTenant();
  const known = event.ndr_id ? await one("SELECT id FROM ndr_cases WHERE tenant_id = $1 AND ndr_id = $2", [tenant.id, String(event.ndr_id)]) : undefined;
  if (known) return { accepted: true, duplicate: true, case_id: known.id };
  after(async () => {
    try {
      const c = await fetchCase(tenant, awb, "webhook");
      if (c && config.autoContact) await startConversation(c.id, "auto");
    } catch (e) {
      log("warn", "webhook processing failed; the poller will pick it up", { error: e instanceof Error ? e.message : String(e) });
    }
  });
  return { accepted: true, duplicate: false };
}

/** Registers our webhook URL once per deployment URL. */
export async function ensureWebhook() {
  if (!config.appUrl.startsWith("https://")) return;
  const tenant = await liveTenant();
  const url = `${config.appUrl}/api/tms/webhook?token=${webhookToken()}`;
  if (tenant.webhook_url === url) return;
  await tmsRequest(tenant.apiKey, "POST", "/v1/webhooks", { body: { url }, idempotencyKey: `webhook-${webhookToken()}`, background: true, budgetMs: 15_000 });
  await query("UPDATE tenants SET webhook_url = $2 WHERE id = $1", [tenant.id, url]);
}
