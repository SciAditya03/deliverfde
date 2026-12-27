import { beforeEach, describe, expect, it, vi } from "vitest";
// The Anthropic client is replaced: these tests check what we would SEND and how we treat what comes back.
const parse = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", async (original) => {
  const real: any = await original();
  class Fake { messages = { parse }; static APIError = real.default.APIError; }
  return { ...real, default: Fake };
});
process.env.ANTHROPIC_API_KEY = "test-key-not-real";
process.env.LLM_ENABLED = "true";
delete process.env.DATABASE_URL;
const { askLlm, shouldAskLlm } = await import("@/lib/agent/llm");
const { readWithRules } = await import("@/lib/agent/rules");
const { query, one } = await import("@/lib/db");

const now = new Date("2026-12-22T05:00:00Z");
const ctx = { awaiting: "open" as const, now, reason: "CUSTOMER_NOT_REACHABLE", conversationId: "", known: { name: "Asha Rao", address: { line1: "108, Civil Lines", city: "Mumbai", pincode: "400013" } } };
const answer = (o: object) => ({ stop_reason: "end_turn", usage: { input_tokens: 900, output_tokens: 60 }, parsed_output: { intents: [], delivery_date: null, slot: null, language: "en", ...o } });
beforeEach(async () => {
  parse.mockReset();
  await query("INSERT INTO tenants (id, label, kind, key_enc, key_hash) VALUES ('t','t','eval','x','x') ON CONFLICT DO NOTHING");
  await query("INSERT INTO ndr_cases (tenant_id, ndr_id, awb, brand, reason_code, payment_mode, cod_amount, customer_name, phone_masked, phone_hash, address, items, original) VALUES ('t','n','a','Plum','X','COD',1,'A','x','h','{}','[]','{}') ON CONFLICT DO NOTHING");
  await query("INSERT INTO conversations (case_id, tenant_id, origin, memory) SELECT id, 't', 'test', '{}' FROM ndr_cases ON CONFLICT DO NOTHING");
  ctx.conversationId = (await one<{ id: string }>("SELECT id FROM conversations"))!.id;
});

describe("LLM reader", () => {
  it("never sends names, phone numbers, e-mails or addresses", async () => {
    parse.mockResolvedValue(answer({ intents: ["wants_delivery"] }));
    const text = "Asha Rao here, my cousin will be free once the wedding guests leave, ring 98765 43210 or asha.rao@example.com";
    await askLlm(text, readWithRules(text, { awaiting: "open", now }), ctx);
    const sent = JSON.stringify(parse.mock.calls[0][0].messages);
    for (const secret of ["Asha", "Rao", "98765", "43210", "example.com", "Civil Lines", "400013"]) expect(sent).not.toContain(secret);
    expect(sent).toContain("wedding guests");
  });
  it("is not asked about addresses, STOP or complaints", () => {
    for (const text of ["Flat 9, Lake View Apartments, MG Road 560038", "STOP", "I will go to the police about your courier"])
      expect(shouldAskLlm(text, { ...readWithRules(text, { awaiting: "open", now }), coverage: 0 })).toBe(false);
  });
  it("turns a structured answer into the same signals the rules use, and records the cost", async () => {
    parse.mockResolvedValue(answer({ intents: ["wants_delivery"], delivery_date: "2026-12-24", slot: "evening" }));
    const u = await askLlm("once the guests leave on the 24th", readWithRules("x", { awaiting: "open", now }), ctx);
    expect(u).toMatchObject({ signals: ["want"], dayOffset: 2, slot: "evening", engine: "llm" });
    expect((await one("SELECT ok, cost_inr FROM llm_calls ORDER BY id DESC LIMIT 1"))!).toMatchObject({ ok: true });
  });
  it("falls back to the rules when the model fails, refuses or invents a date", async () => {
    const rules = readWithRules("tomorrow evening", { awaiting: "open", now });
    parse.mockRejectedValueOnce(new Error("timeout"));
    expect(await askLlm("tomorrow evening", rules, ctx)).toBe(rules);
    parse.mockResolvedValueOnce({ stop_reason: "refusal", usage: { input_tokens: 1, output_tokens: 0 }, parsed_output: null });
    expect(await askLlm("tomorrow evening", rules, ctx)).toBe(rules);
    parse.mockResolvedValueOnce(answer({ delivery_date: "2026-02-31" }));
    expect((await askLlm("x", rules, ctx)).dayOffset).toBeUndefined();
  });
});
