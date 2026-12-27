"use client";
import Link from "next/link";
import { Phone, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Chat } from "@/components/chat";
import { address, LANGUAGES, payment, REASONS } from "@/components/format";
import { api, Badge, ErrorNote, Logo, StatusBadge, useApi } from "@/components/ui";

const HINTS: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: "Try “not tomorrow, day after in the evening”, then confirm.", ADDRESS_ISSUE: "Send an address with a 5-digit pincode first, and see it refused.",
  FUTURE_DELIVERY_REQUESTED: "Ask for Sunday, or for next week.", CUSTOMER_REFUSED: "Ask for a 20% discount, or say you never ordered it.", COD_NOT_READY: "Ask to pay by UPI.",
};
export default function Demo() {
  const [reason, setReason] = useState("CUSTOMER_NOT_REACHABLE");
  const [language, setLanguage] = useState("hinglish");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [tms, setTms] = useState<any>(null);
  const [reading, setReading] = useState(false);
  const { data: conv, reload } = useApi(id ? `/api/conversations/${id}` : null, 3000);

  async function start() {
    setBusy(true); setError(null); setTms(null);
    try { setId((await api("/api/demo", { body: { reason_code: reason, language, customer_name: "Asha Rao" } })).conversation_id); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  async function readTms() {
    setReading(true); setError(null);
    try { setTms(await api(`/api/tms/shipment?conversation_id=${id}`)); } catch (e) { setError((e as Error).message); }
    setReading(false);
  }
  const rows: [string, string, string][] = conv ? [
    ["Address", address(conv.original.address), address(conv.address)], ["Payment", conv.original.payment_mode, payment(conv.payment_mode)],
    ["Next attempt", "none", conv.reattempt ? `${conv.reattempt.date}, ${conv.reattempt.slot}` : "none"], ["Return to seller", "no", conv.outcome === "rto" ? "yes" : "no"], ["Messages allowed", "yes", conv.opted_out ? "no, opted out" : "yes"],
  ] : [];
  return (
    <main className="mx-auto max-w-6xl px-5 py-5">
      <header className="mb-5 flex items-center justify-between"><Link href="/"><Logo /></Link><Link href="/login" className="btn">Ops console</Link></header>
      <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
        <div className="space-y-4">
          <div><h1 className="text-2xl font-semibold tracking-tight">Be the customer</h1><p className="text-soft">This creates a new failed delivery in the TMS sandbox and starts the agent on it.</p></div>
          <section className="card space-y-4 p-4">
            <fieldset><legend className="label mb-1.5">Why did the delivery fail?</legend>
              <div className="flex flex-wrap gap-2">{Object.entries(REASONS).map(([k, v]) => <button key={k} aria-pressed={reason === k} onClick={() => setReason(k)} className={`btn ${reason === k ? "!border-brand !bg-brand-tint !text-brand" : ""}`}>{v}</button>)}</div></fieldset>
            <fieldset><legend className="label mb-1.5">Customer’s language (you can switch while chatting)</legend>
              <div className="flex flex-wrap gap-2">{Object.entries(LANGUAGES).map(([k, v]) => <button key={k} aria-pressed={language === k} onClick={() => setLanguage(k)} className={`btn ${language === k ? "!border-brand !bg-brand-tint !text-brand" : ""}`}>{v}</button>)}</div></fieldset>
            <div className="flex flex-wrap items-center gap-3"><button className="btn btn-primary !px-4 !py-2" disabled={busy} onClick={start}>{busy ? "Creating shipment…" : id ? "Start another shipment" : "Create shipment and start"}</button><span className="text-sm text-soft">{HINTS[reason]}</span></div>
            {error && <ErrorNote>{error}</ErrorNote>}
          </section>
          {conv && (
            <section className="card">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5"><h2 className="font-semibold">Shipment <span className="font-mono text-sm font-normal">{conv.awb}</span></h2><StatusBadge state={conv.state} outcome={conv.outcome} mode={conv.mode} /></header>
              <table className="w-full text-left text-sm"><thead className="text-xs text-faint"><tr><th className="px-4 py-2 font-medium">Field</th><th className="px-2 py-2 font-medium">Before</th><th className="px-4 py-2 font-medium">Now</th></tr></thead>
                <tbody>{rows.map(([k, a, b]) => <tr key={k} className="border-t border-line align-top"><td className="px-4 py-2 text-soft">{k}</td><td className="px-2 py-2">{a}</td><td className={`px-4 py-2 ${a !== b ? "font-semibold text-brand" : ""}`}>{b}</td></tr>)}</tbody></table>
              <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
                <button className="btn" onClick={readTms} disabled={reading}><RefreshCw size={14} className={reading ? "animate-spin" : ""} />{reading ? "Reading…" : "Read this shipment from the TMS"}</button>
                <Link className="btn" href={`/call/${id}`} target="_blank"><Phone size={14} />Take it as a voice call</Link>
                <Link className="btn" href={`/console/cases/${conv.case_id}`}>Open in the console</Link>
              </div>
              {tms && <div className="border-t border-line px-4 py-3"><div className="mb-1 flex items-center gap-2 text-xs text-soft"><Badge tone="good">Live</Badge>Answer of GET /v1/shipments/{conv.awb}</div><pre className="max-h-72 overflow-auto rounded bg-paper p-3 font-mono text-xs">{JSON.stringify(tms, null, 2)}</pre></div>}
            </section>
          )}
        </div>
        <div className="self-start overflow-hidden rounded-2xl border border-line shadow-sm lg:sticky lg:top-5">{id ? <Chat key={id} id={id} onChange={reload} /> : <div className="grid h-[640px] place-items-center bg-[#ece7df] px-10 text-center text-soft">The customer’s chat opens here once you create a shipment.</div>}</div>
      </div>
    </main>
  );
}
