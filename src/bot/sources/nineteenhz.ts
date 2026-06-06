/**
 * 19hz.info — Bay Area electronic music event listings.
 *
 * No RSS / JSON / ICS — we scrape the HTML. The page has two sections:
 *   - "Recurring" — weekly/monthly nights (skipped, can't bucket into a month)
 *   - "Upcoming events" — dated one-time shows (~450 at any time)
 *
 * Stable enough for v1. If 19hz redesigns the page this source breaks; the
 * one-file-per-source layout means it stays isolated.
 */

import type { Source, RawEvent } from '../types.ts';
import { stripHtml, truncate } from '../util.ts';

const FEED_URL = 'https://19hz.info/eventlisting_BayArea.php';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Parse "Sat: May 9  (2am-6am)" or similar into a unix-ms timestamp. */
function parseDateAndTime(s: string): number | undefined {
  const dm = /\b([A-Za-z]{3,9})\s+(\d{1,2})\b/.exec(s);
  if (!dm) return undefined;
  const monthIdx = MONTHS.findIndex((n) => dm[1].toLowerCase().startsWith(n));
  if (monthIdx < 0) return undefined;
  const day = parseInt(dm[2], 10);
  if (day < 1 || day > 31) return undefined;

  // First time inside parens, e.g. "(2am-6am)" → 2am
  const tm = /\((\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(s);
  let hour = 21; // default 9pm if not specified
  let minute = 0;
  if (tm) {
    hour = parseInt(tm[1], 10) % 12;
    if (tm[3].toLowerCase() === 'pm') hour += 12;
    minute = parseInt(tm[2] ?? '0', 10);
  }

  // Year: current if month/day is in the future, otherwise next year
  const now = new Date();
  let year = now.getFullYear();
  const candidate = new Date(year, monthIdx, day, hour, minute, 0);
  if (candidate.getTime() < now.getTime() - 7 * 24 * 60 * 60 * 1000) year++;
  return new Date(year, monthIdx, day, hour, minute, 0).getTime();
}

/** "Title @ Venue (City)" → parts. */
function parseTitleVenue(s: string): { title: string; venue?: string; city?: string } {
  const m = /^(.+?)\s*@\s*(.+?)(?:\s*\((.+?)\))?\s*$/.exec(s.trim());
  if (!m) return { title: s.trim() };
  return { title: m[1].trim(), venue: m[2].trim(), city: m[3]?.trim() };
}

/** Stable id from date + title — 19hz doesn't expose row ids. */
function externalIdFor(dateStr: string, title: string): string {
  return `${dateStr}|${title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export const nineteenHz: Source = {
  id: '19hz',
  name: '19hz Bay Area',
  type: 'scrape',
  enabled: true,
  topics: ['music', 'electronic', 'nightlife'],
  defaults: { paper: 'concert', color: 'neon-pink', pin: 'black' },

  async fetch(): Promise<RawEvent[]> {
    const res = await globalThis.fetch(FEED_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0 bulletin-bot/0.1' },
    });
    if (!res.ok) throw new Error(`19hz HTTP ${res.status}`);
    const html = await res.text();

    // Restrict to the Upcoming-events section so we skip recurring nights
    const start = html.indexOf('Upcoming events');
    const end = html.indexOf('Venue List');
    if (start < 0 || end < 0) throw new Error('19hz: section markers not found');
    const section = html.slice(start, end);

    const rowMatches = [...section.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];
    const events: RawEvent[] = [];
    const seen = new Set<string>();

    for (const rm of rowMatches) {
      const cells = [...rm[1].matchAll(/<td[^>]*>([\s\S]*?)(?=<td|<\/tr>)/g)];
      if (cells.length < 2) continue;

      const dateRaw = stripHtml(cells[0][1]);
      const titleRaw = stripHtml(cells[1][1]);
      const tagsRaw = cells.length > 2 ? stripHtml(cells[2][1]) : '';

      const startAt = parseDateAndTime(dateRaw);
      if (!startAt) continue;

      const { title, venue, city } = parseTitleVenue(titleRaw);
      if (!title || title.length < 3) continue;

      const externalId = externalIdFor(dateRaw, title);
      if (seen.has(externalId)) continue;
      seen.add(externalId);

      const where = [venue, city].filter(Boolean).join(', ') || undefined;
      const description = tagsRaw ? truncate(tagsRaw, 180) : undefined;

      events.push({
        externalId,
        title,
        description,
        startAt,
        where,
        // 19hz has no per-event URL. Link to the listing page so users can
        // ctrl-F for the venue / artist; better than no link at all.
        url: FEED_URL,
        topics: ['music', 'electronic', 'nightlife', ...(city ? [city.toLowerCase()] : [])],
        raw: { dateRaw, titleRaw, tagsRaw },
      });
    }
    return events;
  },
};
