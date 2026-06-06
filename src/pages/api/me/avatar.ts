/**
 * POST /api/me/avatar — set the current user's stamp URL.
 * Body: { avatar_url: string | null }
 */
import type { APIRoute } from 'astro';
import { setAvatarUrl } from '../../../lib/auth.ts';
import type { D1Database } from '../../../lib/d1.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });
  let body: any;
  try { body = await request.json(); } catch { return new Response('bad json', { status: 400 }); }
  const url = body?.avatar_url;
  if (url != null && typeof url !== 'string') return new Response('bad url', { status: 400 });
  await setAvatarUrl(db, user.id, url || null);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
