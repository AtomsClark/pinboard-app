/**
 * POST /api/backfill
 *   Header: x-ingest-secret
 *   Body  : { tasks?: ('tags' | 'feature_locked')[] }   (defaults to all)
 *
 * One-shot maintenance endpoint that brings older posts up to the current
 * schema state of the art:
 *
 *   - tags          : re-extracts neighborhood + topic tags from
 *                     title + body + where_text on every post and writes
 *                     them via INSERT OR IGNORE into post_tags. Idempotent.
 *   - feature_locked: marks every currently-featured post as
 *                     feature_locked = 1 so the bot's autoFeature pass on
 *                     future runs can't override the curated state.
 *
 * Chunked into batches of 100 posts to stay well under the Workers
 * subrequest cap. Safe to re-run; returns counts per task.
 */
import type { APIRoute } from 'astro';
import type { D1Database } from '../../lib/d1.ts';
import { extractTags } from '../../lib/tags.ts';

export const prerender = false;

const CHUNK = 100;

interface PostRow {
  id: string;
  title: string;
  body: string | null;
  where_text: string | null;
}

async function backfillTags(db: D1Database): Promise<{ posts: number; tagWrites: number }> {
  let offset = 0;
  let posts = 0;
  let tagWrites = 0;
  for (;;) {
    const { results } = await db
      .prepare('SELECT id, title, body, where_text FROM posts ORDER BY id LIMIT ? OFFSET ?')
      .bind(CHUNK, offset)
      .all<PostRow>();
    if (results.length === 0) break;
    const stmts: ReturnType<D1Database['prepare']>[] = [];
    for (const row of results) {
      const text = `${row.title} ${row.body ?? ''} ${row.where_text ?? ''}`;
      for (const tag of extractTags(text)) {
        stmts.push(
          db.prepare('INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (?, ?)')
            .bind(row.id, tag),
        );
      }
    }
    if (stmts.length) {
      const res = await db.batch(stmts);
      tagWrites += res.reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
    }
    posts += results.length;
    offset += CHUNK;
    if (results.length < CHUNK) break;
  }
  return { posts, tagWrites };
}

async function backfillFeatureLocked(db: D1Database): Promise<{ locked: number }> {
  // Anything currently featured is treated as an explicit curation decision —
  // lock it so the bot's autoFeature can't override on the next ingest.
  const res = await db
    .prepare('UPDATE posts SET feature_locked = 1 WHERE featured = 1 AND feature_locked = 0')
    .run();
  return { locked: res.meta?.changes ?? 0 };
}

export const POST: APIRoute = async ({ request, locals }) => {
  const secret = (locals as any)?.runtime?.env?.INGEST_SECRET as string | undefined;
  if (!secret || request.headers.get('x-ingest-secret') !== secret) {
    return new Response('forbidden', { status: 403 });
  }

  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  let tasks: string[] = ['tags', 'feature_locked'];
  try {
    const body = await request.json() as { tasks?: string[] };
    if (Array.isArray(body.tasks) && body.tasks.length) tasks = body.tasks;
  } catch { /* default tasks */ }

  const out: Record<string, unknown> = { tasks };
  const t0 = Date.now();
  if (tasks.includes('tags')) out.tags = await backfillTags(db);
  if (tasks.includes('feature_locked')) out.feature_locked = await backfillFeatureLocked(db);
  out.ms = Date.now() - t0;

  return new Response(JSON.stringify(out), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};
