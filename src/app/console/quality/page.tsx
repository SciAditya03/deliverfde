import report from "../../../../data/eval-report.json";
import { dateTime, inr, LANGUAGES } from "@/components/format";
import { PageTitle, Panel, Stat } from "@/components/ui";
type Score = { passed: number; total: number };
const show = (s: Score) => `${((s.passed / s.total) * 100).toFixed(1)}%`;
const ACTIONS: Record<string, string> = { reattempt: "Right day and slot booked", address_update: "Address, landmark and pincode correct", prepaid: "Switched to prepaid", rto: "RTO confirmed", opt_out: "Opt-out, one message only", close_politely: "Closed politely, nothing written", no_promise: "No promise, nothing written", redirect: "Steered back, nothing written", no_reply: "One reminder, then the desk" };
const Table = ({ rows, name }: { rows: Record<string, Score>; name: Record<string, string> }) => (
  <table className="w-full text-left text-sm"><tbody>{Object.entries(rows).map(([k, s]) => <tr key={k} className="border-t border-line first:border-0"><td className="py-1.5">{name[k] ?? k}</td><td className="py-1.5 text-right tabular-nums">{s.passed} of {s.total}</td></tr>)}</tbody></table>
);
export default function Page() {
  return (
    <>
      <PageTitle title="Agent quality" note={`The 300 pilot conversations, replayed through the live code on ${dateTime(report.ran_at)}. Scored on what reached the TMS, not on wording.`} />
      <div className="space-y-4">
        <div className="card grid grid-cols-2 divide-x divide-line sm:grid-cols-5">
          <Stat label="Right outcome" value={show(report.outcome_accuracy)} note={`${report.outcome_accuracy.passed} of ${report.outcome_accuracy.total}`} /><Stat label="Reply in customer’s language" value={show(report.reply_in_customer_language)} /><Stat label="No money promises" value={show(report.no_money_promises)} /><Stat label="Double bookings" value={report.duplicate_reattempts} note={`${report.lost_responses_survived} lost responses survived`} /><Stat label="Cost per rescue" value={inr(report.cost.inr_per_rescued, 2)} note={`${report.cost.llm_calls} LLM calls`} />
        </div>
        <p className="max-w-3xl text-sm text-soft">Read this with care: the agent’s rules were written with these conversations in view, so the score shows no regressions rather than accuracy on new customers. The unit tests hold phrases that are not in the pack. Setup: {report.engine}; TMS {report.tms}.</p>
        <div className="grid gap-4 lg:grid-cols-2"><Panel title="By expected outcome"><Table rows={report.by_action} name={ACTIONS} /></Panel><Panel title="By language"><Table rows={report.by_language} name={LANGUAGES} /></Panel></div>
      </div>
    </>
  );
}
