# API

JSON in and out. Errors are `{"error": "...", "issues": [...]}`: 400 invalid input, 401 not signed in, 403 wrong role, 404 not found, 409 not possible now, 422 refused by a rule or by the TMS, 429 slow down, 502 TMS unavailable.

## Test hooks (`EVAL_HOOKS_ENABLED=true`)

| Endpoint | Body | Answer |
|---|---|---|
| `POST /api/eval/conversations` | `{"awb","tms_api_key"}` | `{"conversation_id","messages":[{"text"}]}` |
| `POST /api/eval/conversations/{id}/messages` | `{"text"}` | `{"messages":[{"text"}]}`, after all TMS writes have finished |

An empty `messages` list means the agent stays silent on purpose: after STOP, or while a person has the conversation.

## Customer channel (the unguessable conversation id is the credential)

| Endpoint | Purpose |
|---|---|
| `POST /api/demo` `{"reason_code","language","customer_name"}` | Creates an NDR in the sandbox and starts the agent |
| `GET /api/conversations/{id}` | Messages, order card, status |
| `POST /api/chat/message` `{"conversation_id","text","client_id"}` | One customer message. The same `client_id` is handled once. |
| `GET /api/tms/shipment?conversation_id=` | Live read from the TMS |

## Ops console (session cookie from `POST /api/auth/login`)

| Endpoint | Purpose |
|---|---|
| `GET /api/ndr` | List. Filters: `source, q, status, reason, brand, language, sort, dir, page, per_page` |
| `GET /api/ndr/{id}` | Case with messages, timeline, tool calls, TMS writes |
| `POST /api/ndr/events` `{"awb"}` | Fetch this NDR from the TMS now and start contact |
| `POST /api/agent/start` `{"case_ids":[]}` | Contact up to 50 customers |
| `POST /api/conversations/{id}/ops` | `{"action": "takeover" \| "release" \| "remind" \| "to_desk" \| "prepaid"}`, `{"action":"message","text"}`, `{"action":"rto","reason"}` |
| `POST /api/tms/reschedule` `{"conversation_id","date","slot"}` | Re-attempt |
| `PATCH /api/tms/address` `{"conversation_id","line1","landmark","city","pincode"}` | Address, after a pincode check |
| `GET /api/analytics`, `GET /api/activity` | `source=live\|eval\|all` |
| `GET /api/brands`, `PUT /api/brands` | Brand rules. PUT needs the ops head. |

## Machines

| Endpoint | Purpose |
|---|---|
| `POST /api/tms/webhook?token=` | `ndr.created`. The token is part of the URL we register. The payload is only a hint; the event is read back from the TMS. |
| `GET /api/cron/tick` | Bearer `CRON_SECRET`. Finishes queued writes, sends reminders, polls. At most once every 20 seconds. |
| `GET /api/health` | Database, LLM and hook status |
