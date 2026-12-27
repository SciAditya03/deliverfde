import { z } from "zod";
import { route } from "@/lib/http";
import { listCases } from "@/lib/metrics";
const text = z.string().max(100).optional();
const Query = z.object({
  source: z.enum(["live", "eval", "all"]).default("live"), q: text, reason: text, status: text, brand: text, language: text, sort: text, dir: text,
  page: z.coerce.number().int().min(1).default(1), per_page: z.coerce.number().int().min(1).max(100).default(25),
});
export const GET = route(async ({ req }) => listCases(Query.parse(Object.fromEntries(new URL(req.url).searchParams))), { auth: "any" });
