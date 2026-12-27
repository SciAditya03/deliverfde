"use client";
import { useState } from "react";
import { LANGUAGES } from "@/components/format";
import { useUser } from "@/components/shell";
import { api, Empty, ErrorNote, PageTitle, Skeleton, useApi } from "@/components/ui";
const ACTIONS: Record<string, string> = { reattempt: "Reschedule", address: "Change address", prepaid: "Switch to prepaid", rto: "Confirm RTO" };
function Row({ b, editable }: { b: any; editable: boolean }) {
  const [v, setV] = useState(b);
  const [state, setState] = useState<string | null>(null);
  const [saved, setSaved] = useState(JSON.stringify([b.tone, b.allowed_actions, b.languages]));
  const dirty = saved !== JSON.stringify([v.tone, v.allowed_actions, v.languages]);
  const toggle = (k: "allowed_actions" | "languages", x: string) => setV({ ...v, [k]: v[k].includes(x) ? v[k].filter((y: string) => y !== x) : [...v[k], x] });
  async function save() {
    try { await api("/api/brands", { method: "PUT", body: { brand: v.brand, tone: v.tone, allowed_actions: v.allowed_actions, languages: v.languages } }); setSaved(JSON.stringify([v.tone, v.allowed_actions, v.languages])); setState("Saved"); } catch (e) { setState((e as Error).message); }
  }
  const boxes = (k: "allowed_actions" | "languages", all: Record<string, string>) => <div className="flex flex-wrap gap-x-4 gap-y-1">{Object.entries(all).map(([x, t]) => <label key={x} className="inline-flex items-center gap-1.5"><input type="checkbox" disabled={!editable} checked={v[k].includes(x)} onChange={() => toggle(k, x)} />{t}</label>)}</div>;
  return (
    <tr className="border-t border-line align-top"><td className="px-4 py-3 font-medium">{b.brand}</td>
      <td className="px-3 py-3"><select aria-label={`Tone for ${b.brand}`} className="field !w-auto" disabled={!editable} value={v.tone} onChange={(e) => setV({ ...v, tone: e.target.value })}><option value="friendly">Friendly</option><option value="formal">Formal</option></select></td>
      <td className="px-3 py-3">{boxes("allowed_actions", ACTIONS)}</td><td className="px-3 py-3">{boxes("languages", LANGUAGES)}</td>
      <td className="px-4 py-3 text-right">{editable && <button className="btn" disabled={!dirty || !v.languages.length} onClick={save}>Save</button>}<div role="status" className="mt-1 text-xs text-soft">{!dirty && state}{dirty && state !== "Saved" && state}</div></td></tr>
  );
}
export default function Page() {
  const user = useUser();
  const { data, error } = useApi("/api/brands");
  return (
    <>
      <PageTitle title="Brand rules" note="What the agent may do for each brand. If a customer asks for something that is switched off, the desk gets the conversation." />
      {user.role !== "head" && <p className="mb-3 text-sm text-soft">Only the ops head can change these rules.</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="card overflow-x-auto">{!data ? <div className="p-4"><Skeleton rows={8} /></div> : data.brands.length ? <table className="w-full text-left text-sm"><thead className="text-xs text-soft"><tr><th className="px-4 py-2 font-medium">Brand</th><th className="px-3 py-2 font-medium">Tone</th><th className="px-3 py-2 font-medium">Allowed actions</th><th className="px-3 py-2 font-medium">Languages</th><th /></tr></thead><tbody>{data.brands.map((b: any) => <Row key={b.brand} b={b} editable={user.role === "head"} />)}</tbody></table> : <Empty>Brands appear after the first TMS import.</Empty>}</div>
    </>
  );
}
