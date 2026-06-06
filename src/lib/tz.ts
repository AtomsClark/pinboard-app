/**
 * Pacific Time helpers. The bulletin is SF-scoped, so every user-entered
 * date+time is interpreted in America/Los_Angeles (handles PST/PDT switches
 * automatically via Intl).
 */

const PT = 'America/Los_Angeles';

/**
 * "YYYY-MM-DD" + "HH:MM" entered as Pacific Time → unix ms.
 * `time` null means start-of-day PT.
 */
export function ptToUtcMs(date: string, time: string | null): number | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!dm) return null;
  const [, y, mo, d] = dm;
  let h = 0, mi = 0;
  if (time) {
    const tm = /^(\d{2}):(\d{2})$/.exec(time);
    if (!tm) return null;
    h = +tm[1];
    mi = +tm[2];
  }
  // Build the naïve instant as if it were UTC, then find the wall-clock time
  // PT shows for that instant and use the difference as the offset.
  const naive = Date.UTC(+y, +mo - 1, +d, h, mi, 0);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: PT, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(new Date(naive)).map((p) => [p.type, p.value]),
  );
  const ptHour = parts.hour === '24' ? 0 : +parts.hour;
  const ptAsUtc = Date.UTC(
    +parts.year, +parts.month - 1, +parts.day,
    ptHour, +parts.minute, +parts.second,
  );
  const offset = naive - ptAsUtc;     // ms PT is behind UTC at this instant
  return naive + offset;
}

/** Unix ms → "YYYY-MM-DD" in PT. */
export function utcMsToPtDate(ms: number): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: PT,
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
  // en-CA gives YYYY-MM-DD directly.
  return fmt.format(new Date(ms));
}

/** Unix ms → "HH:MM" in PT. */
export function utcMsToPtTime(ms: number): string {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: PT, hour12: false,
    hour: '2-digit', minute: '2-digit',
  });
  return fmt.format(new Date(ms));
}

/** Month key (YYYY-MM) for a unix ms timestamp, in PT. */
export function ptMonthKey(ms: number): string {
  return utcMsToPtDate(ms).slice(0, 7);
}
