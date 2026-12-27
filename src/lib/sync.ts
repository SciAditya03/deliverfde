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
 * After that, each run re-reads the feed from page 1 until it meets a page with nothing new.
 * The imported backlog is NOT contacted automatically: 2,000 customers should not get a message
 * because someone deployed. Events that arrive later are.
 */
export async function syncNdr(tenant: Tenant, maxPages = 4): Promise<{ pages: number; added: number; backlogDone: boolean }> {
  await query("INSERT INTO sync_state (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING", [tenant.id]);
  const state = await one<any>(
    "UPDATE sync_state SET lock_until = now() + interval '100 seconds', last_run_at = now() WHERE tenant_id = $1 AND (lock_until IS NULL OR lock_until < now()) RETURNING *",
    [tenant.id],
  );
  if (!state) return { pages: 0, added: 0, backlogDone: false };
  let page: number | null = state.backlog_done ? 1 : state.next_page;
  let backlogDone: boolean = state.backlog_done;
  let pages = 0;
  let added = 0;
  let error: string | null = null;
  try {
    while (page && pages < maxPages) {
      const { data } = await tmsRequest(tenant.apiKey, "GET", `/v1/ndr?status=open&page=${page}&per_page=${PER_PAGE}`, { background: true, budgetMs: 40_000 });
      const fresh = await ingest(tenant, listOf(data), "poll");
      pages++;
      added += fresh.length;
      if (backlogDone && config.autoContact) for (const c of fresh) await startConversation(c.id, "auto");
      page = data?.next_page ?? data?.meta?.next_page ?? null;
      if (!backlogDone) {
        if (!page) backlogDone = true;
        await query("UPDATE sync_state SET next_page = $2, backlog_done = $3 WHERE tenant_id = $1", [tenant.id, page ?? 1, backlogDone]);
      } else if (!fresh.length) break;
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
