/**
 * Funcheap SF — RSS feed of cheap/free events around the city.
 * Endpoint: https://sf.funcheap.com/feed/
 * No key, polite refresh recommended >= 2h.
 */

import type { Source, RawEvent } from '../types.ts';
import { extractAll, extractOne, parseDate, stripHtml, truncate, unwrapCdata } from '../util.ts';

const FEED_URL = 'https://sf.funcheap.com/feed/';

/** Funcheap titles usually start with "M/D/YY:" — that's the event date,
 *  much more useful than the RSS pubDate (which is when the post went up). */
function parseFuncheapTitleDate(title: string): number | undefined {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}):/.exec(title);
  if (!m) return undefined;
  const month = parseInt(m[1], 10) - 1;
  const day = parseInt(m[2], 10);
  const year = 2000 + parseInt(m[3], 10);
  if (month < 0 || month > 11 || day < 1 || day > 31) return undefined;
  // Noon local — keeps the date stable across timezones for month-key bucketing.
  return new Date(year, month, day, 12, 0, 0).getTime();
}

/** Strip the "M/D/YY: " prefix from titles once we've extracted the date. */
function cleanTitle(title: string): string {
  return title.replace(/^\d{1,2}\/\d{1,2}\/\d{2}:\s*/, '').trim();
}

export const funcheap: Source = {
  id: 'funcheap',
  name: 'Funcheap SF',
  type: 'rss',
  enabled: true,
  topics: ['events', 'cheap'],
  defaults: { paper: 'a4', color: 'cream', pin: 'blue' },

  async fetch(): Promise<RawEvent[]> {
    const res = await globalThis.fetch(FEED_URL, {
      headers: { 'User-Agent': 'bulletin-bot/0.1 (https://bulletin.example)' },
    });
    if (!res.ok) throw new Error(`funcheap HTTP ${res.status}`);
    const xml = await res.text();

    const items = extractAll(xml, 'item');
    const events: RawEvent[] = [];
    for (const item of items) {
      const guid = unwrapCdata(extractOne(item, 'guid'));
      const link = unwrapCdata(extractOne(item, 'link'));
      const externalId = guid || link;
      if (!externalId) continue;

      const rawTitle = stripHtml(unwrapCdata(extractOne(item, 'title')) ?? '').trim();
      if (!rawTitle) continue;
      const title = cleanTitle(rawTitle);

      const descRaw = unwrapCdata(extractOne(item, 'description')) ?? '';
      // Funcheap's RSS appends a "The post X appeared first on Funcheap." footer
      // to every description. Strip it — it's noise on a corkboard.
      const description = truncate(
        stripHtml(descRaw).replace(/\s*The post .* appeared first on Funcheap\s*\.?\s*$/i, ''),
        240,
      );

      const pubDate = unwrapCdata(extractOne(item, 'pubDate'));
      // Prefer date parsed out of the title; fall back to RSS pubDate. Either
      // way the title only carries a date — no time-of-day — so flag as all-day
      // so calendar apps render a date block instead of a midnight slot.
      const startAt = parseFuncheapTitleDate(rawTitle) ?? parseDate(pubDate);

      events.push({
        externalId,
        title,
        description,
        url: link,
        startAt,
        allDay: !!startAt,
        topics: ['events', 'cheap'],
        raw: { guid, link, pubDate, rawTitle },
      });
    }
    return events;
  },
};
