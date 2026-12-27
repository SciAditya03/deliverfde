import { z } from "zod";
import { route } from "@/lib/http";
import { activity } from "@/lib/metrics";
const Source = z.enum(["live", "eval", "all"]).default("live").catch("live");
export const GET = route(async ({ req }) => {
  const source = Source.parse(new URL(req.url).searchParams.get("source") ?? undefined);
  return { events: await activity(source, 100) };
}, { auth: "any" });
