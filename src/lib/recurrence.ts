/**
 * Recurrence date math. The feed keeps recurring posts on "what's happening"
 * indefinitely (see lib/feed.ts upcoming branch), but their stored anchor
 * (effective_at = the first occurrence) is in the past, so sorting by it pins
 * them to the very top of the oldest-first upcoming feed. `nextOccurrenceMs`
 * rolls the anchor forward to the next occurrence on/after a reference instant
 * so they sort among the other events on their real next date.
 *
 * Recurrence strings are the canonical set produced by `normalizeRecurrence`
 * in api/posts.ts: PERMANENT, FREQ=DAILY|WEEKLY|MONTHLY|YEARLY, optionally
 * with ;INTERVAL=n. Anything else (or null) is treated as non-recurring.
 */
import { utcMsToPtDate, utcMsToPtTime, ptToUtcMs } from './tz.ts';

const MS_PER_DAY = 86_400_000;

interface Ymd { y: number; m: number; d: number }

function ymdOf(ms: number): Ymd {
  const [y, m, d] = utcMsToPtDate(ms).split('-').map(Number);
  return { y, m, d };
}

/** Whole-day count since the epoch for a PT calendar date — DST-independent. */
function dayNum({ y, m, d }: Ymd): number {
  return Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

/** Inverse of `dayNum`: the civil date that day number names (read in UTC). */
function ymdFromDayNum(n: number): Ymd {
  const dt = new Date(n * MS_PER_DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function atPt({ y, m, d }: Ymd, time: string): number {
  const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return ptToUtcMs(date, time) ?? ptToUtcMs(date, '00:00')!;
}

/**
 * First occurrence on/after `fromMs` for an event anchored at `anchorMs`.
 * Returns `anchorMs` unchanged when there's no recurrence or the anchor is
 * already in the future. PERMANENT cards sort at `fromMs` (always current).
 */
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Date of the nth (1-5) `weekday` (0=Sun) in a given PT month. */
function nthWeekdayOfMonth(y: number, m: number, weekday: number, nth: number): Ymd {
  const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const day = 1 + ((weekday - firstDow + 7) % 7) + (nth - 1) * 7;
  return { y, m, d: Math.min(day, lastDayOfMonth(y, m)) };
}

export function nextOccurrenceMs(anchorMs: number, rule: string | null, fromMs: number): number {
  if (!rule) return anchorMs;
  if (rule === 'PERMANENT') return fromMs;

  const time = utcMsToPtTime(anchorMs);
  const fromDay = dayNum(ymdOf(fromMs));

  // Monthly nth-weekday (e.g. FREQ=MONTHLY;BYDAY=2TH = 2nd Thursday). The
  // occurrence is computed from the calendar, so the anchor's day-of-month is
  // irrelevant — only its time-of-day carries over.
  const byday = /^FREQ=MONTHLY;BYDAY=([1-5])(SU|MO|TU|WE|TH|FR|SA)$/.exec(rule);
  if (byday) {
    const nth = Number(byday[1]);
    const weekday = WEEKDAYS.indexOf(byday[2]);
    const start = ymdOf(fromMs);
    let y = start.y;
    let m = start.m;
    for (let guard = 0; guard < 120; guard++) {
      const occ = nthWeekdayOfMonth(y, m, weekday, nth);
      if (dayNum(occ) >= fromDay) return atPt(occ, time);
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
    return anchorMs;
  }

  const fm = /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(?:;INTERVAL=(\d+))?$/.exec(rule);
  if (!fm) return anchorMs;
  const freq = fm[1];
  const interval = Math.max(1, fm[2] ? parseInt(fm[2], 10) : 1);

  const anchor = ymdOf(anchorMs);
  if (dayNum(anchor) >= fromDay) return anchorMs;

  if (freq === 'DAILY' || freq === 'WEEKLY') {
    const period = (freq === 'WEEKLY' ? 7 : 1) * interval;
    const steps = Math.ceil((fromDay - dayNum(anchor)) / period);
    const occ = ymdFromDayNum(dayNum(anchor) + steps * period);
    return atPt(occ, time);
  }

  // MONTHLY / YEARLY: step the calendar preserving the anchor day-of-month
  // (clamped to the target month's length), which ms arithmetic can't do.
  const stepMonths = freq === 'YEARLY' ? 12 : 1;
  const day = anchor.d;
  let y = anchor.y;
  let m = anchor.m;
  for (let guard = 0; guard < 1200; guard++) {
    m += stepMonths * interval;
    while (m > 12) { m -= 12; y += 1; }
    const occ = { y, m, d: Math.min(day, lastDayOfMonth(y, m)) };
    if (dayNum(occ) >= fromDay) return atPt(occ, time);
  }
  return anchorMs;
}
