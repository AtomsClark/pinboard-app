/**
 * GET    /api/comments/<post-id>            list comments for a post
 * POST   /api/comments/<post-id>            body { body } add a comment
 * PATCH  /api/comments/<post-id>?cid=<id>   body { body } edit; author only
 * DELETE /api/comments/<post-id>?cid=<id>   soft-delete; author or admin only
 */
import type { APIRoute } from 'astro';
import type { D1Database } from '../../../lib/d1.ts';
import { listComments, addComment, deleteComment, editComment, clearCommentMentions, recordMentions } from '../../../lib/social.ts';
import { extractMentions } from '../../../lib/mentions.ts';

export const prerender = false;

const MAX_BODY = 600;

export const GET: APIRoute = async ({ params, locals }) => {
  const postId = params.id;
  if (!postId) return new Response('missing id', { status: 400 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });
  const comments = await listComments(db, postId);
  return new Response(JSON.stringify(comments), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};

export const POST: APIRoute = async ({ params, request, locals }) => {
  const postId = params.id;
  if (!postId) return new Response('missing id', { status: 400 });
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  let p: { body?: string } = {};
  try { p = await request.json(); } catch { return new Response('bad JSON', { status: 400 }); }
  const body = (p.body ?? '').trim();
  if (!body) return new Response('body required', { status: 400 });
  if (body.length > MAX_BODY) return new Response(`body too long (max ${MAX_BODY})`, { status: 400 });

  const id = await addComment(db, postId, user.id, body);
  await recordMentions(db, {
    postId, commentId: id, byUserId: user.id, usernames: extractMentions(body),
  });
  return new Response(JSON.stringify({ id }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const postId = params.id;
  if (!postId) return new Response('missing id', { status: 400 });
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  const cid = new URL(request.url).searchParams.get('cid') ?? '';
  if (!cid) return new Response('cid required', { status: 400 });

  let p: { body?: string } = {};
  try { p = await request.json(); } catch { return new Response('bad JSON', { status: 400 }); }
  const body = (p.body ?? '').trim();
  if (!body) return new Response('body required', { status: 400 });
  if (body.length > MAX_BODY) return new Response(`body too long (max ${MAX_BODY})`, { status: 400 });

  const res = await editComment(db, cid, user.id, body);
  if (!res.ok) return new Response('forbidden', { status: res.status });

  // Re-record mentions: drop this comment's old ones, re-extract from new body.
  await clearCommentMentions(db, cid);
  await recordMentions(db, {
    postId, commentId: cid, byUserId: user.id, usernames: extractMentions(body),
  });
  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};

export const DELETE: APIRoute = async ({ params, request, locals }) => {
  const postId = params.id;
  if (!postId) return new Response('missing id', { status: 400 });
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  const cid = new URL(request.url).searchParams.get('cid') ?? '';
  if (!cid) return new Response('cid required', { status: 400 });
  const res = await deleteComment(db, cid, user.id, user.role === 'admin');
  if (!res.ok) return new Response('forbidden', { status: res.status });
  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
