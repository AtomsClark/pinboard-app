/**
 * DataSF — Temporary Street Closures.
 *
 * Verified endpoint (resource id `8x25-yybr`). Filed-in-advance street closures
 * for events: block parties, parades, lowrider cruises, festivals, film shoots,
 * etc. — exactly the "thing happening near me I want to know about beforehand"
 * use case.
 *
 * No API key needed for the no-app-token tier (1000 requests/day, plenty for a
 * bot that runs every 2h).
 *
 * Schema reference: https://data.sfgov.org/d/8x25-yybr
 *   case_num     — stable id
 *   case_name    — title (e.g. "Block Party — 24th Street")
 *   type         — closure category (Special Event, Construction, Filming, …)
 *   status       — APPROVED / CANCELLED / etc.
 *   info         — free-text description; can be sparse
 *   loc_desc     — human-readable location
 *   street, from_st, to_st — fallback location detail
 *   start_utc, end_utc — ISO timestamps in UTC
 */

import type { Source, RawEvent } from '../types.ts';
import { parseDate, truncate } from '../util.ts';

/** Build a Socrata URL filtered to rows starting within the next ~60 days.
 *  Server-side filter — sorting by start_utc DESC across the full dataset
 *  pulls 2027+ permits and crowds out the actual upcoming ones. */
function buildEndpoint(): string {
  const now = new Date();
  const horizon = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);
  const lower = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 19);
  const upper = horizon.toISOString().slice(0, 19);
  const where = `start_utc%20%3E%20'${lower}'%20AND%20start_utc%20%3C%20'${upper}'`;
  return `https://data.sfgov.org/resource/8x25-yybr.json?$where=${where}&$order=start_utc%20ASC&$limit=400`;
}

interface ClosureRow {
  case_num?: string;
  case_name?: string;
  type?: string;
  status?: string;
  info?: string;
  loc_desc?: string;
  street?: string;
  from_st?: string;
  to_st?: string;
  start_utc?: string;
  end_utc?: string;
}

/**
 * Whether this row is interesting to a community board (vs a pure
 * construction/utility closure that nobody attends).
 */
function isPubliclyInteresting(row: ClosureRow): boolean {
  const type = (row.type ?? '').toLowerCase();
  // Exclude construction / utility / traffic-permit categories — those are
  // PG&E vaults, repaving, etc. and crowd out actual community events.
  if (/construction|utility|repair|repav|sewer|water|special traffic/.test(type)) return false;

  // Exclude bare-vendor rows where case_name is just a contractor name and
  // the type confirms it's traffic-related work.
  const name = (row.case_name ?? '').toLowerCase();
  if (/^(pg&?e|swinerton|recology|at&?t|comcast)\b/.test(name)) return false;

  return true;
}

function locationOf(row: ClosureRow): string | undefined {
  if (row.loc_desc) return row.loc_desc;
  const parts = [row.street, row.from_st && `from ${row.from_st}`, row.to_st && `to ${row.to_st}`]
    .filter(Boolean);
  return parts.length ? parts.join(' ') : undefined;
}

export const datasfPermits: Source = {
  id: 'datasf-closures',
  name: 'DataSF Temporary Street Closures',
  type: 'json',
  enabled: true,
  topics: ['civic', 'events'],
  defaults: { paper: 'halfsheet', color: 'orange', pin: 'red' },

  async fetch(): Promise<RawEvent[]> {
    const res = await globalThis.fetch(buildEndpoint(), {
      headers: { 'User-Agent': 'bulletin-bot/0.1' },
    });
    if (!res.ok) throw new Error(`datasf-closures HTTP ${res.status}`);
    const rows = (await res.json()) as ClosureRow[];

    const events: RawEvent[] = [];
    const seen = new Set<string>();   // dedupe within a single fetch (multi-block rows share case_num)
    for (const row of rows) {
      const externalId = row.case_num;
      const title = row.case_name?.trim();
      if (!externalId || !title) continue;
      if (seen.has(externalId)) continue;
      if (!isPubliclyInteresting(row)) continue;
      if (row.status && /cancel|denied|withdraw|void/i.test(row.status)) continue;

      const startAt = parseDate(row.start_utc);
      if (!startAt) continue;
      const endAt = parseDate(row.end_utc);
      // Permits filed midnight→midnight (no real start time) are all-day in
      // calendar terms — emit VALUE=DATE in the ICS feed instead of a
      // midnight→1am slot. Detect via local-PT hour-of-day being 00:00.
      const isMidnightStart = /T08:00:00\.000?Z?$|T07:00:00\.000?Z?$/.test(row.start_utc ?? '');
      const allDay = isMidnightStart;
      seen.add(externalId);

      const description = truncate(
        [row.type, row.info && row.info !== 'No detail available' ? row.info : null]
          .filter(Boolean)
          .join(' — '),
        220,
      );

      events.push({
        externalId,
        title,
        description,
        startAt,
        endAt,
        allDay,
        where: locationOf(row),
        topics: ['civic', 'events', ...(row.type ? [row.type.toLowerCase()] : [])],
        raw: row,
      });
    }
    return events;
  },
};
