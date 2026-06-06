/**
 * GET  /api/reactions/<post-id>  → { tallies: [{emoji,count}], mine: ["🔥",...] }
 * POST /api/reactions/<post-id>  body { emoji } → toggle, returns { id, emoji, reacted }
 */
import type { APIRoute } from 'astro';
import type { D1Database } from '../../../lib/d1.ts';
import { toggleReaction, reactionCounts, reactionsByUser, isAllowedReaction } from '../../../lib/social.ts';

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
  const postId = params.id;
  if (!postId) return new Response('missing id', { status: 400 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });
  const tallies = (await reactionCounts(db, [postId])).get(postId) ?? [];
  const user = (locals as any)?.user;
  let mine: string[] = [];
  if (user) {
    const set = await reactionsByUser(db, user.id);
    mine = tallies.map((t) => t.emoji).filter((em) => set.has(`${postId}:${em}`));
  }
  return new Response(JSON.stringify({ tallies, mine }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};

export const POST: APIRoute = async ({ params, locals, request }) => {
  const postId = params.id;
  if (!postId) return new Response('missing id', { status: 400 });
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  let emoji = '';
  try { emoji = (await request.json())?.emoji ?? ''; } catch { /* fallthrough */ }
  if (!isAllowedReaction(emoji)) return new Response('bad emoji', { status: 400 });

  const { reacted } = await toggleReaction(db, postId, user.id, emoji);
  return new Response(JSON.stringify({ id: postId, emoji, reacted }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
