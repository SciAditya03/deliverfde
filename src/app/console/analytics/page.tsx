"use client";
import { useState } from "react";
import { Bars, Daily, RESCUE_SERIES } from "@/components/charts";
import { count, duration, inr, LANGUAGES, OUTCOMES, pct, REASONS } from "@/components/format";
import { Empty, ErrorNote, PageTitle, Panel, Skeleton, SourcePicker, Stat, useApi } from "@/components/ui";
const ONE = (label: string) => [{ key: "total", label, color: "var(--color-series-1)" }];
const ENGINES: Record<string, string> = { rules: "Rules", llm: "LLM", template: "Fixed opening or reminder" };
const WRITES: Record<string, string> = { succeeded: "Accepted", pending: "Queued, retrying", rejected: "Rejected", dead: "Gave up, with desk" };
export default function Page() {
  const [source, setSource] = useState("live");
  const { data, error } = useApi(`/api/analytics?source=${source}`, 15_000);
  const s = data?.summary;
  return (
    <>
      <PageTitle title="Analytics" note="Calculated from the database on every load."><SourcePicker value={source} onChange={setSource} /></PageTitle>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!s ? <Skeleton rows={10} /> : (
        <div className="space-y-4">
          <div className="card grid grid-cols-2 divide-x divide-line sm:grid-cols-5">
            <Stat label="Rescued" value={pct(s.rescued_pct)} note={`${count(s.rescued)} of ${count(s.contacted)} contacted`} /><Stat label="Reply rate" value={pct(s.reply_pct)} note="desk today reaches about 35%" /><Stat label="Median to resolve" value={duration(s.median_seconds_to_resolve)} note="target: under 2 hours" /><Stat label="Estimated savings" value={inr(s.savings_inr)} note={`${inr(s.assumptions.rto_cost_inr)} per RTO, midpoint of the brief`} /><Stat label="Cost per rescue" value={inr(s.cost_per_rescue_inr, 2)} note={`${inr(s.assumptions.proactive_message_inr, 2)} per message assumed`} />
          </div>
          <Panel title="Contacted and rescued per day" note="Last 14 days, IST"><Daily rows={data.daily} series={RESCUE_SERIES} /></Panel>
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="How conversations end">{data.outcomes.length ? <Bars rows={data.outcomes} series={ONE("Conversations")} name={(l) => OUTCOMES[l] ?? l} /> : <Empty>No conversations yet.</Empty>}</Panel>
            <Panel title="Failure reasons">{<Bars rows={data.reasons} series={ONE("Shipments")} name={(l) => REASONS[l] ?? l} />}</Panel>
            <Panel title="Recovery by language">{data.languages.length ? <Bars rows={data.languages} series={RESCUE_SERIES} name={(l) => LANGUAGES[l] ?? l} /> : <Empty>No conversations yet.</Empty>}</Panel>
            <Panel title="Recovery by brand" note="The TMS feed has no courier-partner field, so brand is the finest split available."><Bars rows={data.brands} series={RESCUE_SERIES} /></Panel>
            <Panel title="Shipments by city"><Bars rows={data.cities} series={ONE("Shipments")} /></Panel>
            <Panel title="Agent and TMS health"><div className="space-y-5"><div><h3 className="label mb-2">Agent messages, by what understood the customer</h3>{data.engines.length ? <Bars rows={data.engines} series={ONE("Messages")} name={(l) => ENGINES[l] ?? l} /> : <Empty>No messages yet.</Empty>}</div><div><h3 className="label mb-2">TMS writes</h3>{data.tms.length ? <Bars rows={data.tms} series={ONE("Writes")} name={(l) => WRITES[l] ?? l} /> : <Empty>No writes yet.</Empty>}</div></div></Panel>
          </div>
        </div>
      )}
    </>
  );
}
