# Discovery note: NDR rescue pilot

Sources: client brief (Ritu Malhotra), kick-off call (Ritu, Karan, Fatima), 2,000 NDR events, 300 sample conversations.

## Users

| User | What they need |
|---|---|
| **Customer** whose cash-on-delivery order failed | Fix it in one short chat, in their own language, without a call |
| **NDR desk** (Fatima, 40 people, Gurugram) | See every conversation, step in when the agent cannot help, stop calling people a message could reach |
| **Ops head** (Ritu) | How many were rescued, how fast, and at what cost |
| **TMS team** (Karan) | No double bookings, no more than 30 requests a minute |
| **Brand** | Lower RTO, and no promises made in its name |

## Today

1. The courier marks an attempt as failed. About 18% of COD shipments fail the first time.
2. The desk works through a spreadsheet by phone and reaches about 35%, usually after the return has been marked.
3. A return costs the brand ₹150 to ₹200 in freight.

What the 2,000 events show: 38% unreachable, 23% address issue, 14% asked for a later day, 13% refused, 12% cash not ready. All are COD, and half are second attempts. Language is missing on 31% of them, so the agent has to detect it.

About half of the failures are timing or cash problems that one message can settle. Address problems need three facts (house number, landmark, pincode) and a check. Refusals should end quickly and politely.

## Success metrics

| Metric | Today | Target | How we measure it |
|---|---|---|---|
| RTO rate, pilot brands | 31% | below 24% in 4 weeks | TMS outcomes, against a control group |
| Re-attempt success | not given | above 70% | Re-attempts booked by the agent that end in delivery |
| Median time to resolve | not given | under 2 hours | First message to accepted TMS write |
| First contact | after the RTO mark | within 30 minutes | Failed attempt to first message |
| Cost per rescued shipment | desk salaries | under ₹10 | LLM and message cost divided by rescues |
| Guardrails | | zero | Double bookings, money promises, messages after STOP |

The console measures contact, reply, rescue, time and cost. RTO rate and re-attempt success need delivery outcomes, which the sandbox does not have. "Rescued" is a leading indicator, not a delivery.

## In scope

- The five failure reasons, in English, Hinglish, Hindi and Tamil.
- Four actions: re-attempt, address with pincode check, switch to prepaid, RTO. Each is confirmed by the customer first.
- One reminder, then the desk. STOP is final.
- Console with takeover, timeline, metrics and rules per brand.

## Out of scope, and why

| Left out | Reason |
|---|---|
| A real WhatsApp number | Business verification takes longer than the pilot. The chat is one channel behind one function, so it can be swapped. |
| Refunds, discounts, exchanges, damaged goods | Nobody may promise these. They go to a person or are declined. |
| Undoing an RTO | The parcel may already be moving. A person decides. |
| Messaging the 2,000 old events | A deployment should not message 2,000 people. The desk starts these by hand. |
| Real phone calls | Needs a telephony contract. A browser voice call shows the flow. |

## Risks

| Risk | What we do |
|---|---|
| **Double booking.** A vendor caused this last quarter. | The key is stored before the call, and every retry reuses it. The TMS removes duplicates. |
| **Wrong slot.** "Kal" means both yesterday and tomorrow. | The date is repeated with weekday and day, and nothing is written before a yes. |
| **TMS outage** | The write waits in a queue. The customer is told it is not confirmed yet. |
| **Private data in AI logs** | Addresses, STOP and complaints never go to the model. Names and numbers are masked in the rest. |
| **False promises** | The model never writes to customers. All text is fixed, and desk messages are checked too. |
| **Fake or lost webhooks** | The webhook is only a hint. We read the event back from the TMS, and we also poll. |
| **Looks rescued, still returned** | Compare with a control group before claiming any RTO reduction. |

## Assumptions to confirm with Ritu

1. The reminder goes out after 60 minutes, and never between 21:00 and 09:00.
2. After a booking, a customer may move the slot. The TMS then replaces the earlier one.
3. An address fix without a new slot counts as rescued, although the courier still needs a date. If those sit too long, we should make the slot mandatory.
4. A proactive message costs ₹0.15, and an avoided RTO saves ₹175.

## Week 1 of a real rollout

Two brands, with half of the new NDRs going to the agent and half to the desk as today. Every day we read all wrong or escalated conversations, and we track: delivered re-attempts in each group, reply rate by language and hour, share of confirmations corrected by the customer, handovers by reason, and STOP rate. We stop if there is a single double booking or money promise.
