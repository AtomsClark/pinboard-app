/**
 * GET /event/<post-id>.ics
 *   Returns a single-event ICS file for download / "Add to Calendar".
 *   Public — no auth (no secrets in event data).
 */
import type { APIRoute } from 'astro';
import { getPost } from '../../lib/posts.ts';
import { eventForPost } from '../../lib/event-times.ts';
import { buildIcs } from '../../lib/ics.ts';

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
  const id = params.id;
  if (!id) return new Response('not found', { status: 404 });

  const post = await getPost(locals, id);
  if (!post) return new Response('not found', { status: 404 });

  // For bot posts we have a real timestamp; for manual posts only the
  // human-readable date_text. ICS requires a real timestamp, so manual
  // posts without one get rejected here.
  const db = (locals as any)?.runtime?.env?.DB;
  const ev = db ? await eventForPost(db, id) : null;
  if (!ev?.startMs) return new Response('event has no start time', { status: 422 });

  const ics = buildIcs([{
    uid: id,
    summary: post.title,
    description: ev.description ?? post.body,
    location: ev.where ?? post.where,
    url: ev.url ?? post.url,
    startMs: ev.startMs,
    endMs: ev.endMs,
    allDay: ev.allDay,
  }], post.title);

  return new Response(ics, {
    status: 200,
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': `attachment; filename="${id}.ics"`,
    },
  });
};
