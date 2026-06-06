/**
 * POST /api/rsvp/<post-id>
 *   Toggle the current user's RSVP for a post. Returns { attending }.
 *   Also auto-cross-pins to the user's personal board on first RSVP — so
 *   "things i said i'd go to" surfaces on @username.
 */
import type { APIRoute } from 'astro';
import type { D1Database } from '../../../lib/d1.ts';
import { toggleRsvp, rsvpAttendees } from '../../../lib/social.ts';
import { crossPin, findBoard } from '../../../lib/boards.ts';
import { stampUrlFor } from '../../../lib/stamp.ts';

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
  const postId = params.id;
  if (!postId) return new Response('missing id', { status: 400 });
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });
  const attendees = await rsvpAttendees(db, postId, 50);
  const decorated = attendees.map((a) => ({
    ...a,
    stamp_url: stampUrlFor(a),
  }));
  return new Response(JSON.stringify({ attendees: decorated }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};

export const POST: APIRoute = async ({ params, locals }) => {
  const postId = params.id;
  if (!postId) return new Response('missing id', { status: 400 });
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  const { attending } = await toggleRsvp(db, postId, user.id);

  if (attending && user.username) {
    const personal = await findBoard(db, user.username);
    if (personal && personal.owner_id === user.id) {
      await crossPin(db, user.username, postId, user.id);
    }
  }

  return new Response(JSON.stringify({ id: postId, attending }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
