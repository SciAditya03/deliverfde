import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/components/ui";

const STEPS = [
  ["A delivery fails", "The TMS reports it by webhook. A poller catches the events the webhook drops."],
  ["The agent writes to the customer", "In English, Hindi, Hinglish or Tamil, with an opening that fits the failure reason."],
  ["The customer confirms a fix", "A new slot, a corrected address with a pincode check, online payment, or a return."],
  ["The TMS is updated once", "Retries reuse one idempotency key, so a lost response never books a courier twice."],
  ["The desk sees all of it", "Every message, decision and write is on the shipment's timeline. Anyone can take over."],
];
export default function Home() {
  return (
    <main>
      <div className="bg-brand-dark text-white">
        <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4"><Logo light /><Link href="/login" className="text-sm font-medium text-white/85 hover:text-white">Ops sign-in</Link></header>
        <div className="mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-12 lg:grid-cols-[1.2fr_1fr] lg:items-center">
          <div>
            <h1 className="max-w-xl text-4xl font-semibold leading-[1.12] tracking-tight sm:text-5xl">Turn failed delivery attempts into successful customer resolutions.</h1>
            <p className="mt-5 max-w-lg text-lg text-white/80">About 18% of cash-on-delivery orders fail on the first attempt. This agent reaches the customer on chat, agrees a fix and writes it back to the courier system.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/demo" className="inline-flex items-center gap-2 rounded-md bg-white px-5 py-3 font-semibold text-brand-dark hover:bg-brand-tint">Try it as a customer <ArrowRight size={18} /></Link>
              <Link href="/login" className="inline-flex items-center rounded-md border border-white/35 px-5 py-3 font-semibold hover:bg-white/10">Open the ops console</Link>
            </div>
            <p className="mt-4 text-sm text-white/65">No WhatsApp account needed. The chat is a web channel built for this pilot, and the TMS is the Dellivery sandbox.</p>
          </div>
          <div className="space-y-2 rounded-xl bg-[#ece7df] p-4 text-ink" aria-label="Example conversation">
            {[["a", "Namaste Kavya! Humara courier aapka Plum order dene aaya tha, par aapse contact nahi ho paya. Dobara kab aayein?"], ["c", "kal ghar pe nahi tha, parso shaam ko bhej do"], ["a", "Please confirm kijiye: delivery parso, shaam. Kya yeh sahi hai?"], ["c", "Haan sahi hai"], ["a", "Ho gaya. Courier parso shaam ko dobara aayega."]].map(([who, t], i) => (
              <div key={i} className={`flex ${who === "c" ? "justify-end" : ""}`}><p className={`max-w-[85%] rounded-lg px-3 py-2 ${who === "c" ? "bg-[#d8fdd2]" : "bg-white"}`}>{t}</p></div>
            ))}
            <p className="pt-1 text-xs text-soft">Example. The live chat writes to the TMS sandbox.</p>
          </div>
        </div>
      </div>
      <section className="mx-auto max-w-6xl px-5 py-14">
        <h2 className="text-2xl font-semibold tracking-tight">What happens to a failed delivery</h2>
        <ol className="mt-6 divide-y divide-line border-y border-line">
          {STEPS.map(([t, d], i) => <li key={t} className="grid gap-1 py-4 sm:grid-cols-[2rem_17rem_1fr] sm:gap-4"><span className="font-mono text-faint">{i + 1}</span><span className="font-semibold">{t}</span><span className="text-soft">{d}</span></li>)}
        </ol>
        <h2 className="mt-12 text-2xl font-semibold tracking-tight">See it in five minutes</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {[["/demo", "1. Rescue a shipment", "Pick a failure reason and a language, chat as the customer and watch the TMS record change."], ["/login", "2. Work the desk", "Filter the live list, open a case, read its timeline, take over and reply."], ["/login", "3. Check the numbers", "Rescue rate, time to resolve, savings and cost per rescued shipment."]].map(([href, t, d]) => (
            <Link key={t} href={href} className="card p-5 hover:border-brand"><h3 className="font-semibold">{t}</h3><p className="mt-1 text-soft">{d}</p></Link>
          ))}
        </div>
      </section>
    </main>
  );
}
