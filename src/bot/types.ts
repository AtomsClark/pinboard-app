/**
 * Bot ingestion contracts.
 *
 * A Source knows how to fetch and normalize a stream of upstream events.
 * The runner handles dedupe (D1 UNIQUE constraint on source+external_id)
 * and the promoter turns events into bulletin posts using the source's
 * paper/color/pin defaults.
 */

import type { Post } from '../data/sample-posts.ts';

export type Paper = Post['paper'];
export type PinColor = Post['pin'];

export interface RawEvent {
  externalId: string;          // stable id from source (guid, row id)
  title: string;
  description?: string;        // plain text, HTML already stripped
  url?: string;
  startAt?: number;            // unix ms
  endAt?: number;
  /** Source only knows the date, not the time. ICS will emit
   *  DTSTART;VALUE=DATE so calendar apps render an all-day block instead of a
   *  midnight-1am window. */
  allDay?: boolean;
  where?: string;
  topics?: string[];           // free-form tags
  image?: string;              // native poster image URL, if the source has one
  raw?: unknown;               // original payload, kept for debugging
}

export interface SourceDefaults {
  paper: Paper;
  color?: string;
  pin: PinColor;
}

export interface Source {
  id: string;                  // url-safe, stable; e.g. 'funcheap'
  name: string;                // human label
  type: 'rss' | 'json' | 'ics' | 'scrape' | 'static';
  enabled: boolean;
  topics: string[];            // topic tags applied to every event from this source
  defaults: SourceDefaults;    // paper/color/pin fallback when classifier doesn't match

  /** Fetch + normalize. Throws on HTTP error so the runner can record it. */
  fetch(): Promise<RawEvent[]>;

  /** Optional: return true to promote this event onto the curated board with
   *  featured=1 on first insert. Used by the SF tentpole source to ensure
   *  Fleet Week, Pride, etc. land on the wall automatically. */
  autoFeature?(event: RawEvent): boolean;
}
