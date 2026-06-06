/**
 * POST   /api/cross-pin/<post-id>  body { boardSlug }
 *   Adds the post to the named board via the cross_pins table.
 *
 * DELETE /api/cross-pin/<post-id>?boardSlug=<slug>
 *   Removes the cross-pin from that board.
 *
 * Both require board membership.
 */
import type { APIRoute } from 'astro';
import type { D1Database } from '../../../lib/d1.ts';
import { userCanPost, crossPin, uncrossPin } from '../../../lib/boards.ts';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = params.id;
  if (!id) return new Response('missing id', { status: 400 });
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  let body: { boardSlug?: string } = {};
  try { body = await request.json(); } catch { return new Response('bad JSON', { status: 400 }); }
  const slug = (body.boardSlug ?? '').trim();
  if (!slug) return new Response('boardSlug required', { status: 400 });
  if (!(await userCanPost(db, slug, user.id))) {
    return new Response('not a member', { status: 403 });
  }

  await crossPin(db, slug, id, user.id);
  return new Response(JSON.stringify({ id, boardSlug: slug }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};

export const DELETE: APIRoute = async ({ params, request, locals }) => {
  const id = params.id;
  if (!id) return new Response('missing id', { status: 400 });
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  const slug = new URL(request.url).searchParams.get('boardSlug') ?? '';
  if (!slug) return new Response('boardSlug required', { status: 400 });
  if (!(await userCanPost(db, slug, user.id))) {
    return new Response('not a member', { status: 403 });
  }

  await uncrossPin(db, slug, id);
  return new Response(JSON.stringify({ id, boardSlug: slug, removed: true }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
