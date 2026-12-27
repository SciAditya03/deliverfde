import { giveToDesk, resumeQueued, sendReminder, startConversation } from "./agent/orchestrator";
import { istHour } from "./agent/dates";
import { config } from "./config";
import { ingest, listOf } from "./cases";
import { one, query } from "./db";
import { log } from "./privacy";
import { tmsRequest } from "./tms/client";
import { liveTenant, type Tenant } from "./tms/tenants";
import { sweepWrites } from "./tms/writes";

const PER_PAGE = 50;

/**
 * Pulls NDR pages from the TMS. Serverless functions are short and the TMS allows 30 requests a minute,
 * so the first import is resumable: each run reads a few pages and stores where it stopped.
 *
 * After the import, each run looks where new events can be: page 1, then backwards from the last page (the
 * sandbox appends) until a page has nothing new. It also re-reads one page of the whole feed in turn, because
 * closing a case removes it from status=open and shifts later events onto pages we have already read.
 *
 * Only events from after we went live are contacted automatically: 2,000 customers should not get a message
 * because someone deployed. The desk can start contact for the backlog from the console.
 */
export async function syncNdr(tenant: Tenant, maxPages = 4): Promise<{ pages: number; added: number; backlogDone: boolean }> {
  await query("INSERT INTO sync_state (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING", [tenant.id]);
  const state = await one<any>(
    "UPDATE sync_state SET lock_until = now() + interval '100 seconds', last_run_at = now() WHERE tenant_id = $1 AND (lock_until IS NULL OR lock_until < now()) RETURNING *",
    [tenant.id],
  );
  if (!state) return { pages: 0, added: 0, backlogDone: false };
  const wentLive = new Date(state.started_at).getTime() - 2 * 60_000; // tolerate clock differences
  let backlogDone: boolean = state.backlog_done;
  let pages = 0;
  let added = 0;
  let error: string | null = null;

  async function read(page: number) {
    const { data } = await tmsRequest(tenant.apiKey, "GET", `/v1/ndr?status=open&page=${page}&per_page=${PER_PAGE}`, { background: true, budgetMs: 40_000 });
    const fresh = await ingest(tenant, listOf(data), "poll");
    pages++;
    added += fresh.length;
    if (config.autoContact) for (const c of fresh) if (c.attempted_at && new Date(c.attempted_at).getTime() >= wentLive) await startConversation(c.id, "auto");
    return { fresh: fresh.length, next: (data?.next_page ?? null) as number | null, last: Math.max(1, Math.ceil((data?.total ?? 0) / PER_PAGE)) };
  }
  const remember = (nextPage: number) => query("UPDATE sync_state SET next_page = $2, backlog_done = $3 WHERE tenant_id = $1", [tenant.id, nextPage, backlogDone]);

  try {
    if (!backlogDone) {
      let page: number | null = state.next_page;
      while (page && pages < maxPages) {
        page = (await read(page)).next;
        backlogDone = !page;
        await remember(page ?? 1);
      }
    } else {
      const first = await read(1);
      for (let p = first.last; p > 1 && pages < maxPages; p--) if (!(await read(p)).fresh) break;
      if (pages < maxPages && first.last > 2) {
        const audit = state.next_page > 1 && state.next_page < first.last ? state.next_page : 2;
        await read(audit);
        await remember(audit + 1);
      }
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    log("warn", "ndr sync stopped", { error });
  }
  await query("UPDATE sync_state SET lock_until = NULL, last_error = $2 WHERE tenant_id = $1", [tenant.id, error]);
  return { pages, added, backlogDone };
}

/** No automatic reminders between 21:00 and 09:00 IST. Replies to a customer who writes are always sent. */
const quietNow = (now: Date) => istHour(now) >= 21 || istHour(now) < 9;

/**
 * One round of background work: finish queued writes, chase silent customers, poll the feed.
 * Triggered by a scheduler and, at most once every 20 seconds, by an open console.
 */
export async function tick(maxPages = 4, now = new Date()) {
  const swept = await sweepWrites();
  // Resume conversations whose confirmed plan was waiting for the TMS.
  for (const caseId of new Set(swept.filter((s) => s.result.status === "succeeded" && s.action !== "opt-out").map((s) => s.case_id))) {
    const conv = await one<{ id: string }>("SELECT id FROM conversations WHERE case_id = $1", [caseId]);
    if (conv) await resumeQueued(conv.id, now);
  }

  let reminded = 0;
  let handed = 0;
  if (!quietNow(now)) {
    const silent = await query<{ id: string; reminder_count: number }>(
      `SELECT c.id, c.reminder_count FROM conversations c
        WHERE c.mode = 'bot' AND c.state IN ('CONTACT_PENDING','CUSTOMER_REPLIED','AWAITING_CONFIRMATION')
          AND c.last_message_at < now() - make_interval(mins => $1::int) ORDER BY c.last_message_at LIMIT 25`,
      [config.reminderAfterMinutes],
    );
    for (const s of silent) {
      if (s.reminder_count === 0) reminded += Number(await sendReminder(s.id));
      else handed += Number(await giveToDesk(s.id, now));
    }
  }
  const sync = await syncNdr(await liveTenant(), maxPages);
  return { writes: swept.length, reminded, handed, sync };
}
