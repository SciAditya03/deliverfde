import { z } from "zod";
import { startConversation } from "@/lib/agent/orchestrator";
import { body, route, uuid } from "@/lib/http";
export const maxDuration = 120;
export const POST = route(async ({ req }) => {
  const { case_ids } = await body(req, z.object({ case_ids: z.array(uuid).min(1).max(50) }));
  const started = [];
  for (const id of case_ids) {
    const { conversationId, created, messages } = await startConversation(id, "console");
    started.push({ case_id: id, conversation_id: conversationId, created, contacted: created && messages.length > 0 });
  }
  return { started };
}, { auth: "any" });
