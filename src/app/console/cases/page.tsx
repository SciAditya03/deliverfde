"use client";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { address, count, dateTime, inr, LANGUAGES, payment, REASONS } from "@/components/format";
import { api, Empty, ErrorNote, PageTitle, Skeleton, SourcePicker, StatusBadge, useApi } from "@/components/ui";
const STATUS = { "": "Any status", not_contacted: "Not contacted", in_progress: "With the agent", needs_attention: "Needs the desk", rescued: "Rescued", rto: "RTO confirmed", not_recovered: "Not recovered" };

function Cases() {
  const router = useRouter();
  const params = useSearchParams();
  const get = (k: string, d = "") => params.get(k) ?? d;
  const [q, setQ] = useState(get("q"));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries({ page: "", ...changes })) v ? next.set(k, v) : next.delete(k);
    router.replace(`/console/cases?${next}`, { scroll: false });
  };
  useEffect(() => { const t = setTimeout(() => { if (q !== get("q")) set({ q }); }, 300); return () => clearTimeout(t); }, [q]); // eslint-disable-line
  const { data, error, reload } = useApi(`/api/ndr?${params}`, 6_000);
  const { data: brands } = useApi("/api/brands");
  const page = Number(get("page", "1"));
  const sort = get("sort", "attempted_at"), dir = get("dir", "desc");
  const Head = ({ k, children }: { k: string; children: React.ReactNode }) => (
    <th className="px-3 py-2 font-medium" aria-sort={sort === k ? (dir === "asc" ? "ascending" : "descending") : "none"}><button className="inline-flex items-center gap-1 hover:text-ink" onClick={() => set({ sort: k, dir: sort === k && dir === "desc" ? "asc" : "desc" })}>{children}{sort === k && (dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button></th>
  );
  async function contact() {
    setBusy(true); setNote(null);
    try { const r = await api("/api/agent/start", { body: { case_ids: [...picked] } }); setNote(`${r.started.filter((s: any) => s.contacted).length} customers contacted.`); setPicked(new Set()); await reload(); } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  }
  const contactable = (data?.rows ?? []).filter((r: any) => !r.conversation_id);
  const pick = (k: string, label: string, options: Record<string, string>) => <select aria-label={label} className="field !w-auto" value={get(k)} onChange={(e) => set({ [k]: e.target.value })}>{Object.entries(options).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;
  return (
    <>
      <PageTitle title="NDR cases" note={data ? `${count(data.total)} shipments match` : "Loading…"}><SourcePicker value={get("source", "live")} onChange={(v) => set({ source: v })} /></PageTitle>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input type="search" aria-label="Search" className="field !w-64" placeholder="AWB, customer name or pincode" value={q} onChange={(e) => setQ(e.target.value)} />
        {pick("status", "Status", STATUS)}{pick("reason", "Reason", { "": "Any reason", ...REASONS })}{pick("language", "Language", { "": "Any language", ...LANGUAGES })}
        {pick("brand", "Brand", { "": "Any brand", ...Object.fromEntries((brands?.brands ?? []).map((b: any) => [b.brand, b.brand])) })}
        <button className="btn btn-primary ml-auto" disabled={!picked.size || busy} onClick={contact}>{busy ? "Contacting…" : `Contact selected (${picked.size})`}</button>
      </div>
      {note && <p role="status" className="mb-3 rounded-md bg-brand-tint px-3 py-2 text-sm text-brand">{note}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="card overflow-x-auto">
        {!data ? <div className="p-4"><Skeleton rows={12} /></div> : !data.rows.length ? <Empty>No shipments match these filters. {get("source", "live") === "live" && !params.size ? "The backlog import has just started; rows appear within a minute." : ""}</Empty> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-soft"><tr>
              <th className="py-2 pl-4 pr-1"><input type="checkbox" aria-label="Select all not contacted" checked={contactable.length > 0 && contactable.every((r: any) => picked.has(r.id))} disabled={!contactable.length} onChange={(e) => setPicked(new Set(e.target.checked ? contactable.map((r: any) => r.id) : []))} /></th>
              <Head k="customer">Customer</Head><th className="px-3 py-2 font-medium">Reason</th><Head k="brand">Brand</Head><Head k="cod_amount">Amount</Head><th className="hidden px-3 py-2 font-medium 2xl:table-cell">Address</th><Head k="attempted_at">Failed attempt</Head><th className="px-3 py-2 font-medium">Language</th><th className="px-3 py-2 font-medium">Status</th></tr></thead>
            <tbody>{data.rows.map((r: any) => (
              <tr key={r.id} className="border-t border-line first:border-t-0 hover:bg-paper/70">
                <td className="py-2 pl-4 pr-1"><input type="checkbox" aria-label={`Select ${r.awb}`} disabled={!!r.conversation_id} checked={picked.has(r.id)} onChange={(e) => { const n = new Set(picked); e.target.checked ? n.add(r.id) : n.delete(r.id); setPicked(n); }} /></td>
                <td className="px-3 py-2"><Link href={`/console/cases/${r.id}`} className="font-medium text-ink hover:text-brand hover:underline">{r.customer_name}</Link><div className="font-mono text-[11px] text-faint">{r.awb} · {r.phone_masked}</div></td>
                <td className="px-3 py-2">{REASONS[r.reason_code] ?? r.reason_code}<div className="text-xs text-faint">{r.courier_remark}</div></td>
                <td className="whitespace-nowrap px-3 py-2">{r.brand}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{inr(r.cod_amount)}<div className="text-xs text-faint">{payment(r.payment_mode)}</div></td>
                <td className="hidden max-w-60 truncate px-3 py-2 text-soft 2xl:table-cell" title={address(r.address)}>{address(r.address)}</td>
                <td className="whitespace-nowrap px-3 py-2">{dateTime(r.attempted_at)}<div className="text-xs text-faint">attempt {r.attempt_no}</div></td>
                <td className="px-3 py-2">{LANGUAGES[r.language] ?? "–"}</td>
                <td className="px-3 py-2"><StatusBadge state={r.state} outcome={r.outcome} mode={r.mode} />{r.reattempt && <div className="mt-0.5 whitespace-nowrap text-xs text-faint">{r.reattempt.date}, {r.reattempt.slot}</div>}</td>
              </tr>))}</tbody>
          </table>)}
      </div>
      {data && data.total > data.per_page && <div className="mt-3 flex items-center justify-end gap-3 text-sm text-soft"><span>Page {page} of {Math.ceil(data.total / data.per_page)}</span><button className="btn" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>Previous</button><button className="btn" disabled={!data.next_page} onClick={() => set({ page: String(page + 1) })}>Next</button></div>}
    </>
  );
}
export default function Page() { return <Suspense fallback={<Skeleton rows={12} />}><Cases /></Suspense>; }
