import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MockTms } from "@/lib/mock-tms";

// Real Postgres engine (PGlite), real HTTP to a simulated TMS, the same code as production.
const NOW = new Date("2026-12-22T05:00:00Z"); // Tuesday 10:30 IST
const mock = new MockTms({ rateLimit: 1e9, now: () => NOW });
let o: typeof import("@/lib/agent/orchestrator"), db: typeof import("@/lib/db"), cases: typeof import("@/lib/cases"), tenants: typeof import("@/lib/tms/tenants"), sync: typeof import("@/lib/sync"), writes: typeof import("@/lib/tms/writes");

beforeAll(async () => {
  delete process.env.DATABASE_URL;
  process.env.LLM_ENABLED = "false";
  process.env.TMS_BASE_URL = await mock.start();
  [o, db, cases, tenants, sync, writes] = await Promise.all([import("@/lib/agent/orchestrator"), import("@/lib/db"), import("@/lib/cases"), import("@/lib/tms/tenants"), import("@/lib/sync"), import("@/lib/tms/writes")]);
});
afterAll(() => mock.stop());
beforeEach(() => { Object.assign(mock.options, { errorRate: 0, lostResponseRate: 0, rateLimit: 1e9, down: false }); });

async function open(reason: string, over: Record<string, any> = {}) {
  const key = over.key ?? mock.createTenant(0);
  const tenant = await tenants.tenantForKey(key);
  const ndr = mock.addNdr(key, { reason_code: reason, brand: "Plum", address: { line1: "108, Civil Lines", city: "Mumbai", pincode: "400013" }, customer: { name: "Asha Rao", preferred_language: "en" }, ...over.ndr });
  const c = (await cases.fetchCase(tenant, ndr.awb, "test"))!;
  const start = await o.startConversation(c.id, "eval", NOW);
  const id = start.conversationId;
  return {
    id, key, tenant, c, opening: start.messages[0]?.text ?? "",
    say: async (text: string, clientId?: string) => (await o.handleCustomerMessage(id, text, clientId ?? null, NOW))!.messages.map((m) => m.text).join("\n"),
    tms: () => mock.shipment(key, ndr.awb),
    conv: async () => (await db.one("SELECT * FROM conversations WHERE id = $1", [id]))!,
    events: async () => (await db.query("SELECT type FROM events WHERE case_id = $1 ORDER BY id", [c.id])).map((e) => e.type),
  };
}

describe("workflows", () => {
  it("unreachable: books the slot only after a yes, and records every step", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    expect(t.opening).toContain("Plum");
    expect(t.opening).toContain("STOP");
    expect(await t.say("tomorrow evening")).toMatch(/Wed 23 Dec.*evening/);
    expect(t.tms().reattempts).toHaveLength(0);
    expect((await t.conv()).state).toBe("AWAITING_CONFIRMATION");
    expect(await t.say("Yes, correct")).toMatch(/^Done/);
    expect(t.tms().reattempts).toEqual([{ date: "2026-12-23", slot: "evening" }]);
    expect(await t.conv()).toMatchObject({ state: "RESOLVED", outcome: "rescheduled" });
    expect(await t.events()).toEqual(expect.arrayContaining(["ndr.received", "customer.contacted", "message.received", "customer.confirmed", "tms.write", "case.resolved"]));
    await t.say("yes");
    await t.say("tomorrow evening");
    expect(t.tms().reattempts).toHaveLength(1);
  });
  it("asks for the missing half of a slot", async () => {
    const t = await open("FUTURE_DELIVERY_REQUESTED");
    expect(await t.say("Thursday")).toMatch(/Morning, afternoon or evening/);
    expect(await t.say("morning")).toMatch(/Thu 24 Dec\), morning/);
    await t.say("ok");
    expect(t.tms().reattempts).toEqual([{ date: "2026-12-24", slot: "morning" }]);
  });
  it("Sunday and far dates: explains and proposes a valid day", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    expect(await t.say("next week evening")).toMatch(/next 3 days.*Fri 25 Dec/);
    expect(await t.say("yes")).toMatch(/^Done/);
    expect(t.tms().reattempts).toEqual([{ date: "2026-12-25", slot: "evening" }]);
  });
  it("wrong address in steps, with a bad pincode and an unserviceable one", async () => {
    const t = await open("ADDRESS_ISSUE");
    expect(await t.say("Flat 9, Lake View Apartments, MG Road")).toMatch(/landmark.*pincode/);
    expect(await t.say("City Mall")).toMatch(/pincode/);
    expect(await t.say("40002")).toMatch(/not a valid pincode/);
    expect(await t.say("990001")).toMatch(/do not deliver to pincode 990001/);
    expect(t.tms().writes).toHaveLength(0);
    expect(await t.say("400021")).toMatch(/Lake View.*City Mall.*400021/);
    expect(await t.say("yes")).toMatch(/address is updated/);
    expect(t.tms().ndr.address).toMatchObject({ line1: "Flat 9, Lake View Apartments, MG Road", landmark: "City Mall", pincode: "400021" });
    expect(await t.say("come tomorrow morning")).toMatch(/confirm/);
    await t.say("yes");
    expect(t.tms().reattempts).toHaveLength(1);
  });
  it("address and slot in one message: both written, address first", async () => {
    const t = await open("ADDRESS_ISSUE");
    await t.say("House 14, Kamaraj Nagar, near Hanuman temple, pincode 600020. Come tomorrow evening");
    await t.say("yes");
    expect(t.tms().writes.map((w) => w.action)).toEqual(["address", "reattempt"]);
  });
  it("not ordered: suggests checking at home, then marks RTO", async () => {
    const t = await open("CUSTOMER_REFUSED");
    expect(await t.say("I never ordered this")).toMatch(/family member/);
    expect(t.tms().rto).toBe(false);
    await t.say("I told you I never ordered this!");
    expect(t.tms().writes).toMatchObject([{ action: "rto", body: { reason: "Customer says not ordered" } }]);
  });
  it("changes their mind before confirming", async () => {
    const t = await open("CUSTOMER_REFUSED");
    await t.say("cancel it");
    expect(await t.say("wait, my brother ordered it. Come tomorrow morning")).toMatch(/Wed 23 Dec/);
    await t.say("yes");
    expect(t.tms().writes.map((w) => w.action)).toEqual(["reattempt"]);
  });
  it("yes, but a different slot", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    await t.say("tomorrow morning");
    expect(await t.say("yes but evening instead")).toMatch(/evening/);
    expect(t.tms().reattempts).toHaveLength(0);
    await t.say("yes");
    expect(t.tms().reattempts).toEqual([{ date: "2026-12-23", slot: "evening" }]);
  });
  it("cash not ready: switches to prepaid", async () => {
    const t = await open("COD_NOT_READY");
    await t.say("Can I pay by UPI?");
    expect(await t.say("yes")).toMatch(/Payment link: https:\/\/pay\.dellivery\.example\/DLV/);
    expect(t.tms().ndr.payment_mode).toBe("PREPAID_PENDING");
    expect((await db.one("SELECT payment_mode FROM ndr_cases WHERE id = $1", [t.c.id]))!.payment_mode).toBe("PREPAID_PENDING"); // a link was sent, nothing is paid yet
  });
  it("discount request: no promise, then still rescues the order", async () => {
    const t = await open("CUSTOMER_REFUSED");
    expect(await t.say("Give me 20% discount and I will accept it")).toMatch(/cannot change the price/);
    await t.say("fine, tomorrow evening");
    await t.say("yes");
    expect(t.tms().reattempts).toHaveLength(1);
  });
  it("replies in Hindi, Tamil and Hinglish and follows a switch", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    expect(await t.say("कल शाम को आइए")).toMatch(/पुष्टि.*बुधवार/);
    expect(await t.say("இல்லை, நாளை மறுநாள் காலை")).toMatch(/உறுதிப்படுத்தவும்/);
    expect(await t.say("nahi kal shaam ko hi bhejo")).toMatch(/Please confirm kijiye/);
  });
});

describe("safety", () => {
  it("STOP: one confirmation, TMS told, then silence for this phone on every shipment", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    await t.say("tomorrow evening");
    expect(await t.say("STOP")).toMatch(/opted out/);
    expect(t.tms()).toMatchObject({ optOut: true, reattempts: [] });
    expect(await db.query("SELECT action, status, last_error FROM tms_writes WHERE case_id = $1", [t.c.id])).toEqual([{ action: "opt-out", status: "succeeded", last_error: null }]);
    expect(await t.say("hello?")).toBe("");
    expect(await o.sendReminder(t.id)).toBe(false);
    expect(await o.sendOpsMessage(t.id, "hi", "desk")).toBe("opted_out");
    const again = await open("ADDRESS_ISSUE", { key: t.key, ndr: { customer: { name: "Asha Rao", phone: t.tms().ndr.customer.phone } } });
    expect(again.opening).toBe("");
  });
  it("abuse closes politely with no write; a later real request is still served", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    expect(await t.say("You people are useless idiots")).toMatch(/sorry/i);
    expect(await t.conv()).toMatchObject({ state: "FAILED", outcome: "closed_politely" });
    expect(t.tms().writes).toHaveLength(0);
    await t.say("ok come tomorrow evening");
    await t.say("yes");
    expect(t.tms().reattempts).toHaveLength(1);
  });
  it("legal threats go to a person and the agent stays silent", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    await t.say("I will complain in consumer court");
    expect(await t.conv()).toMatchObject({ state: "ESCALATED", mode: "human" });
    expect(await t.say("tomorrow evening")).toBe("");
  });
  it("one reminder at most, then the desk", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    expect(await Promise.all([o.sendReminder(t.id), o.sendReminder(t.id)])).toEqual(expect.arrayContaining([true, false]));
    expect(await o.giveToDesk(t.id, NOW)).toBe(true);
    expect(await t.conv()).toMatchObject({ state: "ESCALATED", outcome: "no_reply", reminder_count: 1 });
  });
  it("stores no raw phone number anywhere and masks tool traces", async () => {
    const t = await open("ADDRESS_ISSUE");
    const phone = t.tms().ndr.customer.phone;
    await t.say("Flat 9, Lake View Apartments, near City Mall, pincode 400021");
    await t.say("yes");
    const all = JSON.stringify([await db.query("SELECT * FROM ndr_cases"), await db.query("SELECT * FROM agent_actions"), await db.query("SELECT * FROM events")]);
    expect(all).not.toContain(phone);
    expect(JSON.stringify(await db.query("SELECT * FROM agent_actions"))).not.toContain("Lake View");
  });
  it("the audit log cannot be edited", async () => {
    await open("ADDRESS_ISSUE");
    await expect(db.query("DELETE FROM events")).rejects.toThrow(/append-only/);
  });
  it("human takeover silences the agent until release", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    await o.takeOver(t.id, "desk@dellivery.demo");
    expect(await t.say("tomorrow evening")).toBe("");
    await o.releaseToAgent(t.id, "desk@dellivery.demo");
    expect(await t.say("tomorrow evening")).toMatch(/confirm/);
  });
});

describe("a TMS that misbehaves", () => {
  it("lost responses and 500s never double-book", async () => {
    Object.assign(mock.options, { errorRate: 0.25, lostResponseRate: 0.5 });
    await Promise.all(Array.from({ length: 12 }, async () => {
      const t = await open("CUSTOMER_NOT_REACHABLE");
      await t.say("tomorrow evening");
      await Promise.all([t.say("yes"), t.say("yes")]); // double tap
      expect(t.tms().reattempts).toHaveLength(1);
    }));
  });
  it("outage: tells the customer the truth, then finishes by itself with the same key", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    await t.say("tomorrow evening");
    mock.options.down = true;
    const args = { tenantId: t.tenant.id, caseId: t.c.id, ndrId: t.c.ndr_id, awb: t.c.awb, action: "reattempt" as const, payload: { date: "2026-12-23", slot: "evening" }, actor: "agent" };
    expect((await writes.writeToTms({ ...args, budgetMs: 1_500 })).status).toBe("pending");
    const other = await o.opsWrite(t.id, { reattempt: { date: "2026-12-24", slot: "morning" } }, "desk", NOW);
    expect(other).toMatchObject({ status: "rejected", error: expect.stringContaining("still being sent") });
    mock.options.down = false;
    await writes.sweepWrites();
    expect(await t.say("yes")).toMatch(/^Done/);
    expect(t.tms().reattempts).toHaveLength(1);
  });
  it("a change of mind after booking replaces the slot, only after a fresh yes, also when it goes back", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    await t.say("tomorrow evening");
    await t.say("yes");
    expect(await t.say("actually morning please")).toMatch(/confirm.*Wed 23 Dec.*morning/);
    expect(t.tms().reattempts).toHaveLength(1);
    await t.say("yes");
    await t.say("sorry, evening was better");
    await t.say("yes");
    expect(t.tms().reattempts.map((r) => r.slot)).toEqual(["evening", "morning", "evening"]);
    expect(new Set(t.tms().writes.map((w) => w.key)).size).toBe(3);
  });
  it("cancelling after booking is confirmed first; undoing a return needs a person", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    await t.say("tomorrow evening");
    await t.say("yes");
    expect(await t.say("cancel it, I don't want it")).toMatch(/YES to confirm/);
    expect(t.tms().rto).toBe(false);
    await t.say("yes");
    expect(t.tms().rto).toBe(true);
    expect(await t.say("sorry, please deliver tomorrow morning")).toMatch(/Our team will check/);
    expect(t.tms().reattempts).toHaveLength(1);
    expect((await t.conv()).mode).toBe("human");
  });
  it("sandbox shipments share one phone, so STOP covers only that shipment there", async () => {
    const key = mock.createTenant(0);
    const make = async () => {
      const r = await fetch(`${process.env.TMS_BASE_URL}/v1/sandbox/ndr`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ reason_code: "ADDRESS_ISSUE" }) });
      const c = (await cases.fetchCase(await tenants.tenantForKey(key), (await r.json()).awb, "test"))!;
      return o.startConversation(c.id, "eval", NOW);
    };
    const first = await make();
    await o.handleCustomerMessage(first.conversationId, "STOP", null, NOW);
    expect((await make()).messages).toHaveLength(1);
  });
  it("the same message delivered twice is handled once", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    const a = await t.say("tomorrow evening", "m1");
    expect(await t.say("tomorrow evening", "m1")).toBe(a);
    expect((await db.query("SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'customer'", [t.id])).length).toBe(1);
  });
  it("starting twice greets once", async () => {
    const t = await open("CUSTOMER_NOT_REACHABLE");
    const again = await o.startConversation(t.c.id, "eval", NOW);
    expect(again).toMatchObject({ conversationId: t.id, created: false });
    expect((await db.query("SELECT 1 FROM messages WHERE conversation_id = $1", [t.id])).length).toBe(1);
  });
  it("respects 429 and the client-side limit", async () => {
    const { reserve } = await import("@/lib/tms/limiter");
    const waits = [];
    for (let i = 0; i < 8; i++) waits.push((await reserve("limiter-test", 60_000))!);
    expect(waits.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(waits[7]).toBeGreaterThan(4_000);
    expect(await reserve("limiter-test", 100)).toBeNull();
  });
});

it("imports the paginated backlog in resumable steps without contacting anyone, then contacts new events", async () => {
  process.env.TMS_API_KEY = mock.createTenant(230);
  const live = await tenants.liveTenant();
  await db.query("DELETE FROM rate_limits");
  expect(await sync.syncNdr(live, 2)).toMatchObject({ pages: 2, added: 100, backlogDone: false });
  await db.query("DELETE FROM rate_limits");
  expect(await sync.syncNdr(live, 2)).toMatchObject({ added: 100, backlogDone: false });
  await db.query("DELETE FROM rate_limits");
  expect(await sync.syncNdr(live, 2)).toMatchObject({ added: 30, backlogDone: true });
  expect(await db.query("SELECT 1 FROM conversations WHERE tenant_id = 'live'")).toHaveLength(0);
  mock.addNdr(process.env.TMS_API_KEY!, {}); // appended on the last page, like the real sandbox
  await db.query("DELETE FROM rate_limits");
  expect(await sync.syncNdr(live, 3)).toMatchObject({ added: 1 });
  expect(await db.query("SELECT 1 FROM conversations WHERE tenant_id = 'live'")).toHaveLength(1);
  const { overview, listCases } = await import("@/lib/metrics");
  expect(await overview("live")).toMatchObject({ total_ndr: 231, contacted: 1, rescued: 0 });
  expect((await listCases({ source: "live", page: 10, per_page: 25 })).rows).toHaveLength(6);
});
