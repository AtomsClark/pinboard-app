/**
 * POST /api/feature/<post-id>
 *   body: { featured: 0 | 1, release?: boolean }
 *
 * Toggle the featured flag (pin/unpin to the curated board). Auth-gated by
 * middleware. Every flip sets `feature_locked = 1` so the bot's auto-feature
 * heuristic can't override an explicit human decision. `release: true` clears
 * feature_locked back to 0, putting the post back under heuristic control.
 */

import type { APIRoute } from 'astro';
import type { D1Database } from '../../../lib/d1.ts';
import { crossPin, findBoard } from '../../../lib/boards.ts';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = params.id;
  if (!id) return new Response('missing id', { status: 400 });

  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB binding', { status: 500 });

  let body: { featured?: number; release?: boolean } = {};
  try { body = await request.json() as { featured?: number; release?: boolean }; } catch {
    // empty body → toggle
  }

  // Release: clear feature_locked so the heuristic can reclaim. Leaves
  // `featured` whatever it currently is — the next bot run reconciles.
  if (body.release) {
    const result = await db
      .prepare('UPDATE posts SET feature_locked = 0 WHERE id = ?')
      .bind(id)
      .run();
    if ((result.meta?.changes ?? 0) === 0) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify({ id, released: true }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  }

  let next: number;
  if (body.featured === 0 || body.featured === 1) {
    next = body.featured;
  } else {
    const row = await db
      .prepare('SELECT featured FROM posts WHERE id = ?')
      .bind(id)
      .first<{ featured: number }>();
    if (!row) return new Response('not found', { status: 404 });
    next = row.featured ? 0 : 1;
  }

  const result = await db
    .prepare('UPDATE posts SET featured = ?, feature_locked = 1 WHERE id = ?')
    .bind(next, id)
    .run();

  if ((result.meta?.changes ?? 0) === 0) {
    return new Response('not found', { status: 404 });
  }

  // Auto-cross-pin: when a logged-in user pins a card on a shared board, also
  // cross-pin it to their personal board (slug = username) so "things I care
  // about" is a discoverable view. Skip on unpin.
  const user = (locals as any)?.user;
  if (next === 1 && user?.username) {
    const personal = await findBoard(db, user.username);
    if (personal && personal.owner_id === user.id) {
      await crossPin(db, user.username, id, user.id);
    }
  }

  return new Response(
    JSON.stringify({ id, featured: next, locked: true }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
};
