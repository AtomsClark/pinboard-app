/**
 * Month helpers — keep date arithmetic in one place.
 * `monthKey` is always 'YYYY-MM'.
 */

export function thisMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function parseMonthKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10) - 1;
  if (month < 0 || month > 11) return null;
  return new Date(year, month, 1);
}

export function shiftMonths(key: string, delta: number): string {
  const d = parseMonthKey(key) ?? new Date();
  d.setMonth(d.getMonth() + delta);
  return thisMonthKey(d);
}

export function fullLabel(key: string): string {
  const d = parseMonthKey(key);
  if (!d) return key;
  return d.toLocaleString('en-US', { month: 'long', year: 'numeric' }).toLowerCase();
}

/** "apr 26" — short form for the prev/next nav chips. */
export function shortLabel(key: string): string {
  const d = parseMonthKey(key);
  if (!d) return key;
  return d.toLocaleString('en-US', { month: 'short', year: '2-digit' }).toLowerCase();
}

/** Build the canonical URL for a month view. */
export function monthHref(key: string): string {
  return key === thisMonthKey() ? '/' : `/m/${key}`;
}

// Crawlers (compliant and not) walked /m/<YYYY-MM> and /backroom/<YYYY-MM> via
// the prev/next chips to year 3115 and burned through 146K Worker requests in a
// day. The fractal has no real edges, so we synthesize them: a hardcoded floor
// well before the bulletin existed, and a ceiling one year past the current
// month. Anything outside that range 404s and emits no outbound prev/next.
export const EARLIEST_MONTH = '2024-01';
export const FUTURE_MONTH_HORIZON = 12;

export function latestMonthKey(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() + FUTURE_MONTH_HORIZON, 1);
  return thisMonthKey(d);
}

export function isMonthInBounds(key: string, now = new Date()): boolean {
  if (!parseMonthKey(key)) return false;
  return key >= EARLIEST_MONTH && key <= latestMonthKey(now);
}
