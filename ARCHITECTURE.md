# Architecture

One Next.js app and one Postgres database. No queue, no separate worker, no agent framework.

```mermaid
flowchart LR
  TMS[(Dellivery TMS)]
  subgraph App
    IN[Webhook and poller<br/>sync.ts, webhook.ts] --> CASE[(ndr_cases)]
    CASE --> ORCH[Orchestrator<br/>orchestrator.ts]
    CHAT[Web chat, voice page, test hooks] <--> ORCH
    ORCH --> READ[Read: rules.ts<br/>then llm.ts if unclear]
    READ --> POL[Decide: policy.ts<br/>pure function]
    POL --> TOOL[Tools: tools.ts]
    TOOL --> OUT[(tms_writes<br/>outbox)]
    DESK[Ops console] --> ORCH
    ORCH --> EV[(events, messages,<br/>agent_actions)]
    EV --> DESK
  end
  TMS --> IN
  OUT -->|one idempotency key per decision| TMS
```

## One customer message, step by step

`handleCustomerMessage` in `src/lib/agent/orchestrator.ts`:

1. **Lock** the conversation (a lease in the database) and store the message. The same `client_id` is stored once.
2. **Silence checks.** Opted out, or a person has the conversation: no reply.
3. **Read.** `rules.ts` turns the text into signals, day, slot and address. If it explains less than 75% of the words, `llm.ts` classifies the message instead. STOP, complaints and addresses never go to the model.
4. **Decide.** `policy.ts` is a pure function: signals and memory in, replies and a plan out. It returns a plan only after a yes to a summary.
5. **Act.** The tools write through the outbox, address first and then the slot.
6. **Reply** from fixed texts in `replies.ts`, in the customer's language.

## Never booking twice

This is what `src/lib/tms/writes.ts` guarantees:

- The write and its idempotency key are saved **before** the TMS is called.
- The key is made from the NDR, the action, the content and a revision number. Repeating the latest decision reuses the key. A real change of mind gets a new one.
- A 5xx, timeout or dropped connection means "unknown", so we retry with the **same** key. The TMS removes the duplicate.
- If the time budget runs out, the row stays `pending`. The customer is told it is not confirmed yet, and the scheduled tick finishes it later.
- While one write is pending, a different one for the same action is refused. Otherwise a late retry could overwrite the newer choice.
- A 4xx is final. After 40 attempts the write is given to a person.

## Data model

| Table | One row is | Notes |
|---|---|---|
| `tenants` | a TMS key | Key encrypted with AES-256-GCM. `live` is the pilot, `eval` is an outside tester. |
| `ndr_cases` | a failed delivery | Unique per tenant and `ndr_id`. Phone stored masked and as a keyed hash, never in clear. Keeps the original address for before and after. |
| `conversations` | the chat for one case | State, outcome, memory, lock. CHECK: at most one reminder. |
| `messages` | a chat message | Unique `client_id` per conversation |
| `agent_actions` | a tool call | Masked input and output, duration |
| `tms_writes` | a decision to write | Outbox, unique idempotency key |
| `events` | a timeline entry | A trigger blocks update and delete |
| `opt_outs` | a customer who said STOP | Per tenant and phone hash |
| `brand_configs` | rules for a brand | Tone, allowed actions, languages |
| `pincodes`, `rate_limits`, `llm_calls`, `sync_state` | cache, limiter, model cost, poll position | |

Conversation states: `CREATED → ANALYSING → CONTACT_PENDING → CUSTOMER_REPLIED → AWAITING_CONFIRMATION → RESOLVING → RESOLVED`, with `ESCALATED` and `FAILED` as exits. The allowed moves are a table in `types.ts`; any other move throws. `RESOLVED` means that the TMS accepted a write. It never means delivered.

## What the real sandbox taught us

| We found | So the code |
|---|---|
| New events are appended to the **last** page | polls page 1, then backwards from the end, plus one page of the whole feed in turn |
| Closing a case shifts later pages | re-reads pages in turn, so nothing stays skipped |
| A second re-attempt **replaces** the first | lets a customer change the slot after a new confirmation |
| The TMS accepts a re-attempt after an RTO | blocks this in the policy: a person decides |
| All shipments from `/v1/sandbox/ndr` share one phone | applies STOP to that single shipment for these; everywhere else to the phone number |
| Prepaid returns a link and stays `PREPAID_PENDING` | sends the TMS link and shows "link sent", not "paid" |

## Trade-offs

| Decision | Gain | Price |
|---|---|---|
| Rules first, LLM only for unclear messages | Works without a key, fast, cheap, predictable for STOP and dates | Pattern lists need care for each language |
| The LLM classifies and never writes to customers | It cannot promise a discount or invent a delivery | Replies sound less personal |
| No free tool loop for the model | Every booking passes one testable function | A new kind of request needs code |
| Outbox in Postgres, no queue service | One system to run, and writes survive a crash | Queued writes wait for the next tick |
| Limiter in Postgres (GCRA, burst of 6 plus 24 a minute) | Holds across serverless instances | One extra query for each TMS call |
| Always confirm before writing | Catches "kal" mistakes | One more message |
| Serverless tick, not a worker | Free hosting | Needs an outside scheduler for five-minute reminders |

## Security

- Console: signed, HTTP-only cookie valid for 12 hours, two roles, login rate limit. A real rollout would use Dellivery's SSO.
- Chat: the conversation id is a random UUID and works like a private link. It shows only the first name and that shipment, including its address.
- Webhook: secret token in the URL, and the event is always read back from the TMS.
- Logs go through `privacy.ts`, which masks numbers and addresses. The TMS key of a tester is encrypted and never returned.

## Limits

- Slots are the TMS rule (three days, no Sunday), not real courier capacity.
- City is derived from the first three digits of the pincode for 14 cities. For other places the old city is kept.
- Voice runs in the browser and works best in Chrome.
- The console refreshes by polling every few seconds, not by push.
