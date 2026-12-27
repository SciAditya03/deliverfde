# Reference research

Six public repositories, read for ideas on 27 Dec 2026. **No code was copied.** Only concepts were adapted, so no licence notice has to be carried in this repository. Links are given as credit.

## 1. TelenowAI/courier-voice-ai-app

- **Architecture:** a small Node service. A courier webhook stores the NDR, then an outbound AI voice call follows.
- **Worth studying:** `src/webhooks/courier.js`, `src/automations/ndrRetry.js`, `src/util/quietHours.js`
- **Useful:** store first, then act. Duplicate check on AWB plus attempt. Constant-time token check. Quiet hours that cross midnight.
- **Adapted:** all four.
- **Avoid:** file and in-memory storage. Work started after the response is lost if the process stops.
- **Licence:** MIT, stated in its README and `package.json`; no LICENSE file.

## 2. JunLovin/whatsapp-receptionist

- **Architecture:** ports and adapters. One agent core serves WhatsApp and a simulator.
- **Worth studying:** `packages/core/src/agent/run-agent.ts`, `apps/api/src/whatsapp/webhook.ts`, `dispatcher.ts`
- **Useful:** the channel is outside the agent. Unique message id. One reply at a time per contact. Hand over when the model fails.
- **Adapted:** chat, voice page and test hooks all call one function. Unique `client_id`. A lock per conversation.
- **Avoid:** timers in memory, and a free tool loop for the model.
- **Licence:** MIT.

## 3. Hiberius/whatsapp-receptionist

- **Architecture:** Next.js and Postgres. Fixed safety rules run before any model, and code makes the booking.
- **Worth studying:** `src/server/ai/sensitive-signals.ts`, `src/server/whatsapp/outbox.ts`, `docs/ARCHITECTURE.md`
- **Useful:** safety gate before the model, short model timeout with a fallback, outbox with a dead letter, a price check on outgoing text, silence after takeover.
- **Adapted:** all five. This is the closest match to our problem.
- **Avoid:** its calendar and multi-clinic features.
- **Licence:** MIT.

## 4. Navnit-07/Last-Mile-delivery

- **Architecture:** Express and MongoDB with orders, agents and zones.
- **Worth studying:** `backend/src/services/orderStatus.js`, `models/OrderStatusHistory.js`, `models/IdempotencyKey.js`
- **Useful:** a table of allowed status changes, append-only history, stored idempotency keys.
- **Adapted:** the ideas, with a database trigger for the append-only log.
- **Avoid:** its delivery-agent app and pricing.
- **Licence:** none found, so all rights are reserved. Ideas only.

## 5. Hesper-Labs/owly

- **Architecture:** self-hosted support desk with a unified inbox and AI tools.
- **Worth studying:** `src/lib/ai/guardrails.ts`, `src/lib/webhook-delivery.ts`
- **Useful:** tools with logged calls. One inbox where a person can step in.
- **Adapted:** the tool log and the takeover view.
- **Avoid:** guardrails made only of keywords on model text. We do not send model text at all.
- **Licence:** MIT.

## 6. Juheb-19/ai-customer-support-agent

- **Architecture:** an n8n workflow and a Supabase schema.
- **Worth studying:** `supabase/schema.sql`
- **Useful:** an audit log with the state before and after.
- **Adapted:** before and after in the case view.
- **Avoid:** logic inside a workflow tool, which is hard to test.
- **Licence:** MIT.

## Improvement matrix

"Existing" is our implementation at the time of the study.

| Feature | Existing implementation | Reference approach | Improvement made | Priority |
|---|---|---|---|---|
| Webhook | Planned | Store first, answer fast, check token (1, 3) | Token check, fast answer, event read back from the TMS, poller as safety net | High |
| Duplicate events | Unique `ndr_id` | AWB plus attempt (1) | Kept ours: the TMS gives a new `ndr_id` for each attempt | High |
| TMS write-back | Outbox with idempotency key | Outbox with dead letter (3) | Gives up after 40 attempts and hands the case to a person | High |
| Safety before the model | STOP by rules | Fixed sensitive-topic gate (3) | Legal, safety and conduct complaints also skip the model and go to a person | High |
| Model failure | Fallback to rules | Short timeout, then rules (3) | 8-second timeout, no retry, failure recorded | High |
| Same message twice | Unique `client_id` | Unique message id (2) | The first answer is returned again | High |
| Human handoff | Takeover | Agent silent while a person has it (2, 3, 5) | Silence enforced in one place; STOP still works | High |
| False promises | Fixed agent texts | Price check on output (3) | Same check on messages typed by the desk | Medium |
| States | List of states | Table of allowed moves (4) | Any other move throws an error | Medium |
| Audit log | Events table | Append-only history (4, 6) | Database trigger, before and after view | Medium |
| Reminders | One reminder | Quiet hours (1) | None between 21:00 and 09:00 IST | Medium |
| WhatsApp signature check | None | HMAC check (2, 3) | Not built: there is no WhatsApp account to receive from | Later |
