"use client";
import Link from "next/link";
import { useState } from "react";
import { EventList } from "@/components/activity";
import { Bars, RESCUE_SERIES } from "@/components/charts";
import { count, duration, inr, pct, REASONS } from "@/components/format";
import { Empty, ErrorNote, PageTitle, Panel, Skeleton, SourcePicker, Stat, useApi } from "@/components/ui";
export default function Overview() {
  const [source, setSource] = useState("live");
  const { data, error } = useApi(`/api/analytics?source=${source}`, 10_000);
  const { data: act } = useApi(`/api/activity?source=${source}`, 5_000);
  const s = data?.summary;
  return (
    <>
      <PageTitle title="Overview" note="Failed deliveries, and how many the agent has rescued."><SourcePicker value={source} onChange={setSource} /><Link href="/demo" className="btn btn-primary">Create a test shipment</Link></PageTitle>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!s ? <Skeleton rows={6} /> : (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-[1fr_2.4fr]">
            <div className="rounded-lg bg-brand-dark p-5 text-white">
              <div className="text-sm text-white/75">Rescued of contacted</div>
              <div className="mt-1 text-5xl font-semibold tracking-tight">{pct(s.rescued_pct)}</div>
              <p className="mt-2 text-sm text-white/75">{count(s.rescued)} of {count(s.contacted)} customers confirmed a fix that the TMS accepted. The courier still has to deliver it.</p>
            </div>
            <div className="card grid grid-cols-2 divide-x divide-y divide-line sm:grid-cols-4 [&>*:nth-child(-n+4)]:sm:border-t-0">
              <Stat label="NDR shipments" value={count(s.total_ndr)} note={`${count(s.open_ndr)} open in the TMS`} />
              <Stat label="Contacted" value={count(s.contacted)} note={`${pct(s.reply_pct)} replied`} />
              <Stat label="Resolved" value={count(s.resolved)} note={`${count(s.rto)} of them RTO`} />
              <Stat label="Median time to resolve" value={duration(s.median_seconds_to_resolve)} note={`average ${duration(s.avg_seconds_to_resolve)}`} />
              <Stat label="Waiting for the desk" value={<Link className="text-warn hover:underline" href={`/console/cases?status=needs_attention&source=${source}`}>{count(s.with_desk)}</Link>} note={`${count(s.in_progress)} with the agent`} />
              <Stat label="Not recovered" value={count(s.not_recovered)} note={`${count(s.opted_out)} opted out`} />
              <Stat label="Estimated savings" value={inr(s.savings_inr)} note={`at ${inr(s.assumptions.rto_cost_inr)} per avoided RTO`} />
              <Stat label="Cost per rescue" value={inr(s.cost_per_rescue_inr, 2)} note="LLM and message cost" />
            </div>
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="By failure reason" note={`All ${count(s.total_ndr)} shipments`}><Bars rows={data.reasons} series={[{ key: "total", label: "Shipments", color: "var(--color-series-1)" }]} name={(l) => REASONS[l] ?? l} /><hr className="my-4 border-line" />{s.contacted ? <Bars rows={data.reasons} series={RESCUE_SERIES} name={(l) => REASONS[l] ?? l} /> : <Empty>No customer contacted yet. Create a test shipment, or start contact from NDR cases.</Empty>}</Panel>
            <Panel title="Live activity" action={<Link className="text-sm font-medium text-brand hover:underline" href="/console/activity">See all</Link>}>{!act ? <Skeleton /> : act.events.length ? <EventList events={act.events.slice(0, 9)} withCase /> : <Empty>Nothing has happened yet.</Empty>}</Panel>
          </div>
        </div>
      )}
    </>
  );
}
