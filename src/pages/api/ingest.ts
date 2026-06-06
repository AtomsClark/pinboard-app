/**
 * POST /api/ingest
 *   Header: x-ingest-secret: <INGEST_SECRET>
 *
 * Triggers a single bot ingestion cycle across all enabled sources.
 * Locally: `npm run bot:run` curls this with the secret from .dev.vars.
 * Production: Cloudflare Cron Trigger calls this every 2h.
 */

import type { APIRoute } from 'astro';
import { runIngestion } from '../../bot/index.ts';
import type { D1Database } from '../../lib/d1.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const secret = (locals as any)?.runtime?.env?.INGEST_SECRET;
  const provided = request.headers.get('x-ingest-secret');
  if (!secret || provided !== secret) {
    return new Response('forbidden', { status: 403 });
  }

  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) {
    return new Response('no DB binding', { status: 500 });
  }

  const startedAt = Date.now();
  const results = await runIngestion(db, (locals as any)?.runtime?.env);
  const finishedAt = Date.now();

  return new Response(
    JSON.stringify({ ok: true, ms: finishedAt - startedAt, sources: results }, null, 2),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
};

export const GET: APIRoute = async ({ request, locals }) => {
  // Convenience for local poking; same auth.
  return POST({ request, locals } as any);
};
