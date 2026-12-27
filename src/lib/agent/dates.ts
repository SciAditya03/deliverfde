import type { Slot } from "./types";
import { SLOTS } from "./types";

/** TMS rule: re-attempts from today to 3 days ahead (IST), never on Sunday. */
export const MAX_DAYS_AHEAD = 3;
const IST_MS = 5.5 * 3600_000;
const DAY_MS = 86_400_000;
/** Hour (IST) after which a slot can no longer be promised for today. */
const SLOT_CLOSES: Record<Slot, number> = { morning: 9, afternoon: 13, evening: 17 };

const ist = (now: Date) => new Date(now.getTime() + IST_MS); // read with getUTC*()
export const istHour = (now: Date) => ist(now).getUTCHours();
export const todayIst = (now: Date) => ist(now).toISOString().slice(0, 10);
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

export type DateProblem = "past" | "too_far" | "sunday" | "slot_over";

export function dateProblem(date: string, slot: Slot | undefined, now: Date): DateProblem | null {
  const offset = daysBetween(todayIst(now), date);
  if (offset < 0) return "past";
  if (offset > MAX_DAYS_AHEAD) return "too_far";
  if (weekday(date) === 0) return "sunday";
  if (offset === 0 && slot && istHour(now) >= SLOT_CLOSES[slot]) return "slot_over";
  if (offset === 0 && !slot && istHour(now) >= SLOT_CLOSES.evening) return "slot_over";
  return null;
}

/** Every bookable (date, slot) pair, soonest first. This is what get_available_delivery_slots returns. */
export function availableSlots(now: Date): { date: string; slot: Slot }[] {
  const out: { date: string; slot: Slot }[] = [];
  for (let i = 0; i <= MAX_DAYS_AHEAD; i++) {
    const date = addDays(todayIst(now), i);
    for (const slot of SLOTS) if (!dateProblem(date, slot, now)) out.push({ date, slot });
  }
  return out;
}

/** The valid slot closest to an impossible request: same slot if we can, next working day if we can. */
export function nearestSlot(date: string, slot: Slot | undefined, now: Date): { date: string; slot: Slot } {
  const all = availableSlots(now);
  const same = all.filter((s) => !slot || s.slot === slot);
  const pool = same.length ? same : all;
  return pool.find((s) => s.date >= date) ?? pool[pool.length - 1];
}
