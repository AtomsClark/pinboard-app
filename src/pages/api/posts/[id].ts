/**
 * PATCH  /api/posts/<id>  — edit an existing manual post
 * DELETE /api/posts/<id>  — delete a manual post
 *
 * Both gated by header `x-edit-token` matching the post's edit_token. This is
 * a pre-auth ownership stopgap: composer stashes the token in localStorage on
 * create. Replaced by auth-backed ownership in Phase 6.
 *
 * Only `source = 'manual'` posts are editable here. Bot posts can be pinned/
 * unpinned via /api/feature but not edited.
 */

import type { APIRoute } from 'astro';
import type { D1Database } from '../../../lib/d1.ts';
import { extractTags, normalizeTag } from '../../../lib/tags.ts';
import { ptToUtcMs } from '../../../lib/tz.ts';
import { normalizeRecurrence, parseRecurrenceUntil } from '../posts.ts';
import { recordMentions, clearPostBodyMentions } from '../../../lib/social.ts';
import { extractMentions } from '../../../lib/mentions.ts';

export const prerender = false;

const PAPERS = ['a4', 'postit', 'index', 'polaroid', 'halfsheet', 'receipt',
                'business', 'concert', 'matchbook', 'ticket', 'ribbon'];
const PINS = ['red', 'blue', 'yellow', 'green', 'silver', 'black'];

interface PatchBody {
  paper?: string;
  color?: string | null;
  pin?: string;
  title?: string;
  body?: string | null;
  date?: string | null;
  where?: string | null;
  url?: string | null;
  image?: string | null;
  caption?: string | null;
  imagePosition?: string | null;
  receiptVendor?: string | null;
  receiptTotal?: string | null;
  receiptItems?: { name: string; price: string }[];
  featured?: number | boolean;
  /** Full replacement set. Pass [] to clear all user tags; auto-tags get
   *  re-extracted from the updated title/body/where on every PATCH. */
  tags?: string[];
  /** Structured timing (Pacific Time). Send all four together. */
  startDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  allDay?: boolean;
  /** Phase 10 recurrence. Send null to clear. */
  recurrence?: string | null;
  recurrenceUntil?: string | null;
}

export async function checkOwnership(
  db: D1Database,
  id: string,
  user: { id: string; role: string } | null,
  token: string | null,
): Promise<{ ok: true } | { ok: false; status: number; msg: string }> {
  const row = await db
    .prepare('SELECT edit_token, source, created_by FROM posts WHERE id = ?')
    .bind(id)
    .first<{ edit_token: string | null; source: string; created_by: string | null }>();
  if (!row) return { ok: false, status: 404, msg: 'not found' };
  if (row.source !== 'manual') return { ok: false, status: 403, msg: 'only manual posts are editable' };
  // Admins can edit anything.
  if (user && user.role === 'admin') return { ok: true };
  // Auth-backed ownership wins when set.
  if (user && row.created_by && row.created_by === user.id) return { ok: true };
  // Legacy localStorage edit_token fallback for posts created before Phase 6.
  if (row.edit_token && token && row.edit_token === token) return { ok: true };
  return { ok: false, status: 403, msg: 'not your post' };
}

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const id = params.id;
  if (!id) return new Response('missing id', { status: 400 });

  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB binding', { status: 500 });

  const token = request.headers.get('x-edit-token');
  const user = (locals as any)?.user ?? null;
  const check = await checkOwnership(db, id, user, token);
  if (!check.ok) return new Response(check.msg, { status: check.status });

  let p: PatchBody;
  try { p = await request.json() as PatchBody; }
  catch { return new Response('bad JSON', { status: 400 }); }

  // Only set columns the caller mentioned. Keeps unspecified fields intact.
  const sets: string[] = [];
  const binds: unknown[] = [];
  const set = (col: string, val: unknown) => { sets.push(`${col} = ?`); binds.push(val); };

  if (p.paper !== undefined) {
    if (!PAPERS.includes(p.paper)) return new Response('invalid paper', { status: 400 });
    set('paper', p.paper);
  }
  if (p.pin !== undefined) {
    if (!PINS.includes(p.pin)) return new Response('invalid pin', { status: 400 });
    set('pin', p.pin);
  }
  if (p.title !== undefined) {
    const t = (p.title ?? '').trim();
    if (!t) return new Response('title required', { status: 400 });
    set('title', t);
  }
  if (p.color !== undefined) set('color', p.color?.trim() || null);
  if (p.body !== undefined) set('body', p.body?.trim() || null);
  if (p.date !== undefined) set('date_text', p.date?.trim() || null);
  if (p.where !== undefined) set('where_text', p.where?.trim() || null);
  if (p.url !== undefined) set('url', p.url?.trim() || null);
  if (p.caption !== undefined) set('caption', p.caption?.trim() || null);
  if (p.imagePosition !== undefined) set('image_position', p.imagePosition?.trim() || null);
  if (p.receiptVendor !== undefined) set('receipt_vendor', p.receiptVendor?.trim() || null);
  if (p.receiptTotal !== undefined) set('receipt_total', p.receiptTotal?.trim() || null);
  if (p.receiptItems !== undefined) {
    set('receipt_items_json',
      Array.isArray(p.receiptItems) && p.receiptItems.length
        ? JSON.stringify(p.receiptItems.filter((it) => it.name?.trim()).slice(0, 12))
        : null);
  }
  if (p.image !== undefined) {
    const image = (p.image ?? '').trim();
    if (image) {
      if (image.startsWith('data:image/')) {
        if (image.length > 400_000) return new Response('image too large (max ~300KB after resize)', { status: 400 });
      } else if (!/^https?:\/\//i.test(image) && !/^\/i\//.test(image)) {
        return new Response('image must be a URL, /i/<key>, or data:image/* base64', { status: 400 });
      }
    }
    set('image', image || null);
  }
  if (p.featured !== undefined) {
    set('featured', p.featured === 1 || p.featured === true ? 1 : 0);
  }

  // Timing is patched as a unit. Sending startDate=null (or undefined-but-with-allDay=false)
  // explicitly clears all three columns. Otherwise startDate present → parse.
  if (p.startDate !== undefined || p.allDay !== undefined ||
      p.startTime !== undefined || p.endTime !== undefined) {
    if (!p.startDate) {
      set('start_at', null);
      set('end_at', null);
      set('all_day', 0);
      // Clearing the structured start collapses effective_at back to
      // posted_at — but we don't have that here, so just leave effective_at
      // alone. The bot/manual writer set it; a wholesale re-derivation
      // belongs in a migration if it ever drifts.
    } else {
      const allDay = !!p.allDay || !p.startTime;
      const start = ptToUtcMs(p.startDate, allDay ? null : p.startTime ?? null);
      let end: number | null = null;
      if (!allDay && p.endTime) {
        end = ptToUtcMs(p.startDate, p.endTime);
        if (end && start && end < start) end = end + 24 * 3600 * 1000;
      }
      set('start_at', start);
      set('end_at', end);
      set('all_day', allDay ? 1 : 0);
      // Keep effective_at in sync so the feed re-shuffles correctly after edit.
      if (start != null) set('effective_at', start);
    }
  }

  // Recurrence patch (Phase 10). Send null/empty to clear.
  if (p.recurrence !== undefined) {
    const rec = normalizeRecurrence(p.recurrence);
    set('recurrence', rec);
    // Clearing recurrence must drop the rolled-forward sort key immediately,
    // otherwise the feed keeps sorting this (now one-off) post by a future
    // occurrence. When recurrence is set/kept, the cron refresh recomputes the
    // key within the next run; until then it falls back to effective_at.
    if (!rec) set('next_occurrence_at', null);
  }
  if (p.recurrenceUntil !== undefined) {
    set('recurrence_until', parseRecurrenceUntil(p.recurrenceUntil));
  }

  // Tag updates are out-of-band — they touch post_tags, not posts. Allowed
  // alongside a normal PATCH or by themselves.
  const tagsChanged = p.tags !== undefined;
  if (!sets.length && !tagsChanged) return new Response('no changes', { status: 400 });

  if (sets.length) {
    binds.push(id);
    await db.prepare(`UPDATE posts SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
  }

  if (p.body !== undefined) {
    await clearPostBodyMentions(db, id);
    await recordMentions(db, {
      postId: id, commentId: null,
      byUserId: user?.id ?? '',
      usernames: extractMentions(p.body ?? ''),
    });
  }

  if (tagsChanged) {
    // Pull current text so auto-extracted tags reflect any title/body/where
    // changes in this same PATCH. Re-extract + merge with user-supplied tags,
    // then replace post_tags wholesale.
    const fresh = await db
      .prepare("SELECT title, COALESCE(body, '') AS body, COALESCE(where_text, '') AS where_text FROM posts WHERE id = ?")
      .bind(id)
      .first<{ title: string; body: string; where_text: string }>();
    const auto = fresh ? extractTags(`${fresh.title} ${fresh.body} ${fresh.where_text}`) : [];
    const user = (p.tags ?? []).map(normalizeTag).filter((t): t is string => !!t);
    const all = [...new Set([...auto, ...user])];
    const stmts: ReturnType<D1Database['prepare']>[] = [
      db.prepare('DELETE FROM post_tags WHERE post_id = ?').bind(id),
    ];
    for (const tag of all) {
      stmts.push(db.prepare('INSERT INTO post_tags (post_id, tag) VALUES (?, ?)').bind(id, tag));
    }
    await db.batch(stmts);
  }

  return new Response(JSON.stringify({ id, ok: true }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};

export const DELETE: APIRoute = async ({ params, request, locals }) => {
  const id = params.id;
  if (!id) return new Response('missing id', { status: 400 });

  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB binding', { status: 500 });

  const token = request.headers.get('x-edit-token');
  const user = (locals as any)?.user ?? null;
  const check = await checkOwnership(db, id, user, token);
  if (!check.ok) return new Response(check.msg, { status: check.status });

  await db.prepare('DELETE FROM posts WHERE id = ?').bind(id).run();
  return new Response(JSON.stringify({ id, ok: true }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};

export const GET: APIRoute = async ({ params, locals }) => {
  // Lookup helper for the edit page — returns the row sans edit_token.
  const id = params.id;
  if (!id) return new Response('missing id', { status: 400 });

  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB binding', { status: 500 });

  const row = await db
    .prepare(
      `SELECT id, paper, color, pin, title, body, date_text, where_text, url,
              image, image_position, caption, receipt_vendor, receipt_total, receipt_items_json,
              featured, source, start_at, end_at, all_day, created_by,
              recurrence, recurrence_until
         FROM posts WHERE id = ? AND hidden_at IS NULL`,
    )
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) return new Response('not found', { status: 404 });

  // Include current tags so the composer can repopulate the chip UI on edit.
  const { results: tagRows } = await db
    .prepare('SELECT tag FROM post_tags WHERE post_id = ? ORDER BY rowid')
    .bind(id)
    .all<{ tag: string }>();
  row.tags = tagRows.map((r) => r.tag);

  return new Response(JSON.stringify(row), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
