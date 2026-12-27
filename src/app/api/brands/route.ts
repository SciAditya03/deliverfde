import { z } from "zod";
import { json, query } from "@/lib/db";
import { body, route } from "@/lib/http";
export const GET = route(async () => ({ brands: await query("SELECT * FROM brand_configs ORDER BY brand") }), { auth: "any" });
const Body = z.object({
  brand: z.string().min(1).max(100), tone: z.enum(["friendly", "formal"]),
  allowed_actions: z.array(z.enum(["reattempt", "address", "prepaid", "rto"])), languages: z.array(z.enum(["en", "hinglish", "hi", "ta"])).min(1),
});
export const PUT = route(async ({ req, user }) => {
  const b = await body(req, Body);
  await query(
    `INSERT INTO brand_configs (brand, tone, allowed_actions, languages, updated_by) VALUES ($1,$2,$3::jsonb,$4::jsonb,$5)
     ON CONFLICT (brand) DO UPDATE SET tone = excluded.tone, allowed_actions = excluded.allowed_actions, languages = excluded.languages, updated_by = excluded.updated_by, updated_at = now()`,
    [b.brand, b.tone, json(b.allowed_actions), json(b.languages), user.email]);
}, { auth: "head" });
