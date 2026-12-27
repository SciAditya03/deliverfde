import { config } from "../config";
import { decrypt, encrypt, fingerprint } from "../crypto";
import { one } from "../db";

/** A tenant is one TMS API key. "live" feeds the console; "eval" tenants come from the test hooks. */
export interface Tenant {
  id: string;
  label: string;
  kind: "live" | "eval";
  webhook_url: string | null;
  apiKey: string;
}
const unpack = ({ key_enc, ...t }: any): Tenant => ({ ...t, apiKey: decrypt(key_enc) });

async function save(id: string, label: string, kind: string, apiKey: string) {
  return one(
    `INSERT INTO tenants (id, label, kind, key_enc, key_hash) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *`,
    [id, label, kind, encrypt(apiKey), fingerprint(apiKey)],
  );
}

export async function tenantById(id: string): Promise<Tenant> {
  const row = await one("SELECT * FROM tenants WHERE id = $1", [id]);
  if (!row) throw new Error("unknown tenant");
  return unpack(row);
}

/** The tenant behind an API key passed to the test hooks (which may also be the live one). */
export async function tenantForKey(apiKey: string): Promise<Tenant> {
  const hash = fingerprint(apiKey);
  const find = () => one("SELECT * FROM tenants WHERE key_hash = $1", [hash]);
  return unpack((await find()) ?? (await save(`eval_${hash.slice(0, 12)}`, "Test hook tenant", "eval", apiKey)) ?? (await find()));
}

/** The console's tenant: TMS_API_KEY if set, otherwise a sandbox tenant created once and stored encrypted. */
export async function liveTenant(): Promise<Tenant> {
  const existing = await one("SELECT * FROM tenants WHERE kind = 'live'");
  if (existing) return unpack(existing);
  const apiKey = config.tmsApiKey || (await createSandboxTenant("NDR Rescue console"));
  await save("live", "Pilot (live)", "live", apiKey);
  return unpack(await one("SELECT * FROM tenants WHERE kind = 'live'"));
}

export async function createSandboxTenant(name: string): Promise<string> {
  let last = "";
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const r = await fetch(`${config.tmsBaseUrl}/v1/sandbox/tenants`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
        signal: AbortSignal.timeout(10_000),
      });
      const data: any = await r.json().catch(() => null);
      const key = data?.api_key ?? data?.key ?? data?.tenant?.api_key ?? data?.data?.api_key;
      if (r.ok && key) return key;
      last = `HTTP ${r.status}`;
    } catch (e) {
      last = String(e);
    }
    await new Promise((res) => setTimeout(res, 300 * 2 ** attempt));
  }
  throw new Error(`Could not create a TMS sandbox tenant (${last})`);
}
