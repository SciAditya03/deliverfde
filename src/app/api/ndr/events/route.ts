import { route } from "@/lib/http";
import { receiveWebhook } from "@/lib/webhook";
export const maxDuration = 120;
/** Same as the TMS webhook, for a signed-in operator: "this AWB just failed, handle it now". */
export const POST = route(({ req }) => receiveWebhook(req, true), { auth: "any" });
