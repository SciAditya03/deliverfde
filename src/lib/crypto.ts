import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config";

const key = (purpose: string) => createHash("sha256").update(`${purpose}:${config.appSecret}`).digest();

/** AES-256-GCM. Output: iv.tag.ciphertext (base64url). */
export function encrypt(text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key("encrypt"), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}
export function decrypt(value: string): string {
  const [iv, tag, body] = value.split(".").map((p) => Buffer.from(p, "base64url"));
  const d = createDecipheriv("aes-256-gcm", key("encrypt"), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString("utf8");
}

/** Keyed hash: lets us recognise the same phone or API key without storing it. */
export const fingerprint = (value: string) => createHmac("sha256", key("fingerprint")).update(value).digest("hex").slice(0, 32);

export const sign = (value: string) => createHmac("sha256", key("session")).update(value).digest("base64url");

export function safeEqual(a: string, b: string) {
  const [x, y] = [a, b].map((v) => createHash("sha256").update(v).digest());
  return timingSafeEqual(x, y);
}
