"use client";
import { useState } from "react";
import { EventList } from "@/components/activity";
import { Empty, ErrorNote, PageTitle, Skeleton, SourcePicker, useApi } from "@/components/ui";
const GROUPS: Record<string, RegExp> = { all: /./, "New NDRs": /ndr\./, Conversations: /message|customer|conversation|contact/, "TMS writes": /tms\./, "Desk actions": /ops|\.ops/ };
export default function Page() {
  const [source, setSource] = useState("live");
  const [group, setGroup] = useState("all");
  const { data, error } = useApi(`/api/activity?source=${source}`, 4_000);
  const events = data?.events.filter((e: any) => GROUPS[group].test(e.type)) ?? [];
  return (
    <>
      <PageTitle title="Activity" note="The latest 100 events, newest first. The log is append-only.">
        <select aria-label="Event type" className="field !w-auto" value={group} onChange={(e) => setGroup(e.target.value)}>{Object.keys(GROUPS).map((g) => <option key={g} value={g}>{g === "all" ? "All events" : g}</option>)}</select>
        <SourcePicker value={source} onChange={setSource} />
      </PageTitle>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="card p-5">{!data ? <Skeleton rows={10} /> : events.length ? <EventList events={events} withCase /> : <Empty>No events of this type yet.</Empty>}</div>
    </>
  );
}
