"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { OUTCOMES, STATES } from "./format";

export async function api<T = any>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(url, { method: init?.method ?? (init?.body ? "POST" : "GET"), headers: init?.body ? { "content-type": "application/json" } : undefined, body: init?.body ? JSON.stringify(init.body) : undefined, cache: "no-store" });
  const data = await r.json().catch(() => null);
  if (r.status === 401 && location.pathname.startsWith("/console")) location.href = "/login";
  if (!r.ok) throw new Error([data?.error ?? `Request failed (${r.status})`, ...(data?.issues ?? [])].join(". "));
  return data;
}

/** Loads a URL and keeps it fresh while the tab is visible. */
export function useApi<T = any>(url: string | null, everyMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(url);
  current.current = url;
  const reload = useCallback(async () => {
    if (!url) return;
    try {
      const next = await api<T>(url);
      if (current.current === url) { setData(next); setError(null); } // ignore answers to an older filter
    } catch (e) {
      if (current.current === url) setError((e as Error).message);
    }
  }, [url]);
  useEffect(() => {
    void reload();
    if (!everyMs) return;
    const t = setInterval(() => { if (!document.hidden) void reload(); }, everyMs);
    return () => clearInterval(t);
  }, [reload, everyMs]);
  return { data, error, reload };
}

type Tone = "neutral" | "good" | "warn" | "bad" | "info";
const TONES: Record<Tone, string> = { neutral: "bg-paper text-soft", good: "bg-brand-tint text-brand", warn: "bg-warn-tint text-warn", bad: "bg-bad-tint text-bad", info: "bg-info-tint text-info" };
export const Badge = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => (
  <span className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>
);
export function StatusBadge({ state, outcome, mode }: { state?: string | null; outcome?: string | null; mode?: string | null }) {
  if (!state) return <Badge>Not contacted</Badge>;
  if (mode === "human") return <Badge tone="warn">With the desk</Badge>;
  if (state === "RESOLVED" && outcome) return <Badge tone={outcome === "rto" ? "neutral" : "good"}>{OUTCOMES[outcome] ?? outcome}</Badge>;
  if (state === "ESCALATED") return <Badge tone="warn">{outcome === "no_reply" ? "No reply, call" : "Needs the desk"}</Badge>;
  if (state === "FAILED") return <Badge tone="bad">{OUTCOMES[outcome ?? ""] ?? "Not recovered"}</Badge>;
  return <Badge tone="info">{STATES[state] ?? state}</Badge>;
}
export const Stat = ({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) => (
  <div className="min-w-0 px-4 py-3">
    <div className="label">{label}</div>
    <div className="mt-0.5 text-2xl font-semibold tracking-tight">{value}</div>
    {note && <div className="text-xs text-faint">{note}</div>}
  </div>
);
export const Panel = ({ title, note, action, children, className = "" }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`card ${className}`}>
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
      <div><h2 className="text-sm font-semibold">{title}</h2>{note && <p className="text-xs text-faint">{note}</p>}</div>{action}
    </header>
    <div className="p-4">{children}</div>
  </section>
);
export const ErrorNote = ({ children }: { children: ReactNode }) => <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{children}</p>;
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-8 text-center text-sm text-faint">{children}</p>;
export const Skeleton = ({ rows = 5 }: { rows?: number }) => (
  <div className="space-y-2" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="h-8 animate-pulse rounded bg-paper" />)}</div>
);
export function SourcePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select aria-label="Data source" className="field !w-auto" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="live">Pilot shipments</option><option value="eval">Automated test runs</option><option value="all">Both</option>
    </select>
  );
}
export const PageTitle = ({ title, note, children }: { title: string; note?: string; children?: ReactNode }) => (
  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
    <div><h1 className="text-xl font-semibold tracking-tight">{title}</h1>{note && <p className="text-sm text-soft">{note}</p>}</div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);
export const Logo = ({ light = false }: { light?: boolean }) => (
  <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${light ? "text-white" : "text-ink"}`}>
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden><rect width="22" height="22" rx="5" fill={light ? "#fff" : "#0b5d4b"} /><path d="M5 14.5V7.5h4.2a3.5 3.5 0 0 1 0 7H5Zm9.2-7L17 11l-2.8 3.5" fill="none" stroke={light ? "#0b5d4b" : "#fff"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
    Dellivery AI
  </span>
);
