import { json, one, query } from "./db";
import { fingerprint } from "./crypto";
import { addEvent } from "./events";
import { maskPhone } from "./privacy";
import { tmsRequest } from "./tms/client";
import type { Tenant } from "./tms/tenants";

export interface NdrEvent {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: string;
  courier_remark?: string;
  attempt_no?: number;
  attempted_at?: string;
  payment_mode?: string;
  cod_amount?: number;
  status?: string;
  customer: { name?: string; phone?: string; preferred_language?: string | null };
  address: { line1: string; landmark?: string; city: string; pincode: string };
  items?: { sku?: string; name: string; qty: number }[];
}
export interface CaseRow {
  id: string; tenant_id: string; ndr_id: string; awb: string; brand: string; reason_code: string; courier_remark: string | null;
  attempt_no: number | null; attempted_at: string | null; payment_mode: string; cod_amount: number; customer_name: string; phone_masked: string; phone_hash: string;
  preferred_language: string | null; address: any; items: any[]; tms_status: string; original: any; reattempt: any; created_at: string; updated_at: string;
}

/**
 * Stores NDR events. One row per ndr_id, so a webhook, a poll and a retry of either all land on the same
 * case, while a second failed attempt (new ndr_id) becomes a new case. Returns only the new rows.
 */
export async function ingest(tenant: Tenant, events: NdrEvent[], source: string): Promise<CaseRow[]> {
  const valid = events.filter((e) => e?.ndr_id && e.awb && e.reason_code && e.address);
  if (!valid.length) return [];
  const rows = valid.map((e) => ({
    ndr_id: e.ndr_id, awb: e.awb, brand: e.brand ?? "Unknown", reason_code: e.reason_code, courier_remark: e.courier_remark ?? null,
    attempt_no: e.attempt_no ?? null, attempted_at: e.attempted_at ?? null, payment_mode: e.payment_mode ?? "COD", cod_amount: Math.round(e.cod_amount ?? 0),
    customer_name: e.customer?.name ?? "Customer", phone_masked: maskPhone(e.customer?.phone), phone_hash: customerKey(e),
    preferred_language: e.customer?.preferred_language ?? null, address: e.address, items: e.items ?? [], tms_status: e.status === "closed" ? "closed" : "open",
    original: { address: e.address, payment_mode: e.payment_mode ?? "COD" },
  }));
  const inserted = await query<CaseRow>(
    `INSERT INTO ndr_cases (tenant_id, ndr_id, awb, brand, reason_code, courier_remark, attempt_no, attempted_at, payment_mode, cod_amount,
                            customer_name, phone_masked, phone_hash, preferred_language, address, items, tms_status, original)
     SELECT $1, r.ndr_id, r.awb, r.brand, r.reason_code, r.courier_remark, r.attempt_no, r.attempted_at, r.payment_mode, r.cod_amount,
            r.customer_name, r.phone_masked, r.phone_hash, r.preferred_language, r.address, r.items, r.tms_status, r.original
       FROM jsonb_to_recordset($2::jsonb) AS r(ndr_id text, awb text, brand text, reason_code text, courier_remark text, attempt_no int, attempted_at timestamptz,
            payment_mode text, cod_amount int, customer_name text, phone_masked text, phone_hash text, preferred_language text, address jsonb, items jsonb, tms_status text, original jsonb)
     ON CONFLICT (tenant_id, ndr_id) DO NOTHING RETURNING *`,
    [tenant.id, json(rows)],
  );
  if (inserted.length) {
    await query(
      `INSERT INTO events (tenant_id, case_id, type, title, detail, actor)
       SELECT tenant_id, id, 'ndr.received', 'NDR received from TMS', jsonb_build_object('reason', reason_code, 'remark', courier_remark, 'attempt_no', attempt_no, 'source', $2::text), 'tms'
         FROM ndr_cases WHERE id = ANY($1::uuid[])`,
      [`{${inserted.map((r) => r.id).join(",")}}`, source],
    );
    await query("INSERT INTO brand_configs (brand) SELECT DISTINCT brand FROM ndr_cases WHERE tenant_id = $1 ON CONFLICT DO NOTHING", [tenant.id]);
  }
  return inserted;
}

/**
 * Who an opt-out applies to: the phone number. Exception: shipments made with POST /v1/sandbox/ndr (ids start
 * with NDRS) all carry the same phone, so there one STOP would silence every other test customer.
 */
const customerKey = (e: NdrEvent) => fingerprint(!e.customer?.phone ? e.awb : /^NDRS/.test(e.ndr_id) ? `${e.customer.phone}|${e.awb}` : e.customer.phone);

/** The TMS wraps lists as {"data": [...]} or similar; accept the common names. */
export const listOf = (body: any): NdrEvent[] => (Array.isArray(body) ? body : (body?.data ?? body?.items ?? body?.events ?? body?.ndr ?? body?.results ?? (body?.ndr_id ? [body] : [])));

/** Reads one shipment's NDR from the TMS (the source of truth) and stores it. */
export async function fetchCase(tenant: Tenant, awb: string, source: string): Promise<CaseRow | undefined> {
  const { data } = await tmsRequest(tenant.apiKey, "GET", `/v1/ndr?awb=${encodeURIComponent(awb)}`);
  const list = listOf(data).filter((e) => e.awb === awb);
  const latest = list.sort((a, b) => (b.attempted_at ?? "").localeCompare(a.attempted_at ?? ""))[0];
  if (!latest) return undefined;
  await ingest(tenant, [latest], source);
  return one<CaseRow>("SELECT * FROM ndr_cases WHERE tenant_id = $1 AND ndr_id = $2", [tenant.id, latest.ndr_id]);
}

export interface BrandConfig { brand: string; tone: "friendly" | "formal"; allowed_actions: string[]; languages: string[] }
export async function brandConfig(brand: string): Promise<BrandConfig> {
  await query("INSERT INTO brand_configs (brand) VALUES ($1) ON CONFLICT DO NOTHING", [brand]);
  return (await one<BrandConfig>("SELECT brand, tone, allowed_actions, languages FROM brand_configs WHERE brand = $1", [brand]))!;
}

export const isOptedOut = async (c: Pick<CaseRow, "tenant_id" | "phone_hash">) =>
  Boolean(await one("SELECT 1 AS x FROM opt_outs WHERE tenant_id = $1 AND phone_hash = $2", [c.tenant_id, c.phone_hash]));

export { addEvent };
