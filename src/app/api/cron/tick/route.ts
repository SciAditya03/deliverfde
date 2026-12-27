import { currentUser } from "@/lib/auth";
import { config } from "@/lib/config";
import { safeEqual } from "@/lib/crypto";
import { HttpError, route } from "@/lib/http";
import { log } from "@/lib/privacy";
import { tick } from "@/lib/sync";
import { allow } from "@/lib/tms/limiter";
import { ensureWebhook } from "@/lib/webhook";
export const maxDuration = 120;
/** Background work. Called by a scheduler (Bearer CRON_SECRET) or by an open console. At most every 20 seconds. */
const run = route(async ({ req }) => {
  const token = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
  if (!(config.cronSecret && safeEqual(token, config.cronSecret)) && !(await currentUser())) throw new HttpError(401, "Not allowed");
  if (!(await allow("tick", 3, 1))) return { skipped: true };
  await ensureWebhook().catch((e) => log("warn", "webhook registration failed", { error: String(e) }));
  return tick();
});
export { run as GET, run as POST };
