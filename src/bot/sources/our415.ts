/**
 * Our415 Events and Activities — DataSF resource id `8i3s-ih2a`.
 *
 * Curated SF programming dataset (~2,850 rows): library events, Rec & Park
 * classes, family programming. Has rich fields including category, neighborhood,
 * description, photo, and a public URL via `more_info`.
 *
 * No API key. Single biggest event source we've found.
 */

import type { Source, RawEvent } from '../types.ts';
import { parseDate, stripHtml, truncate } from '../util.ts';

interface Our415Row {
  id?: string;
  org_name?: string;
  event_name?: string;
  event_description?: string;
  event_start_date?: string;        // 'YYYY-MM-DDT00:00:00.000'
  event_end_date?: string;
  start_time?: string;              // 'HH:MM:SS' separate from date
  end_time?: string;
  site_location_name?: string;
  site_address?: string;
  more_info?: string;
  events_category?: string;
  analysis_neighborhood?: string;
  event_photo?: string;
}

function buildEndpoint(): string {
  const now = new Date();
  const horizon = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);
  const lower = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const upper = horizon.toISOString().slice(0, 10);
  // Filter server-side to upcoming events; ASC so we get nearest-first.
  const where = `event_start_date%20%3E%20'${lower}'%20AND%20event_start_date%20%3C%20'${upper}'`;
  return `https://data.sfgov.org/resource/8i3s-ih2a.json?$where=${where}&$order=event_start_date%20ASC&$limit=400`;
}

/** Combine date (YYYY-MM-DD..) + time (HH:MM:SS) into a unix-ms timestamp. */
function combineDateTime(dateStr?: string, timeStr?: string): number | undefined {
  if (!dateStr) return undefined;
  const baseDate = dateStr.slice(0, 10);  // strip the meaningless 'T00:00:00.000'
  const time = timeStr || '12:00:00';
  return parseDate(`${baseDate}T${time}`);
}

function locationOf(row: Our415Row): string | undefined {
  const parts: string[] = [];
  if (row.site_location_name) parts.push(row.site_location_name);
  if (row.analysis_neighborhood && !parts[0]?.includes(row.analysis_neighborhood))
    parts.push(row.analysis_neighborhood);
  return parts.length ? parts.join(' · ') : row.site_address;
}

export const our415: Source = {
  id: 'our415',
  name: 'Our415 SF Events',
  type: 'json',
  enabled: true,
  topics: ['events', 'community'],
  defaults: { paper: 'a4', color: 'cream', pin: 'green' },

  // Our415 programming is low-signal for the wall — keep ingesting it so it's
  // searchable and lives in the back room, but never auto-feature it onto
  // "what's happening". An explicit hook also short-circuits the quality
  // heuristic (see runOne). A human can still pin individual cards.
  autoFeature: () => false,

  async fetch(): Promise<RawEvent[]> {
    const res = await globalThis.fetch(buildEndpoint(), {
      headers: { 'User-Agent': 'bulletin-bot/0.1' },
    });
    if (!res.ok) throw new Error(`our415 HTTP ${res.status}`);
    const rows = (await res.json()) as Our415Row[];

    const events: RawEvent[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const externalId = row.id;
      const title = row.event_name?.trim();
      if (!externalId || !title) continue;
      if (seen.has(externalId)) continue;
      seen.add(externalId);

      const startAt = combineDateTime(row.event_start_date, row.start_time);
      if (!startAt) continue;
      // When the row has a date but no start_time, combineDateTime falls back
      // to a synthetic noon — flag those as all-day so calendar apps don't
      // display a meaningless 12:00 slot.
      const allDay = !row.start_time;

      // Our415 descriptions sometimes carry HTML entities (`&nbsp;`, `&amp;`)
      // and stray tags from the upstream CMS. Strip them before truncating.
      const description = truncate(stripHtml(row.event_description ?? ''), 220);
      const topicTags = ['events', 'community'];
      if (row.events_category) topicTags.push(row.events_category.toLowerCase());
      if (row.analysis_neighborhood) topicTags.push(row.analysis_neighborhood.toLowerCase());

      events.push({
        externalId,
        title,
        description,
        // `more_info` is free-text in the dataset — sometimes a URL, sometimes
        // a phone number or sentence. Only pass it through when it looks like
        // an http(s) URL.
        url: /^https?:\/\//i.test(row.more_info ?? '') ? row.more_info : undefined,
        startAt,
        endAt: combineDateTime(row.event_end_date, row.end_time),
        allDay,
        where: locationOf(row),
        topics: topicTags,
        raw: row,
      });
    }
    return events;
  },
};
