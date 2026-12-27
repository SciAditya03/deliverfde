# Requirements checklist

| # | Requirement | Where | Checked by |
|---|---|---|---|
| **M1** | Discovery note, max 2 pages | `docs/discovery.md` | |
| **M2** | Retries with backoff | `src/lib/tms/client.ts` | `flows.test.ts`, real sandbox |
| | 30 requests a minute, across instances | `src/lib/tms/limiter.ts` | `flows.test.ts` |
| | Pagination, resumable import | `src/lib/sync.ts` | `flows.test.ts` |
| | Idempotent writes, no double reschedule | `src/lib/tms/writes.ts` | `flows.test.ts` with 50% lost responses |
| **M3** | An opening for each failure reason | `src/lib/agent/replies.ts` | `flows.test.ts`, eval |
| | Customer's language | `language.ts`, `rules.ts`, `replies.ts` | `rules.test.ts`, `unseen.test.ts` |
| | Slot, address, landmark, pincode check, prepaid | `policy.ts`, `address.ts`, `tools.ts` | `flows.test.ts` |
| | Confirms before writing | `policy.ts` section 5 | every workflow test |
| | One reminder | `orchestrator.ts` `sendReminder`, plus a database CHECK | `flows.test.ts` |
| | Polite close on refusal or abuse | `policy.ts` section 1 | `flows.test.ts` |
| **M4** | Outcomes reach the TMS | `writes.ts`, `orchestrator.ts` `execute` | `npm run smoke` |
| | Timeline of every event | table `events`, append-only | `flows.test.ts` |
| **M5** | Live list, filters, conversation, takeover, metrics | `src/app/console`, `src/lib/metrics.ts` | browser run, `flows.test.ts` |
| **M6** | PII masked in prompts and logs | `privacy.ts`, `llm.ts` | `llm.test.ts`, `flows.test.ts` |
| | No refunds or discounts promised | fixed texts, `makesPromise` on desk messages | eval, `unseen.test.ts` |
| | STOP opts out | `rules.ts`, `orchestrator.ts` `optOut` | `flows.test.ts` |
| **G1** | Eval on 300 conversations, ₹ per rescue | `scripts/eval.ts`, console "Agent quality" | `data/eval-report.json` |
| **G2** | Tone, actions, languages per brand | table `brand_configs`, console "Brand rules" | |
| **Bonus** | Pincode serviceability | `validate_address` in `tools.ts` | `flows.test.ts` |
| | Tamil and Hindi script | `replies.ts` | eval |
| | Voice call for non-responders | `src/app/call/[id]/page.tsx` | opened by a person, browser only, no phone line |
| **Hooks** | `POST /api/eval/conversations` and `/{id}/messages` | `src/app/api/eval` | `npm run smoke` |

## Agent tools (exact names)

`get_order_details`, `get_delivery_status`, `get_ndr_details`, `initiate_customer_contact`, `validate_address`, `update_delivery_address`, `get_available_delivery_slots`, `reschedule_delivery`, `confirm_customer_intent`, `update_tms_status`, `escalate_to_human`, `close_ndr_case`: all in `src/lib/agent/tools.ts`. Calls are logged to `agent_actions`. `get_delivery_status` and `get_available_delivery_slots` are available but not needed in the normal flow: the policy computes slots itself.

## Requested, but not possible with this data

| Request | What the data has | What we show |
|---|---|---|
| Performance by delivery partner | No partner field in the TMS | Performance by brand, shipments by city |
| Total orders | Only failed deliveries | Total NDR shipments |
| Delivered orders | The sandbox reports no deliveries | "Rescued", defined as confirmed by the customer and accepted by the TMS |
| Free status changes by the desk | A status must follow a real action | Take over, give back, move to desk, re-attempt, address, prepaid, RTO |
