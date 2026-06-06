/**
 * GET /api/similar-posts?title=<>&date=<>
 *   Returns up to 5 existing public-wall cards whose title resembles the given
 *   one, so the composer can warn before someone pins a duplicate event.
 *
 * Auth-gated by middleware (lives under /api, not in the public allowlist).
 */
import type { APIRoute } from 'astro';
import type { D1Database } from '../../lib/d1.ts';
import { dupeSearchTerm } from '../../lib/dedupe.ts';

export const prerender = false;

interface Match {
  id: string;
  title: string;
  date_text: string | null;
}

export const GET: APIRoute = async ({ request, locals }) => {
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response(JSON.stringify({ matches: [] }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });

  const params = new URL(request.url).searchParams;
  const term = dupeSearchTerm(params.get('title') ?? '');
  if (!term) return new Response(JSON.stringify({ matches: [] }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });

  // Same-date matches sort first so an exact "same show, same day" duplicate
  // is the most prominent warning.
  const date = (params.get('date') ?? '').trim().toLowerCase();
  const { results } = await db.prepare(
    `SELECT id, title, date_text
       FROM posts
      WHERE hidden_at IS NULL AND board_id = 'public' AND LOWER(title) LIKE ?
      ORDER BY (CASE WHEN ? <> '' AND LOWER(COALESCE(date_text,'')) = ? THEN 0 ELSE 1 END),
               posted_at DESC
      LIMIT 5`,
  ).bind(`%${term}%`, date, date).all<Match>();

  return new Response(JSON.stringify({ matches: results ?? [] }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
