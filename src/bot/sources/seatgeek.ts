/**
 * SeatGeek — ticketed events in SF (concerts, sports, theater, comedy).
 *
 * Free API, requires a Client ID from https://seatgeek.com/account/develop.
 * No payment, no per-request friction at our scale.
 *
 * Set `SEATGEEK_CLIENT_ID` in `.dev.vars` (and as a Cloudflare secret in prod);
 * this source auto-enables when the env var is present.
 */

import type { Source, RawEvent } from '../types.ts';
import { truncate } from '../util.ts';

interface SgPerformer { name?: string; image?: string }
interface SgVenue {
  name?: string;
  city?: string;
  address?: string;
}
interface SgEvent {
  id?: number;
  title?: string;
  short_title?: string;
  datetime_local?: string;       // 'YYYY-MM-DDTHH:MM:SS'
  datetime_utc?: string;
  url?: string;
  type?: string;                 // 'concert' | 'sports' | 'theater' | 'comedy' | ...
  performers?: SgPerformer[];
  venue?: SgVenue;
  popularity?: number;
}

interface SgResponse {
  events?: SgEvent[];
}

function describeEvent(ev: SgEvent): string {
  const performers = (ev.performers ?? [])
    .map((p) => p.name)
    .filter(Boolean)
    .slice(0, 4)
    .join(', ');
  const parts: string[] = [];
  if (ev.type) parts.push(ev.type);
  if (performers && performers !== ev.title) parts.push(performers);
  return truncate(parts.join(' · '), 200);
}

// Staggered start-date offsets (days from today). Each window fetches the
// nearest 50 events starting at that offset, spreading coverage across ~4 months
// instead of clustering all 300 slots in the nearest few weeks.
const OFFSETS = [0, 21, 45, 75, 110];

export function seatgeekFactory(env?: Record<string, string | undefined>): Source {
  const clientId = env?.SEATGEEK_CLIENT_ID;

  return {
    id: 'seatgeek',
    name: 'SeatGeek SF',
    type: 'json',
    enabled: Boolean(clientId),
    topics: ['ticketed', 'events'],
    defaults: { paper: 'ticket', pin: 'silver' },

    async fetch(): Promise<RawEvent[]> {
      if (!clientId) return [];
      const now = new Date();
      const DAY_MS = 24 * 60 * 60 * 1000;

      // One request per window; dedupe by id across overlapping windows.
      const seen = new Map<string, SgEvent>();

      for (const offset of OFFSETS) {
        const gte = new Date(now.getTime() + offset * DAY_MS).toISOString().slice(0, 10);
        const params = new URLSearchParams({
          'venue.city': 'San Francisco',
          per_page: '50',
          'datetime_local.gte': gte,
          sort: 'datetime_local.asc',
          client_id: clientId,
        });
        const url = `https://api.seatgeek.com/2/events?${params}`;
        const res = await globalThis.fetch(url, {
          headers: { 'User-Agent': 'bulletin-bot/0.1' },
        });
        if (!res.ok) throw new Error(`seatgeek HTTP ${res.status}`);
        const body = (await res.json()) as SgResponse;
        for (const ev of body.events ?? []) {
          if (ev.id != null) seen.set(String(ev.id), ev);
        }
      }

      const events: RawEvent[] = [];
      for (const ev of seen.values()) {
        if (!ev.id || !ev.title || !ev.datetime_local) continue;
        // datetime_local is naive local time — treat as PT (no TZ offset).
        // For an SF-focused board this avoids the UTC-shift confusion.
        const startAt = new Date(ev.datetime_local).getTime();
        if (!Number.isFinite(startAt)) continue;

        const where = [ev.venue?.name, ev.venue?.city].filter(Boolean).join(', ') || undefined;
        const image = (ev.performers ?? []).map((p) => p.image).find((u) => !!u);

        events.push({
          externalId: String(ev.id),
          title: ev.short_title || ev.title,
          description: describeEvent(ev),
          url: ev.url,
          startAt,
          where,
          topics: ['ticketed', ev.type ?? 'event'],
          image,
          raw: ev,
        });
      }

      return events;
    },
  };
}
