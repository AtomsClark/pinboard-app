/**
 * GET /api/users/search?q=<prefix>
 *   Username prefix search. Returns up to 8 matches.
 *   Used by the board-manage page to add members directly without a code.
 *   Auth-required (avoids leaking the user list to anonymous crawlers).
 */
import type { APIRoute } from 'astro';
import type { D1Database } from '../../../lib/d1.ts';
import { searchUsers } from '../../../lib/boards.ts';

export const prerender = false;

export const GET: APIRoute = async ({ url, locals }) => {
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  const q = (url.searchParams.get('q') ?? '').trim();
  if (q.length < 2) return new Response(JSON.stringify([]), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
  const rows = await searchUsers(db, q);
  return new Response(JSON.stringify(rows), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
