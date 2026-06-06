/**
 * Generic ICS source — point at any public iCal feed and the bot
 * will ingest its events as bulletin posts.
 *
 * Use cases:
 *   - Your iCloud calendar (Calendar.app → calendar info → "Public Calendar"
 *     → copy the webcal:// or https:// URL)
 *   - Google Calendar (calendar settings → "Public address in iCal format")
 *   - SF Public Library, museum, gallery — any org with a public ICS feed
 *
 * Set the URL in `.dev.vars` (and as a secret in production) so it isn't
 * checked into git. To run multiple personal feeds, copy this file with
 * a different `id` and a different env var.
 */

import type { Source, RawEvent } from '../types.ts';
import { parseIcs } from '../../lib/ics.ts';

export function personalIcsFactory(env?: Record<string, string | undefined>): Source {
  const url = env?.PERSONAL_ICS_URL;
  return {
    id: 'personal-ics',
    name: 'Personal ICS Calendar',
    type: 'ics',
    enabled: Boolean(url),     // auto-enable if URL is configured
    topics: ['personal'],
    defaults: { paper: 'index', color: 'white', pin: 'green' },

    async fetch(): Promise<RawEvent[]> {
      if (!url) return [];
      const fetchUrl = url.replace(/^webcal:\/\//, 'https://');
      const res = await globalThis.fetch(fetchUrl, {
        headers: { 'User-Agent': 'bulletin-bot/0.1' },
      });
      if (!res.ok) throw new Error(`personal-ics HTTP ${res.status}`);
      const text = await res.text();
      const events = parseIcs(text);

      const now = Date.now();
      const horizon = now + 90 * 24 * 60 * 60 * 1000;
      return events
        .filter((e) => e.startMs && e.startMs >= now - 24 * 60 * 60 * 1000 && e.startMs <= horizon)
        .map((e) => ({
          externalId: e.uid,
          title: e.summary,
          description: e.description,
          url: e.url,
          startAt: e.startMs,
          endAt: e.endMs,
          allDay: e.allDay,
          where: e.location,
          topics: ['personal'],
        }));
    },
  };
}
