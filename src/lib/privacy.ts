/** PII masking for logs, stored tool traces and anything sent to a third-party LLM. */

export const maskPhone = (phone: string | null | undefined) => {
  const digits = (phone ?? "").replace(/\D/g, "").slice(-10);
  return digits.length < 10 ? "" : `${digits.slice(0, 2)}xxxxxx${digits.slice(-2)}`;
};

/** Words that suggest free text contains an address. Such text never leaves our servers. */
const ADDRESS_HINT =
  /\b(flat|house|plot|door|shop|room|floor|block|tower|wing|villa|bungalow|apartments?|apts?|society|residency|enclave|sector|phase|lane|street|st\.|road|rd\.?|marg|gali|galli|mohalla|nagar|colony|vihar|layout|cross|salai|theru|landmark|near|opp(?:osite)?|behind|beside|next to|ke paas|ke pass|ke saamne|ke samne|ke peeche|makaan|makan|ghar ka number)\b|के पास|के सामने|के पीछे|मकान|फ्लैट|गली|नगर|रोड|सेक्टर|कॉलोनी|मोहल्ला|அருகில்|எதிரில்|பின்னால்|தெரு|நகர்|சாலை|வீட்டு|பிளாட்/i;

export const looksLikeAddress = (text: string) => ADDRESS_HINT.test(text) || /\d{4,}/.test(text);

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const UPI = /\b[\w.-]{3,}@[a-z]{2,}\b/gi;
const LONG_NUMBER = /(?:\+?\d[\s-]?){4,}\d?/g;

/** Replaces phone numbers, pincodes, e-mails, UPI ids and known customer details with placeholders. */
export function maskText(text: string, known: { name?: string | null; address?: Record<string, unknown> | null } = {}): string {
  let out = text.replace(EMAIL, "[EMAIL]").replace(UPI, "[UPI]").replace(LONG_NUMBER, "[NUMBER]");
  const names = (known.name ?? "").split(/\s+/).filter((n) => n.length > 2);
  const places = String(known.address?.line1 ?? "").split(",").map((p) => p.trim()).filter((p) => p.length > 3);
  for (const [list, token] of [[names, "[NAME]"], [places, "[ADDRESS]"]] as const)
    for (const word of list) out = out.replace(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), token);
  return out;
}

const SECRET_KEYS = /phone|line1|landmark|address|customer_name|^name$|note|api_key|authorization/i;

/** Masks an object before it is logged or stored in agent_actions. */
export function maskObject(value: unknown): unknown {
  if (typeof value === "string") return maskText(value);
  if (Array.isArray(value)) return value.map(maskObject);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => {
        if (k === "address" && v && typeof v === "object") return [k, maskObject(v)];
        return [k, SECRET_KEYS.test(k) && v ? "[masked]" : /pincode|awb|ndr_id|date|key$/i.test(k) ? v : maskObject(v)];
      }),
    );
  return value;
}

export function log(level: "info" | "warn" | "error", message: string, detail: Record<string, unknown> = {}) {
  console[level](JSON.stringify({ level, message: maskText(message), ...(maskObject(detail) as object) }));
}
