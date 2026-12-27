import { createServer, type IncomingMessage, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { addDays, dateProblem, todayIst } from "./agent/dates";

/**
 * SIMULATED TMS for tests and offline development. It follows the documented sandbox API and can be told
 * to misbehave: random 500s, lost responses (the write happened, the caller sees a dropped connection)
 * and 429s. It is never used by the deployed app.
 */
export interface MockOptions { errorRate?: number; lostResponseRate?: number; rateLimit?: number; now?: () => Date; down?: boolean }
interface Shipment { ndr: any; reattempts: any[]; writes: { action: string; body: any; key?: string }[]; rto: boolean; optOut: boolean; timeline: any[] }
interface MockTenant { key: string; shipments: Map<string, Shipment>; order: string[]; idempotency: Map<string, { status: number; body: any }>; hits: number[]; seq: number }

export class MockTms {
  readonly tenants = new Map<string, MockTenant>();
  readonly requests: { method: string; path: string; at: number; status: number }[] = [];
  private server?: Server;
  url = "";
  constructor(public options: MockOptions = {}) {}

  private readonly seed = readFileSync(path.join(process.cwd(), "data/ndr_events.jsonl"), "utf8").trim().split("\n");

  createTenant(size = this.seed.length): string {
    const key = `mock_${randomBytes(9).toString("hex")}`;
    const prefix = key.slice(5, 11).toUpperCase();
    const t: MockTenant = { key, shipments: new Map(), order: [], idempotency: new Map(), hits: [], seq: 0 };
    for (const line of this.seed.slice(0, size)) this.add(t, JSON.parse(line.replaceAll("SAMPLE", prefix)));
    this.tenants.set(key, t);
    return key;
  }
  private add(t: MockTenant, ndr: any) {
    t.shipments.set(ndr.awb, { ndr: { ...ndr, status: "open" }, reattempts: [], writes: [], rto: false, optOut: false, timeline: [{ event: "ndr.created", at: ndr.attempted_at }] });
    t.order.push(ndr.awb);
    return ndr;
  }
  /** kind "S" marks shipments made through /v1/sandbox/ndr: ids start with NDRS and all share one phone, as in the real sandbox. */
  addNdr(key: string, over: Record<string, any> = {}, kind = "") {
    const t = this.tenants.get(key)!;
    const base = JSON.parse(this.seed[t.seq % this.seed.length]);
    const n = ++t.seq;
    const id = `${kind}${key.slice(5, 11).toUpperCase()}N${n}`;
    return this.add(t, { ...base, ...over, ndr_id: `NDR${id}`, awb: `DLV${id}`, attempted_at: new Date().toISOString(), customer: { ...base.customer, phone: `9${String(100000000 + n * 7919 + t.order.length)}`, ...over.customer } });
  }
  shipment(key: string, awb: string) {
    return this.tenants.get(key)!.shipments.get(awb)!;
  }

  async start(port = 0) {
    this.server = createServer(async (req, res) => {
      const body = await read(req);
      const roll = Math.random();
      const { errorRate = 0, lostResponseRate = 0 } = this.options;
      const isWrite = req.method === "POST" && req.url!.startsWith("/v1/shipments");
      if (this.options.down || (roll < errorRate && !req.url!.includes("/tenants"))) return this.reply(req, res, 500, { error: { code: "INTERNAL", message: "Upstream timeout" } });
      const { status, data, headers } = this.handle(req, body);
      if (isWrite && status < 300 && roll < errorRate + lostResponseRate) {
        this.requests.push({ method: req.method!, path: req.url!, at: Date.now(), status: -1 });
        return void req.socket.destroy(); // the write happened, the answer is lost
      }
      this.reply(req, res, status, data, headers);
    });
    await new Promise<void>((r) => this.server!.listen(port, "127.0.0.1", r));
    this.url = `http://127.0.0.1:${(this.server!.address() as any).port}`;
    return this.url;
  }
  stop = () => new Promise<void>((r) => { this.server?.closeAllConnections(); this.server ? this.server.close(() => r()) : r(); });

  private reply(req: IncomingMessage, res: any, status: number, data: any, headers: Record<string, string> = {}) {
    this.requests.push({ method: req.method!, path: req.url!, at: Date.now(), status });
    res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(data));
  }

  private handle(req: IncomingMessage, body: any): { status: number; data: any; headers?: Record<string, string> } {
    const url = new URL(req.url!, "http://x");
    const p = url.pathname;
    if (req.method === "POST" && p === "/v1/sandbox/tenants") return { status: 201, data: { api_key: this.createTenant() } };
    const t = this.tenants.get((req.headers.authorization ?? "").replace("Bearer ", ""));
    if (!t) return { status: 401, data: { error: { message: "invalid api key" } } };
    const now = Date.now();
    t.hits = t.hits.filter((h) => h > now - 60_000);
    if (t.hits.length >= (this.options.rateLimit ?? 30)) return { status: 429, data: { error: { message: "rate limited" } }, headers: { "retry-after": String(Math.ceil((t.hits[0] + 60_000 - now) / 1000)) } };
    t.hits.push(now);

    if (p === "/v1/ndr") {
      const awb = url.searchParams.get("awb");
      if (awb) return { status: 200, data: { data: t.shipments.has(awb) ? [t.shipments.get(awb)!.ndr] : [], next_page: null } };
      const page = Number(url.searchParams.get("page") ?? 1), per = Math.min(50, Number(url.searchParams.get("per_page") ?? 50));
      const status = url.searchParams.get("status");
      const all = t.order.map((a) => t.shipments.get(a)!.ndr).filter((n) => !status || n.status === status);
      return { status: 200, data: { data: all.slice((page - 1) * per, page * per), page, per_page: per, total: all.length, next_page: page * per < all.length ? page + 1 : null } };
    }
    if (p === "/v1/sandbox/ndr") return { status: 201, data: this.addNdr(t.key, { reason_code: body.reason_code, customer: { name: body.customer_name ?? "Test Customer", preferred_language: body.language ?? null, phone: "9167021521" } }, "S") };
    if (p === "/v1/webhooks") return { status: 201, data: { ok: true } };
    const pin = p.match(/^\/v1\/pincodes\/(.+)$/)?.[1];
    if (pin) return !/^[1-9]\d{5}$/.test(pin) ? { status: 200, data: { pincode: pin, valid: false, serviceable: false } } : { status: 200, data: { pincode: pin, valid: true, serviceable: !pin.startsWith("99") } };
    const m = p.match(/^\/v1\/shipments\/([^/]+)(?:\/(.+))?$/);
    const s = m && t.shipments.get(decodeURIComponent(m[1]));
    if (!m || !s) return { status: 404, data: { error: { message: "not found" } } };
    if (!m[2]) return { status: 200, data: { ...this.view(s), timeline: s.timeline } };

    const key = req.headers["idempotency-key"] as string | undefined;
    if (key && t.idempotency.has(key)) { const r = t.idempotency.get(key)!; return { status: r.status, data: r.body }; }
    const result = this.write(s, m[2], body, key);
    if (key && result.status < 500) t.idempotency.set(key, { status: result.status, body: result.data });
    return result;
  }

  private view(s: Shipment) {
    const last = s.reattempts.at(-1) ?? null;
    return { awb: s.ndr.awb, status: s.rto ? "RTO_CONFIRMED" : last ? "REATTEMPT_SCHEDULED" : "NDR", next_attempt: last, address: s.ndr.address, payment_mode: s.ndr.payment_mode,
      payment_link: s.ndr.payment_mode === "COD" ? null : `https://pay.dellivery.example/${s.ndr.awb}`, opted_out: s.optOut };
  }
  private write(s: Shipment, action: string, body: any, key?: string): { status: number; data: any } {
    const clock = this.options.now?.() ?? new Date();
    if (action === "reattempt") {
      if (!["morning", "afternoon", "evening"].includes(body.slot)) return { status: 422, data: { error: { message: "invalid slot" } } };
      const problem = dateProblem(body.date, undefined, clock);
      if (problem === "sunday" || problem === "too_far" || problem === "past") return { status: 422, data: { error: { message: `date not allowed: ${problem} (today ${todayIst(clock)}, max ${addDays(todayIst(clock), 3)})` } } };
      s.reattempts.push({ date: body.date, slot: body.slot });
      s.ndr.status = "closed";
    } else if (action === "address") {
      if (!/^[1-9]\d{5}$/.test(body.pincode) || body.pincode.startsWith("99")) return { status: 422, data: { error: { message: "pincode not serviceable" } } };
      s.ndr.address = { ...s.ndr.address, ...body };
    } else if (action === "payment-mode") s.ndr.payment_mode = "PREPAID_PENDING";
    else if (action === "rto") { s.rto = true; s.ndr.status = "closed"; }
    else if (action === "opt-out") s.optOut = true;
    else return { status: 404, data: { error: { message: "not found" } } };
    s.writes.push({ action, body, key });
    s.timeline.push({ event: action, at: new Date().toISOString(), ...body });
    return { status: 200, data: this.view(s) };
  }
}

async function read(req: IncomingMessage) {
  let s = "";
  for await (const chunk of req) s += chunk;
  try { return JSON.parse(s || "{}"); } catch { return {}; }
}
