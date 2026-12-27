import Link from "next/link";
import { dateTime, OUTCOMES, REASONS } from "./format";
const DOT: [RegExp, string][] = [[/tms\.write_failed|contact\.blocked|opted_out/, "bg-bad"], [/tms\.write|case\.resolved|confirmed/, "bg-brand"], [/escalated|ops\.|message\.ops/, "bg-[#d28e05]"], [/./, "bg-[#9db0a9]"]];
export function eventNote(e: any): string {
  const d = e.detail ?? {};
  if (e.type === "ndr.received") return [REASONS[d.reason] ?? d.reason, d.remark, d.attempt_no && `attempt ${d.attempt_no}`, `via ${d.source}`].filter(Boolean).join(" · ");
  if (e.type === "tms.write") return [Object.entries(d.payload ?? {}).filter(([k]) => k !== "note").map(([, v]) => v).filter(Boolean).join(", "), d.attempts > 1 && `${d.attempts} tries`].filter(Boolean).join(" · ");
  if (e.type === "agent.decided") return `Understood by ${d.understood_by}${d.signals?.length ? `: ${d.signals.join(", ").replaceAll("_", " ")}` : ""}`;
  return d.reason ?? d.error ?? (d.outcome && OUTCOMES[d.outcome]) ?? "";
}
export function EventList({ events, withCase = false }: { events: any[]; withCase?: boolean }) {
  return (
    <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[4px] before:top-2 before:w-px before:bg-line">
      {events.map((e) => (
        <li key={e.id} className="relative pl-5">
          <i className={`absolute left-0 top-1.5 size-[9px] rounded-full ring-2 ring-white ${DOT.find(([re]) => re.test(e.type))![1]}`} />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-medium">{e.title}</span><time className="text-xs text-faint">{dateTime(e.created_at)}</time></div>
          <div className="break-words text-xs text-soft">{withCase && <><Link className="font-medium text-brand hover:underline" href={`/console/cases/${e.case_id}`}>{e.customer_name}, {e.brand}</Link></>}{[eventNote(e), e.actor.includes("@") && `by ${e.actor}`].filter(Boolean).map((note, i) => (withCase || i > 0 ? ` · ${note}` : note)).join("")}</div>
        </li>
      ))}
    </ol>
  );
}
