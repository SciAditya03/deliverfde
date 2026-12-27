import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser, type Role, type User } from "./auth";
import { log } from "./privacy";
import { TmsError } from "./tms/client";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
type Params = Record<string, string>;
interface Input { req: Request; params: Params; user: User }

/** Wraps a route: session check, validation errors and TMS errors become clean JSON, never a stack trace. */
export function route(fn: (input: Input) => Promise<unknown>, options: { auth?: Role | "any" } = {}) {
  return async (req: Request, ctx: { params: Promise<Params> }) => {
    try {
      const user = options.auth ? await currentUser() : undefined;
      if (options.auth && !user) throw new HttpError(401, "Sign in first");
      if (options.auth === "head" && user!.role !== "head") throw new HttpError(403, "Only the ops head can do this");
      const result = await fn({ req, params: (await ctx.params) ?? {}, user: user! });
      return result instanceof Response ? result : NextResponse.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof z.ZodError) return NextResponse.json({ error: "Invalid request", issues: e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`) }, { status: 400 });
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof TmsError) {
        const status = [400, 401, 403, 404, 422].includes(e.status) ? e.status : 502;
        return NextResponse.json({ error: `TMS: ${e.message}` }, { status });
      }
      log("error", "unhandled route error", { path: new URL(req.url).pathname, error: e instanceof Error ? e.message : String(e) });
      return NextResponse.json({ error: "Something went wrong on our side" }, { status: 500 });
    }
  };
}
export async function body<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try { raw = await req.json(); } catch { throw new HttpError(400, "Body must be JSON"); }
  return schema.parse(raw);
}
export const uuid = z.uuid();
export const ip = (req: Request) => (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
