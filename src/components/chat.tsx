"use client";
import { ArrowUp, Check, MapPin, Package } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { inr, REASONS, time } from "./format";
import { api, useApi } from "./ui";

interface Msg { id: number | string; sender: string; text: string; options?: string[] | null; engine?: string | null; created_at: string; failed?: boolean }

/** Builds the sentence a customer would type, in their language, so the form uses the same path as free text. */
const addressText = (lang: string, line1: string, landmark: string, pin: string) =>
  ({
    en: `My address is ${line1}, near ${landmark}, pincode ${pin}`, hinglish: `Address hai ${line1}, ${landmark} ke paas, pincode ${pin}`,
    hi: `पता है ${line1}, ${landmark} के पास, पिनकोड ${pin}`, ta: `முகவரி ${line1}, ${landmark} அருகில், பின்கோடு ${pin}`,
  })[lang] ?? "";

export function Chat({ id, onChange, tall = false }: { id: string; onChange?: () => void; tall?: boolean }) {
  const { data, error, reload } = useApi(`/api/conversations/${id}`, 3000);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<Msg[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const messages: Msg[] = [...(data?.messages ?? []), ...pending];
  const typing = pending.some((p) => !p.failed);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [messages.length, typing]);

  async function send(text: string, clientId: string = crypto.randomUUID()) {
    if (!text.trim() || typing) return;
    setDraft(""); setProblem(null); setForm(false);
    const mine: Msg = { id: clientId, sender: "customer", text, created_at: new Date().toISOString() };
    setPending([mine]);
    try {
      await api("/api/chat/message", { body: { conversation_id: id, text, client_id: clientId } });
      await reload();
      setPending([]);
    } catch (e) {
      setPending([{ ...mine, failed: true }]); // resending uses the same client_id, so it can never be handled twice
      setProblem((e as Error).message);
    }
    onChange?.();
  }

  if (error && !data) return <div className="p-6 text-center text-sm text-bad">{error}</div>;
  const last = messages.at(-1);
  const options = last?.sender === "agent" && !data?.opted_out ? last.options ?? [] : [];
  return (
    <div className={`flex flex-col overflow-hidden bg-[#ece7df] ${tall ? "h-dvh" : "h-[640px]"}`}>
      <header className="flex items-center gap-3 bg-brand-dark px-3 py-2.5 text-white">
        <span className="grid size-9 place-items-center rounded-full bg-white/15"><Package size={18} /></span>
        <div className="min-w-0"><div className="truncate font-medium">{data?.brand ?? "…"} delivery</div>
          <div className="text-xs text-white/75">{typing ? "typing…" : data?.mode === "human" ? "Dellivery team member" : "Dellivery automated assistant"}</div></div>
      </header>
      {data && (
        <div className="border-b border-black/10 bg-white px-3 py-2 text-xs text-soft">
          <div className="flex justify-between gap-2"><span className="truncate font-medium text-ink">{data.items.map((i: any) => i.name).join(", ")}</span>
            <span className="whitespace-nowrap">{/prepaid/i.test(data.payment_mode) ? "Prepaid" : `${inr(data.cod_amount)} cash`}</span></div>
          <div className="flex justify-between gap-2"><span>Not delivered: {REASONS[data.reason_code] ?? data.reason_code}</span><span className="font-mono text-[11px]">{data.awb}</span></div>
          {data.reattempt && <div className="font-medium text-brand">Next attempt: {data.reattempt.date}, {data.reattempt.slot}</div>}
        </div>
      )}
      <div ref={scroller} className="flex-1 space-y-1.5 overflow-y-auto px-3 py-3" aria-live="polite">
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.sender === "customer" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-[14px] shadow-[0_1px_0.5px_rgba(0,0,0,0.13)] ${m.sender === "customer" ? "rounded-tr-none bg-[#d8fdd2]" : "rounded-tl-none bg-white"}`}>
              {m.sender === "ops" && <div className="text-xs font-medium text-info">Dellivery team</div>}
              <span className="whitespace-pre-wrap break-words">{m.text}</span>
              <span className="float-right ml-2 mt-1.5 inline-flex items-center gap-0.5 text-[10px] text-faint">{time(m.created_at)}{m.sender === "customer" && (m.failed ? <span className="text-bad">not sent</span> : <Check size={12} className="text-info" />)}</span>
            </div>
          </div>
        ))}
        {typing && <div className="flex w-14 justify-center gap-1 rounded-lg rounded-tl-none bg-white px-3 py-3" aria-label="Assistant is typing"><i className="dot" /><i className="dot [animation-delay:.2s]" /><i className="dot [animation-delay:.4s]" /></div>}
        {data?.opted_out && <p className="mx-auto w-fit rounded bg-white/70 px-2 py-1 text-xs text-soft">You opted out. No more messages will be sent.</p>}
      </div>
      {problem && <div role="alert" className="flex items-center justify-between gap-2 bg-bad-tint px-3 py-2 text-xs text-bad"><span>{problem}</span>{pending[0]?.failed && <button className="font-semibold underline" onClick={() => send(pending[0].text, String(pending[0].id))}>Send again</button>}</div>}
      {options.length > 0 && !typing && !form && (
        <div className="flex flex-wrap gap-1.5 px-3 pb-2">{options.map((o) => <button key={o} onClick={() => send(o)} className="rounded-full border border-brand/30 bg-white px-3 py-1.5 text-[13px] font-medium text-brand hover:bg-brand-tint">{o}</button>)}</div>
      )}
      {form && (
        <form className="grid grid-cols-2 gap-2 border-t border-black/10 bg-white p-3" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void send(addressText(data?.language ?? "en", String(f.get("line1")).trim(), String(f.get("landmark")).trim(), String(f.get("pin")).trim())); }}>
          <label className="label col-span-2">House or flat number, street<input name="line1" required minLength={4} className="field mt-0.5" placeholder="Flat 302, Shanti Apartments" /></label>
          <label className="label">Landmark<input name="landmark" required className="field mt-0.5" placeholder="SBI ATM" /></label>
          <label className="label">Pincode<input name="pin" required inputMode="numeric" className="field mt-0.5" placeholder="560038" /></label>
          <button type="button" className="btn" onClick={() => setForm(false)}>Cancel</button><button className="btn btn-primary">Send address</button>
        </form>
      )}
      <form className="flex items-center gap-2 bg-[#f3efe9] px-2 py-2" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        <button type="button" aria-label="Fill in an address" title="Fill in an address" className="grid size-10 shrink-0 place-items-center rounded-full text-soft hover:bg-black/5" onClick={() => setForm(!form)}><MapPin size={19} /></button>
        <input aria-label="Message" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} placeholder="Message" className="min-w-0 flex-1 rounded-full bg-white px-4 py-2.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-brand" />
        <button aria-label="Send" disabled={!draft.trim() || typing} className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-white"><ArrowUp size={19} /></button>
      </form>
    </div>
  );
}
