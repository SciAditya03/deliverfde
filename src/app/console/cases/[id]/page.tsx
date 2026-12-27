"use client";
import Link from "next/link";
import { ArrowLeft, ExternalLink, Phone } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EventList } from "@/components/activity";
import { address, dateTime, inr, LANGUAGES, payment, REASONS, time } from "@/components/format";
import { api, Badge, Empty, ErrorNote, Panel, Skeleton, StatusBadge, useApi } from "@/components/ui";

const istDate = (offset: number) => new Date(Date.now() + 5.5 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);
export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const { data: c, error, reload } = useApi(`/api/ndr/${id}`, 3_000);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [form, setForm] = useState<"slot" | "address" | "rto" | null>(null);
  const [tab, setTab] = useState<"timeline" | "tools" | "writes" | "tms">("timeline");
  const [tms, setTms] = useState<any>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const n = c?.messages.length ?? 0;
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); }, [n]);

  async function run(name: string, fn: () => Promise<unknown>, done: string) {
    setBusy(name); setProblem(null); setOk(null);
    try { const r: any = await fn(); setOk(r?.status === "pending" ? "The TMS is not answering. The change is queued and will be retried." : done); setForm(null); await reload(); return true; } catch (e) { setProblem((e as Error).message); return false; } finally { setBusy(null); }
  }
  if (error && !c) return <ErrorNote>{error}</ErrorNote>;
  if (!c) return <Skeleton rows={12} />;
  const conv = c.conversation;
  const ops = (body: object) => api(`/api/conversations/${conv.id}/ops`, { body });
  const human = conv?.mode === "human";
  const closed = conv && ["RESOLVED", "FAILED"].includes(conv.state);
  const changed = address(c.original.address) !== address(c.address);
  return (
    <>
      <Link href="/console/cases" className="mb-3 inline-flex items-center gap-1 text-sm text-soft hover:text-ink"><ArrowLeft size={14} />NDR cases</Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">{c.customer_name}<StatusBadge state={conv?.state} outcome={conv?.outcome} mode={conv?.mode} />{c.opted_out && <Badge tone="bad">STOP: do not message</Badge>}{c.source === "eval" && <Badge>Test run</Badge>}</h1>
          <p className="text-sm text-soft">{c.brand} · {c.items.map((i: any) => i.name).join(", ")} · {inr(c.cod_amount)} {payment(c.payment_mode)} · {c.phone_masked} · <span className="font-mono text-xs">{c.awb}</span></p></div>
        <div className="flex flex-wrap gap-2">
          {!conv && <button className="btn btn-primary" disabled={!!busy} onClick={() => run("start", () => api("/api/agent/start", { body: { case_ids: [id] } }), "Customer contacted.")}>{busy ? "Contacting…" : "Contact customer"}</button>}
          {conv && <Link className="btn" target="_blank" href={`/chat/${conv.id}`}><ExternalLink size={14} />Customer’s view</Link>}
          {conv && !c.opted_out && <Link className="btn" target="_blank" href={`/call/${conv.id}`}><Phone size={14} />Voice call</Link>}
          {conv && !closed && conv.reminder_count === 0 && !human && <button className="btn" disabled={!!busy} onClick={() => run("remind", () => ops({ action: "remind" }), "Reminder sent. No further reminders are allowed.")}>Send the one reminder</button>}
          {conv && conv.reminder_count === 1 && !human && !closed && conv.state !== "ESCALATED" && <button className="btn" disabled={!!busy} onClick={() => run("desk", () => ops({ action: "to_desk" }), "Moved to the desk queue.")}>No reply: move to desk</button>}
          {conv && (human ? <button className="btn" disabled={!!busy} onClick={() => run("release", () => ops({ action: "release" }), "The agent is handling this conversation again.")}>Give back to agent</button> : <button className="btn btn-primary" disabled={!!busy} onClick={() => run("takeover", () => ops({ action: "takeover" }), "You have this conversation. The agent is silent.")}>Take over</button>)}
        </div>
      </div>
      {problem && <div className="mb-3"><ErrorNote>{problem}</ErrorNote></div>}
      {ok && <p role="status" className="mb-3 rounded-md bg-brand-tint px-3 py-2 text-sm text-brand">{ok}</p>}
      {conv?.escalation_reason && (human || conv.state === "ESCALATED") && <p className="mb-3 rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">Handed to the desk: {conv.escalation_reason}{conv.assigned_to && `. Assigned to ${conv.assigned_to}`}</p>}
      <div className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
        <div className="space-y-4">
          <section className="card flex h-[520px] flex-col">
            <header className="flex items-center justify-between border-b border-line px-4 py-2.5"><h2 className="text-sm font-semibold">Conversation</h2>{conv && <span className="text-xs text-soft">{LANGUAGES[conv.language]} · {human ? `${conv.assigned_to ?? "The desk"} is replying` : "agent is replying"}</span>}</header>
            <div ref={scroller} className="flex-1 space-y-2 overflow-y-auto bg-paper p-4">
              {!conv ? <Empty>This customer has not been contacted yet.</Empty> : c.messages.map((m: any) => (
                <div key={m.id} className={`flex ${m.sender === "customer" ? "" : "justify-end"}`}>
                  <div className={`max-w-[80%] rounded-lg border px-3 py-2 ${m.sender === "customer" ? "border-line bg-white" : m.sender === "ops" ? "border-info/20 bg-info-tint" : "border-brand/15 bg-brand-tint"}`}>
                    <p className="whitespace-pre-wrap break-words">{m.text}</p>
                    <p className="mt-0.5 text-[11px] text-faint">{m.sender === "customer" ? "Customer" : m.sender === "ops" ? m.meta.by : `Agent, ${m.meta.engine === "llm" ? "understood by the LLM" : m.meta.engine === "rules" ? "understood by rules" : "fixed text"}`} · {time(m.created_at)}</p>
                  </div>
                </div>))}
            </div>
            {conv && <form className="flex gap-2 border-t border-line p-3" onSubmit={async (e) => { e.preventDefault(); if (await run("msg", () => ops({ action: "message", text }), "Sent.")) setText(""); }}>
              <input aria-label="Reply to customer" className="field" disabled={c.opted_out} value={text} onChange={(e) => setText(e.target.value)} placeholder={c.opted_out ? "The customer opted out" : human ? "Reply to the customer" : "Replying takes over from the agent"} />
              <button className="btn btn-primary" disabled={!text.trim() || !!busy || c.opted_out}>Send</button></form>}
          </section>
          <Panel title="Shipment" note={`${REASONS[c.reason_code] ?? c.reason_code}: ${c.courier_remark ?? ""}. Attempt ${c.attempt_no}, ${dateTime(c.attempted_at)}`}>
            <table className="w-full text-left text-sm"><thead className="text-xs text-faint"><tr><th className="pb-1 font-medium" /><th className="pb-1 font-medium">Before</th><th className="pb-1 font-medium">After</th></tr></thead><tbody>
              {[["Address", address(c.original.address), address(c.address), changed], ["Payment", c.original.payment_mode, payment(c.payment_mode), c.original.payment_mode !== c.payment_mode], ["Next attempt", "none", c.reattempt ? `${c.reattempt.date}, ${c.reattempt.slot}` : "none", !!c.reattempt], ["NDR in TMS", "open", c.tms_status, c.tms_status !== "open"]].map(([k, a, b, diff]) => <tr key={k as string} className="border-t border-line align-top"><td className="py-1.5 pr-3 text-soft">{k}</td><td className="py-1.5 pr-3">{a}</td><td className={`py-1.5 ${diff ? "font-semibold text-brand" : ""}`}>{b}</td></tr>)}</tbody></table>
            {conv && <div className="mt-4 border-t border-line pt-3">
              <div className="flex flex-wrap gap-2">
                <button className="btn" onClick={() => setForm(form === "slot" ? null : "slot")}>Schedule re-attempt</button><button className="btn" onClick={() => setForm(form === "address" ? null : "address")}>Correct address</button>
                <button className="btn" disabled={!!busy || /prepaid/i.test(c.payment_mode)} onClick={() => run("prepaid", () => ops({ action: "prepaid" }), "Switched to prepaid in the TMS.")}>Switch to prepaid</button><button className="btn btn-danger" onClick={() => setForm(form === "rto" ? null : "rto")}>Mark RTO</button>
              </div>
              {form === "slot" && <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run("slot", () => api("/api/tms/reschedule", { body: { conversation_id: conv.id, date: f.get("date"), slot: f.get("slot") } }), "Re-attempt scheduled in the TMS."); }}>
                <label className="label">Date<input type="date" name="date" required min={istDate(0)} max={istDate(3)} defaultValue={istDate(1)} className="field mt-1" /></label><label className="label">Slot<select name="slot" className="field mt-1"><option>morning</option><option>afternoon</option><option>evening</option></select></label><button className="btn btn-primary" disabled={!!busy}>{busy === "slot" ? "Writing to TMS…" : "Write to TMS"}</button><span className="text-xs text-faint">Up to 3 days ahead, not Sunday</span></form>}
              {form === "address" && <form className="mt-3 grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)); void run("address", () => api("/api/tms/address", { method: "PATCH", body: { conversation_id: conv.id, ...f } }), "Address updated in the TMS."); }}>
                <label className="label col-span-2">House number and street<input name="line1" required defaultValue={c.address.line1} className="field mt-1" /></label><label className="label">Landmark<input name="landmark" defaultValue={c.address.landmark} className="field mt-1" /></label><label className="label">City<input name="city" required defaultValue={c.address.city} className="field mt-1" /></label><label className="label">Pincode<input name="pincode" required pattern="[1-9][0-9]{5}" title="6 digits" defaultValue={c.address.pincode} className="field mt-1" /></label><button className="btn btn-primary self-end" disabled={!!busy}>{busy === "address" ? "Checking and writing…" : "Check pincode and write to TMS"}</button></form>}
              {form === "rto" && <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run("rto", () => ops({ action: "rto", reason: f.get("reason") }), "RTO confirmed in the TMS."); }}><label className="label grow">Reason for the return<input name="reason" required minLength={3} defaultValue="Customer refused on call" className="field mt-1" /></label><button className="btn btn-danger" disabled={!!busy}>Confirm RTO in TMS</button></form>}
            </div>}
          </Panel>
        </div>
        <section className="card self-start">
          <div className="flex gap-1 border-b border-line px-2 pt-2" role="tablist">{([["timeline", `Timeline (${c.events.length})`], ["tools", `Agent tools (${c.actions.length})`], ["writes", `TMS writes (${c.writes.length})`], ["tms", "Live TMS record"]] as const).map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-2.5 py-2 text-sm font-medium ${tab === k ? "border-brand text-brand" : "border-transparent text-soft hover:text-ink"}`}>{t}</button>)}</div>
          <div className="max-h-[820px] overflow-y-auto p-4">
            {tab === "timeline" && <EventList events={c.events} />}
            {tab === "tools" && (c.actions.length ? <ul className="divide-y divide-line">{c.actions.map((a: any) => <li key={a.id} className="py-2"><div className="flex items-center justify-between gap-2"><code className="font-mono text-[13px]">{a.tool}()</code><span className="flex items-center gap-2 text-xs text-faint">{a.duration_ms} ms <Badge tone={a.ok ? "good" : "bad"}>{a.ok ? "ok" : "failed"}</Badge></span></div><pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-soft">{JSON.stringify(a.input)} → {JSON.stringify(a.output)}</pre></li>)}</ul> : <Empty>The agent has not used a tool yet.</Empty>)}
            {tab === "writes" && (c.writes.length ? <ul className="divide-y divide-line">{c.writes.map((w: any) => <li key={w.id} className="space-y-1 py-2"><div className="flex items-center justify-between"><span className="font-medium">{w.action}</span><Badge tone={w.status === "succeeded" ? "good" : w.status === "pending" ? "warn" : "bad"}>{w.status}</Badge></div><div className="text-xs text-soft">{Object.values(w.payload).filter(Boolean).join(", ") || "no details"} · {w.attempts} {w.attempts === 1 ? "request" : "requests"} · {w.actor}</div><div className="break-all font-mono text-[11px] text-faint">Idempotency-Key: {w.idempotency_key}</div>{w.last_error && <div className="text-xs text-bad">{w.last_error}</div>}</li>)}</ul> : <Empty>Nothing has been written to the TMS for this shipment.</Empty>)}
            {tab === "tms" && (conv ? <div className="space-y-3"><button className="btn" disabled={!!busy} onClick={() => run("tms", async () => setTms(await api(`/api/tms/shipment?conversation_id=${conv.id}`)), "Read from the TMS.")}>{busy === "tms" ? "Reading…" : "Read from the TMS now"}</button>{tms && <pre className="overflow-auto rounded bg-paper p-3 font-mono text-xs">{JSON.stringify(tms, null, 2)}</pre>}</div> : <Empty>Contact the customer first.</Empty>)}
          </div>
        </section>
      </div>
    </>
  );
}
