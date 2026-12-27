import { cookies } from "next/headers";
import { config } from "./config";
import { safeEqual, sign } from "./crypto";

export type Role = "desk" | "head";
export interface User { email: string; name: string; role: Role }
/** Two pilot logins. "head" may also change brand rules. A real rollout would use Dellivery's SSO. */
export const USERS: User[] = [
  { email: "desk@dellivery.demo", name: "NDR desk", role: "desk" },
  { email: "head@dellivery.demo", name: "Ops head", role: "head" },
];
const COOKIE = "ndr_session";
const HOURS = 12;

export function checkLogin(email: string, password: string): User | undefined {
  const user = USERS.find((u) => u.email === email.trim().toLowerCase());
  return safeEqual(password, config.opsPassword) ? user : undefined;
}
export async function startSession(user: User) {
  const value = `${user.email}|${Date.now() + HOURS * 3600_000}`;
  (await cookies()).set(COOKIE, `${Buffer.from(value).toString("base64url")}.${sign(value)}`, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_LOCAL_DB, path: "/", maxAge: HOURS * 3600,
  });
}
export async function endSession() {
  (await cookies()).delete(COOKIE);
}
export async function currentUser(): Promise<User | undefined> {
  const [body, signature] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  if (!body || !signature) return undefined;
  const value = Buffer.from(body, "base64url").toString();
  if (!safeEqual(signature, sign(value))) return undefined;
  const [email, expires] = value.split("|");
  return Number(expires) > Date.now() ? USERS.find((u) => u.email === email) : undefined;
}
