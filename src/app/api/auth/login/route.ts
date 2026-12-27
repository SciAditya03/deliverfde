import { z } from "zod";
import { checkLogin, startSession } from "@/lib/auth";
import { body, HttpError, ip, route } from "@/lib/http";
import { allow } from "@/lib/tms/limiter";
export const POST = route(async ({ req }) => {
  if (!(await allow(`login:${ip(req)}`, 10, 10))) throw new HttpError(429, "Too many attempts. Wait a minute.");
  const b = await body(req, z.object({ email: z.string().max(200), password: z.string().max(200) }));
  const user = checkLogin(b.email, b.password);
  if (!user) throw new HttpError(401, "Wrong e-mail or password");
  await startSession(user);
  return user;
});
