import type { APIRoute } from 'astro';
import type { D1Database } from '../../lib/d1.ts';
import { ensurePersonalBoard } from '../../lib/boards.ts';

export const prerender = false;

export const POST: APIRoute = async ({ locals }) => {
  const user = (locals as any)?.user;
  if (!user || user.role !== 'admin') return new Response('not found', { status: 404 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  const res = await db
    .prepare('SELECT id, username FROM users WHERE username IS NOT NULL')
    .all<{ id: string; username: string }>();
  let created = 0;
  let skipped = 0;
  for (const u of res.results ?? []) {
    const before = await db.prepare('SELECT 1 FROM boards WHERE slug = ?').bind(u.username).first();
    const r = await ensurePersonalBoard(db, { id: u.id, username: u.username });
    if (before) skipped++;
    else if (r) created++;
    else skipped++; // invalid/reserved username — ensurePersonalBoard returned null
  }
  return new Response(JSON.stringify({ created, skipped }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
