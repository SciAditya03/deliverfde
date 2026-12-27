import { route } from "@/lib/http";
import { receiveWebhook } from "@/lib/webhook";
export const maxDuration = 120;
export const POST = route(({ req }) => receiveWebhook(req));
