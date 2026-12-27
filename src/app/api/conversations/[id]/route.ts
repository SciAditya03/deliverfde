import { one, query } from "@/lib/db";
import { HttpError, route, uuid } from "@/lib/http";
/** What the customer may see of their own conversation: no phone, no internal notes, no tool traces. */
export const GET = route(async ({ params }) => {
  const id = uuid.parse(params.id);
  const c = await one(
    `SELECT c.id, c.case_id, c.state, c.outcome, c.language, c.mode, n.brand, n.awb, n.items, n.cod_amount, n.payment_mode, n.reason_code, n.reattempt, n.address, n.original,
            split_part(n.customer_name, ' ', 1) AS first_name,
            EXISTS (SELECT 1 FROM opt_outs o WHERE o.tenant_id = n.tenant_id AND o.phone_hash = n.phone_hash) AS opted_out
       FROM conversations c JOIN ndr_cases n ON n.id = c.case_id WHERE c.id = $1`, [id]);
  if (!c) throw new HttpError(404, "Unknown conversation");
  const messages = await query("SELECT id::int AS id, sender, text, meta->'options' AS options, meta->>'engine' AS engine, created_at FROM messages WHERE conversation_id = $1 ORDER BY id", [id]);
  return { ...c, messages };
});
