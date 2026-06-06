import type { APIRoute } from 'astro';
import type { D1Database } from '../../../lib/d1.ts';
import { userCanManage, ensureBoardShareToken, mintBoardShareToken } from '../../../lib/boards.ts';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  const slug = params.slug;
  if (!slug) return new Response('missing slug', { status: 400 });
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });
  if (!(await userCanManage(db, slug, user.id))) return new Response('forbidden', { status: 403 });

  let body: { rotate?: boolean } = {};
  try { body = await request.json(); } catch { /* empty body is fine */ }
  const token = body.rotate ? await mintBoardShareToken(db, slug) : await ensureBoardShareToken(db, slug);

  const origin = new URL(request.url).origin;
  return new Response(JSON.stringify({ token, url: `${origin}/sb/${token}` }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
