# Dellivery AI: NDR rescue

Turn failed delivery attempts into successful customer resolutions.

**Live:** https://deliverfde.vercel.app (try [/demo](https://deliverfde.vercel.app/demo))

When a cash-on-delivery order fails, this app reads the failure from Dellivery's transport system (TMS), writes to the customer on a WhatsApp-style chat in English, Hinglish, Hindi or Tamil, agrees a fix, confirms it, and writes it back to the TMS exactly once. The ops desk sees every step and can take over at any time.

- **Discovery note:** [docs/discovery.md](docs/discovery.md)
- **Architecture, data model, trade-offs:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Requirement checklist:** [REQUIREMENTS.md](REQUIREMENTS.md)
- **API:** [docs/API.md](docs/API.md) · **Deployment:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) · **Reference study:** [REFERENCE_RESEARCH.md](REFERENCE_RESEARCH.md)

## Five-minute tour

1. Open `/demo`. Pick a failure reason and a language, then **Create shipment and start**. This creates a new NDR in the TMS sandbox.
2. Chat as the customer, for example `kal nahi, parso shaam ko bhej do`, then `haan`. Try a 5-digit pincode, a discount request, or `STOP`.
3. Press **Read this shipment from the TMS** to see what the TMS itself has stored.
4. Press **Open in the console** and sign in (below). See the timeline, the tool calls, and each TMS write with its idempotency key. Press **Take over** and reply: the agent goes silent.
5. **Overview** and **Analytics** show the pilot metrics. **Brand rules** changes tone, allowed actions and languages. **Agent quality** shows the replay of the 300 pilot conversations.
6. **Take it as a voice call** (Chrome, microphone) runs the same agent by voice.

Each demo creates a new shipment, so there is nothing to reset between testers.

### Test logins

| Login | Password | Can do |
|---|---|---|
| `head@dellivery.demo` | `rescue-demo-2026` | everything, including brand rules |
| `desk@dellivery.demo` | `rescue-demo-2026` | everything except brand rules |

These are public on purpose. The app holds sandbox data only.

## Run it locally

Needs Node 20.9 or later. No database, key or account is needed.

```bash
npm install
```

```bash
EVAL_HOOKS_ENABLED=true npm run dev
```

Open http://localhost:3000. Without `DATABASE_URL` the data is kept in `.pglite`. To work offline, run `npm run mock-tms` and start the app with `TMS_BASE_URL=http://127.0.0.1:4010`. All variables are in [.env.example](.env.example).

## Checks

| Command | What it does |
|---|---|
| `npm test` | 141 tests: language rules, all workflows, 31 conversations with phrasing that is not in the pilot pack, safety, lost responses, outage, double taps, polling, LLM masking |
| `npm run eval` | Replays the 300 pilot conversations against a simulated TMS that throws 500s and loses write responses |
| `npm run smoke -- <url>` | Plays pilot customers through the `/api/eval` hooks of a running deployment, then checks the real TMS sandbox |

Last results (27 Dec 2026):

- **Eval:** 300 of 300 right outcomes, 0 double bookings, ₹0.26 per rescued shipment. That is with rules only and an assumed ₹0.15 per proactive message. The rules were written with these conversations in view, so read it as "no regressions", not as accuracy on new customers.
- **Smoke, live site (https://deliverfde.vercel.app) against the real sandbox:** 48 of 48.
- **Smoke, local production build against the real sandbox:** 48 of 48, and no write left pending.

## Feature status

| Requirement | Status |
|---|---|
| M1 Discovery note | Done |
| M2 TMS client: retries, rate limit, pagination, idempotent writes | Done, checked against the real sandbox |
| M3 Conversation agent | Done, 5 reasons, 4 languages |
| M4 Write-back and timeline | Done |
| M5 Ops console | Done |
| M6 Safety | Done |
| G1 Eval harness and cost per rescue | Done |
| G2 Config per brand | Done |
| Bonus: pincode check, replies in Tamil and Hindi script | Done |
| Bonus: voice call | Works in the browser, started from the console or demo. **No phone line**: real telephony needs a provider account. |

What is simulated or not verified:

- **WhatsApp** is a web chat, as the brief allows. No WhatsApp Business account is connected.
- **"Rescued"** means the customer confirmed a fix and the TMS accepted it. The sandbox never reports deliveries, so nothing here claims a parcel was delivered.
- **Webhook:** the endpoint is tested, but no real `ndr.created` delivery has been observed yet. That needs a public URL. Polling covers the same events.
- **LLM path:** covered by tests with a stand-in client. It has not been run against the live API, because the build environment had no key.

## AI usage log

| Tool | Used for |
|---|---|
| Claude Code | Requirement extraction, architecture, most of the code, tests and documents, under the author's direction |
| Claude API, inside the product, optional | Classifies messages that the rules cannot fully read. It never writes to a customer and never sees a phone number, name or address |

What checking the AI's work turned up: the poller assumed newest-first pages, while the sandbox appends new events to the last page; sandbox shipments all share one phone number, so an opt-out by phone silenced every later test; "perso" was read as tomorrow; someone answering a wrong number could have cancelled the order; and opt-outs reached the TMS but stayed "pending" in our own table, which the first smoke test did not look at. Each now has a test or an explanation in the code.
