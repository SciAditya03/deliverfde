"use client";
import { useState } from "react";
import { count } from "./format";

export interface Series { key: string; label: string; color: string }
export const RESCUE_SERIES: Series[] = [{ key: "contacted", label: "Contacted", color: "var(--color-series-1)" }, { key: "rescued", label: "Rescued", color: "var(--color-series-2)" }];
export const Legend = ({ series }: { series: Series[] }) => (
  <div className="flex gap-4 text-xs text-soft">{series.map((s) => <span key={s.key} className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</span>)}</div>
);

/** Horizontal bars, one group per row, value at the tip. The numbers are always visible, so no separate table is needed. */
export function Bars({ rows, series, name = (l) => l }: { rows: any[]; series: Series[]; name?: (label: string) => string }) {
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => r[s.key] ?? 0)));
  return (
    <div className="space-y-3">
      {series.length > 1 && <Legend series={series} />}
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.label} className="group grid grid-cols-[9.5rem_1fr] items-center gap-3" title={series.map((s) => `${s.label}: ${count(r[s.key])}`).join(", ")}>
            <span className="truncate text-sm text-soft group-hover:text-ink">{name(r.label ?? "Unknown")}</span>
            <div className="space-y-0.5 border-l border-line">
              {series.map((s) => (
                <div key={s.key} className="flex items-center gap-2"><div className={`${series.length > 1 ? "h-2.5" : "h-4"} rounded-r group-hover:opacity-80`} style={{ width: `${((r[s.key] ?? 0) / max) * 82}%`, minWidth: r[s.key] ? 3 : 0, background: s.color }} /><span className="text-xs tabular-nums">{count(r[s.key])}</span></div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Columns per day with a shared tooltip and a table view. */
export function Daily({ rows, series }: { rows: any[]; series: Series[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(1, ...rows.flatMap((r) => series.map((s) => r[s.key])));
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((s) => top / s <= 4) ?? Math.ceil(top / 4);
  const max = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <div>
      <div className="mb-3 flex items-center justify-between"><Legend series={series} /><span className="h-4 text-xs text-soft" aria-live="polite">{hover !== null && `${label(rows[hover].day)}: ${series.map((s) => `${count(rows[hover][s.key])} ${s.label.toLowerCase()}`).join(", ")}`}</span></div>
      <div className="relative ml-9 h-44" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => <div key={t} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(t / max) * 100}%` }}><span className="absolute -left-9 w-7 -translate-y-1/2 text-right text-[11px] tabular-nums text-faint">{count(t)}</span></div>)}
        <div className="absolute inset-0 flex">
          {rows.map((r, i) => (
            <div key={r.day} onMouseEnter={() => setHover(i)} className={`flex flex-1 items-end justify-center gap-0.5 ${hover === i ? "bg-ink/5" : ""}`}>
              {series.map((s) => <div key={s.key} className="w-full max-w-3 rounded-t" style={{ height: `${(r[s.key] / max) * 100}%`, background: s.color }} />)}
            </div>
          ))}
        </div>
      </div>
      <div className="ml-9 mt-1 flex text-[11px] text-faint">{rows.map((r, i) => <span key={r.day} className="flex-1 whitespace-nowrap text-center">{i % 3 === 1 ? label(r.day) : ""}</span>)}</div>
      <details className="mt-3 text-xs text-soft"><summary className="cursor-pointer">Show as table</summary>
        <table className="mt-2 w-full text-left"><thead><tr><th className="font-medium">Day</th>{series.map((s) => <th key={s.key} className="font-medium">{s.label}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.day} className="border-t border-line"><td>{label(r.day)}</td>{series.map((s) => <td key={s.key} className="tabular-nums">{r[s.key]}</td>)}</tr>)}</tbody></table></details>
    </div>
  );
}
