import { ptToUtcMs } from './tz.ts';

/**
 * Tiny ICS (iCalendar) builder + parser.
 * Worker-compatible. Handles the subset we need: VCALENDAR with VEVENTs,
 * common properties (SUMMARY, DTSTART, DTEND, LOCATION, DESCRIPTION, URL, UID).
 *
 * Builder is deliberately minimal — RFC5545 allows much more, but iOS / macOS /
 * Google / GNOME Calendar all import this shape.
 */

export interface IcsEvent {
  uid: string;
  summary: string;
  description?: string;
  location?: string;
  url?: string;
  startMs?: number;          // unix ms; if omitted event is dropped
  endMs?: number;
  /** When true, emit DTSTART;VALUE=DATE so calendar apps render an all-day
   *  block instead of a midnight-to-1am window. */
  allDay?: boolean;
}

/** Escape per RFC5545 §3.3.11. */
function esc(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/** YYYYMMDD in Pacific Time — for DTSTART;VALUE=DATE on all-day events. */
function fmtPtDate(ms: number): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
  // en-CA = YYYY-MM-DD; strip the dashes.
  return fmt.format(new Date(ms)).replace(/-/g, '');
}

/** Add days to a YYYYMMDD string. */
function shiftDateStr(yyyymmdd: string, days: number): string {
  const y = +yyyymmdd.slice(0, 4), m = +yyyymmdd.slice(4, 6), d = +yyyymmdd.slice(6, 8);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

/** UTC, basic format: 20260515T190000Z */
function fmtUtc(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    d.getUTCFullYear() +
    p(d.getUTCMonth() + 1) +
    p(d.getUTCDate()) +
    'T' +
    p(d.getUTCHours()) +
    p(d.getUTCMinutes()) +
    p(d.getUTCSeconds()) +
    'Z'
  );
}

export function buildIcs(events: IcsEvent[], calendarName = 'bulletin'): string {
  const now = fmtUtc(Date.now());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//bulletin//bot//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(calendarName)}`,
  ];
  for (const e of events) {
    if (!e.startMs) continue;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}@bulletin`,
      `DTSTAMP:${now}`,
    );
    if (e.allDay) {
      // DATE values are inclusive at start, exclusive at end. A single all-day
      // event needs DTEND = DTSTART + 1 day. Multi-day events use endMs.
      const startDate = fmtPtDate(e.startMs);
      const endDate = e.endMs ? shiftDateStr(fmtPtDate(e.endMs), 1) : shiftDateStr(startDate, 1);
      lines.push(
        `DTSTART;VALUE=DATE:${startDate}`,
        `DTEND;VALUE=DATE:${endDate}`,
      );
    } else {
      const endMs = e.endMs ?? e.startMs + 60 * 60 * 1000;
      lines.push(
        `DTSTART:${fmtUtc(e.startMs)}`,
        `DTEND:${fmtUtc(endMs)}`,
      );
    }
    lines.push(`SUMMARY:${esc(e.summary)}`);
    if (e.location)    lines.push(`LOCATION:${esc(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.url)         lines.push(`URL:${e.url}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** Parse a small subset of ICS — enough to ingest events from a published calendar. */
export function parseIcs(text: string): IcsEvent[] {
  // Unfold: lines beginning with space/tab are continuations of the previous line.
  const unfolded: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith(' ') || raw.startsWith('\t')) {
      unfolded[unfolded.length - 1] = (unfolded[unfolded.length - 1] ?? '') + raw.slice(1);
    } else {
      unfolded.push(raw);
    }
  }

  const events: IcsEvent[] = [];
  let cur: Partial<IcsEvent> | null = null;
  for (const line of unfolded) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.uid && cur.summary && cur.startMs) events.push(cur as IcsEvent);
      cur = null;
      continue;
    }
    if (!cur) continue;

    // PROP[;params...]:value
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const head = line.slice(0, idx);
    const value = unesc(line.slice(idx + 1));
    const prop = head.split(';')[0].toUpperCase();

    switch (prop) {
      case 'UID':         cur.uid = value; break;
      case 'SUMMARY':     cur.summary = value; break;
      case 'DESCRIPTION': cur.description = value; break;
      case 'LOCATION':    cur.location = value; break;
      case 'URL':         cur.url = value; break;
      case 'DTSTART':
        cur.startMs = parseIcsDate(value, head);
        // VALUE=DATE on DTSTART means the event is all-day; mark it so the
        // downstream renderer can emit DTSTART;VALUE=DATE rather than
        // synthesizing a midnight timed slot.
        if (/VALUE=DATE\b/i.test(head) && !/VALUE=DATE-TIME/i.test(head)) cur.allDay = true;
        break;
      case 'DTEND':       cur.endMs = parseIcsDate(value, head); break;
    }
  }
  return events;
}

function unesc(s: string): string {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

/** Handle 20260515T190000Z, 20260515T190000, 20260515 (date-only). */
function parseIcsDate(value: string, head: string): number | undefined {
  const isDate = /VALUE=DATE/i.test(head) && !/VALUE=DATE-TIME/i.test(head);
  if (isDate && /^\d{8}$/.test(value)) {
    // ICS DATE values are floating (no TZ). Interpret as midnight Pacific so
    // downstream PT-based formatting renders the event on the right calendar
    // day — a naive Date.UTC() lands at 5pm PT the previous day under DST.
    const y = value.slice(0, 4), m = value.slice(4, 6), d = value.slice(6, 8);
    return ptToUtcMs(`${y}-${m}-${d}`, null) ?? Date.UTC(+y, +m - 1, +d);
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value);
  if (!m) return undefined;
  const [, y, mo, d, h, mi, s, z] = m;
  if (z === 'Z') {
    return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  }
  // Local time without TZ — treat as UTC; good enough for our use.
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
}
