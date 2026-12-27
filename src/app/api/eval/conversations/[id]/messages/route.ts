import { z } from "zod";
import { handleCustomerMessage } from "@/lib/agent/orchestrator";
import { config } from "@/lib/config";
import { body, HttpError, route, uuid } from "@/lib/http";
export const maxDuration = 120;

/** Test hook: delivers one customer message; answers after every TMS write has finished. */
export const POST = route(async ({ req, params }) => {
  if (!config.evalHooks) throw new HttpError(404, "Test hooks are disabled (EVAL_HOOKS_ENABLED)");
  const { text } = await body(req, z.object({ text: z.string().max(4000) }));
  const id = uuid.safeParse(params.id);
  const result = id.success ? await handleCustomerMessage(id.data, text) : undefined;
  if (!result) throw new HttpError(404, "Unknown conversation");
  return { messages: result.messages.map(({ text }) => ({ text })) };
});
