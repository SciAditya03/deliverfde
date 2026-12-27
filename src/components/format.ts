export const REASONS: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: "Customer unreachable", ADDRESS_ISSUE: "Wrong address", FUTURE_DELIVERY_REQUESTED: "Asked for later", CUSTOMER_REFUSED: "Refused / not ordered", COD_NOT_READY: "Cash not ready",
};
export const LANGUAGES: Record<string, string> = { en: "English", hinglish: "Hinglish", hi: "Hindi", ta: "Tamil" };
export const OUTCOMES: Record<string, string> = {
  rescheduled: "Rescheduled", address_updated: "Address fixed", prepaid: "Switched to prepaid", rto: "RTO confirmed", opted_out: "Opted out", closed_politely: "Closed politely",
  no_reply: "No reply", handed_over: "With the desk", in_progress: "In progress",
};
export const STATES: Record<string, string> = {
  CREATED: "Created", ANALYSING: "Analysing", CONTACT_PENDING: "Waiting for reply", CUSTOMER_REPLIED: "In conversation", AWAITING_CONFIRMATION: "Awaiting confirmation",
  RESOLVING: "Writing to TMS", RESOLVED: "Resolved", ESCALATED: "Needs the desk", FAILED: "Not recovered",
};
export const inr = (n: number | null | undefined, digits = 0) => (n == null ? "–" : `₹${n.toLocaleString("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: digits })}`);
export const count = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-IN");
export const pct = (n: number | null | undefined) => (n == null ? "–" : `${(n * 100).toFixed(n > 0 && n < 0.1 ? 1 : 0)}%`);
export const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
export const dateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "–");
export function duration(s: number | null | undefined) {
  if (s == null) return "–";
  if (s < 90) return `${Math.round(s)} sec`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}
export const address = (a: any) => [a?.line1, a?.landmark && `near ${a.landmark}`, a?.city, a?.pincode].filter(Boolean).join(", ");
export const payment = (mode: string) => (/pending/i.test(mode) ? "Prepaid, link sent" : /prepaid/i.test(mode) ? "Prepaid" : mode);
