/**
 * GET /calendars/u/<ics_token>.ics
 *   Per-user signed-token feed. Replaces the old public /calendars/all.ics —
 *   keeps calendar-client compatibility (no cookies needed) while tying every
 *   feed URL to a real invited user that can revoke the token from /account.
 *
 *   For Phase 6 the feed delivers the same upcoming-events view to every
 *   logged-in user. When Phase 8 (RSVPs / subscriptions) lands, narrow this
 *   down to events the user has subscribed to or RSVPed to.
 */
import type { APIRoute } from 'astro';
import { upcomingEvents, upcomingEventsForUser } from '../../../lib/event-times.ts';
import { buildIcs } from '../../../lib/ics.ts';
import { findUserByIcsToken } from '../../../lib/auth.ts';
import type { D1Database } from '../../../lib/d1.ts';

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
  const token = params.token ?? '';
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  const user = await findUserByIcsToken(db, token);
  if (!user) return new Response('not found', { status: 404 });

  // Per Phase 8: narrow to the user's RSVPs + personal-board cross-pins.
  // Fall back to the full firehose for users who haven't engaged yet so they
  // still get a useful calendar on day 1.
  const narrowed = await upcomingEventsForUser(db, user.id, user.username);
  const events = narrowed ?? await upcomingEvents(db);
  const ics = buildIcs(
    events.map((e) => ({
      uid: e.id,
      summary: e.title,
      description: e.description ?? undefined,
      location: e.where_text ?? undefined,
      url: e.url ?? undefined,
      startMs: e.start_at,
      endMs: e.end_at ?? undefined,
      allDay: !!e.all_day,
    })),
    `pinboard · ${user.username ?? user.email}`,
  );

  return new Response(ics, {
    status: 200,
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'cache-control': 'private, max-age=3600',
    },
  });
};
