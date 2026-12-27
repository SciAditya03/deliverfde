"use client";
import { Mic, Phone, PhoneOff } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ErrorNote, useApi } from "@/components/ui";

const VOICE: Record<string, string> = { en: "en-IN", hinglish: "hi-IN", hi: "hi-IN", ta: "ta-IN" };
/** Voice channel for customers who do not reply on chat. It runs in the browser (Web Speech API), not over a phone line. The words go through the same agent. */
export default function Call() {
  const { id } = useParams<{ id: string }>();
  const { data, reload } = useApi(`/api/conversations/${id}`, 0);
  const [phase, setPhase] = useState<"ringing" | "speaking" | "listening" | "thinking" | "ready" | "ended">("ringing");
  const [lines, setLines] = useState<[string, string][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const recogniser = useRef<any>(null);
  const live = useRef(false);
  useEffect(() => () => { live.current = false; speechSynthesis.cancel(); recogniser.current?.abort(); }, []);

  function speak(text: string, lang: string) {
    setLines((l) => [...l, ["Agent", text]]);
    setPhase("speaking");
    const u = new SpeechSynthesisUtterance(text.replace(/[\p{Extended_Pictographic}]/gu, "").replace(/Reply STOP[^.]*\.|Messages band karne[^.]*\.|संदेश बंद[^।]*।|செய்திகளை நிறுத்த[^.]*\./, ""));
    u.lang = VOICE[lang] ?? "en-IN";
    const voice = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-") === u.lang);
    if (voice) u.voice = voice;
    u.onend = u.onerror = () => live.current && listen(lang);
    speechSynthesis.speak(u);
  }
  function listen(lang: string) {
    const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Recognition) { setPhase("ready"); setError("This browser cannot listen. Use Chrome, or type your answer below."); return; }
    const r = (recogniser.current = new Recognition());
    r.lang = VOICE[lang] ?? "en-IN";
    let heard = false;
    r.onresult = (e: any) => { heard = true; void answer(e.results[0][0].transcript); };
    r.onerror = (e: any) => { if (e.error === "not-allowed") setError("Allow the microphone, or type your answer below."); };
    r.onend = () => { if (!heard && live.current) setPhase("ready"); };
    setPhase("listening");
    r.start();
  }
  async function answer(text: string) {
    setPhase("thinking"); setError(null);
    setLines((l) => [...l, ["You", text]]);
    try {
      const { messages } = await api("/api/chat/message", { body: { conversation_id: id, text, client_id: crypto.randomUUID() } });
      const fresh = await api(`/api/conversations/${id}`);
      void reload();
      if (!live.current) return;
      if (messages.length) speak(messages.map((m: any) => m.text).join(" "), fresh.language);
      else setPhase("ready");
    } catch (e) { setError((e as Error).message); setPhase("ready"); }
  }
  function pickUp() {
    live.current = true;
    const last = data.messages.findLast((m: any) => m.sender === "agent");
    if (last) speak(last.text, data.language); else setPhase("ready");
  }
  function hangUp() { live.current = false; speechSynthesis.cancel(); recogniser.current?.abort(); setPhase("ended"); }
  const LABEL = { ringing: "Incoming call", speaking: "Speaking", listening: "Listening, please talk", thinking: "One moment", ready: "Your turn", ended: "Call ended" };
  return (
    <main className="grid min-h-dvh place-items-center bg-brand-dark p-5 text-white">
      <div className="w-full max-w-md space-y-6 text-center">
        <div><p className="text-white/70" aria-live="polite">{LABEL[phase]}</p><h1 className="text-2xl font-semibold">{data?.brand ?? "…"} delivery</h1><p className="text-sm text-white/60">Browser voice call. No phone line is used.</p></div>
        <div className="max-h-80 space-y-2 overflow-y-auto text-left">{lines.map(([who, t], i) => <p key={i} className={`rounded-lg px-3 py-2 ${who === "You" ? "ml-10 bg-white/20" : "mr-10 bg-white/10"}`}>{t}</p>)}</div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {phase !== "ringing" && phase !== "ended" && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { speechSynthesis.cancel(); recogniser.current?.abort(); void answer(typed); setTyped(""); } }}><input aria-label="Type instead" className="field" placeholder="Type instead" value={typed} onChange={(e) => setTyped(e.target.value)} /><button className="btn">Send</button></form>}
        <div className="flex justify-center gap-6">
          {phase === "ringing" && <button aria-label="Answer" disabled={!data} onClick={pickUp} className="grid size-16 place-items-center rounded-full bg-[#1fa463]"><Phone /></button>}
          {phase === "ready" && <button aria-label="Talk" onClick={() => listen(data.language)} className="grid size-16 place-items-center rounded-full bg-white/20"><Mic /></button>}
          {phase !== "ended" && <button aria-label="Hang up" onClick={hangUp} className="grid size-16 place-items-center rounded-full bg-[#c5352f]"><PhoneOff /></button>}
        </div>
      </div>
    </main>
  );
}
