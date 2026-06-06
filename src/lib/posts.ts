/**
 * Posts query helper.
 *
 * Order of preference:
 *   1. Cloudflare runtime D1 binding (production + `npm run preview`)
 *   2. sample-posts.ts fallback (`npm run dev` without D1, but currently
 *      D1 is wired in dev too via the @astrojs/cloudflare platform proxy)
 */
import { samplePosts, type Post } from '../data/sample-posts.ts';
import type { D1Database } from './d1.ts';

interface PostRow {
  id: string;
  author_id: string | null;
  author_display: string;
  source: string;
  paper: Post['paper'];
  color: string | null;
  pin: Post['pin'];
  title: string;
  body: string | null;
  date_text: string | null;
  where_text: string | null;
  url: string | null;
  image: string | null;
  caption: string | null;
  receipt_vendor: string | null;
  receipt_total: string | null;
  receipt_items_json: string | null;
  posted_at: number;
  hidden_at: number | null;
  month_key: string;
  featured: number;
  feature_locked: number;
  created_by: string | null;
  image_position: string | null;
  start_at: number | null;
  end_at: number | null;
  all_day: number | null;
  author_username: string | null;
  author_display_name: string | null;
  recurrence: string | null;
  recurrence_until: number | null;
}

function rowToPost(r: PostRow): Post {
  return {
    id: r.id,
    paper: r.paper,
    color: r.color ?? undefined,
    pin: r.pin,
    title: r.title,
    body: r.body ?? undefined,
    date: r.date_text ?? undefined,
    where: r.where_text ?? undefined,
    url: r.url ?? undefined,
    image: r.image ?? undefined,
    imagePosition: r.image_position ?? undefined,
    caption: r.caption ?? undefined,
    receiptVendor: r.receipt_vendor ?? undefined,
    receiptTotal: r.receipt_total ?? undefined,
    receiptItems: r.receipt_items_json ? JSON.parse(r.receipt_items_json) : undefined,
    postedAt: new Date(r.posted_at).toISOString(),
    source: r.source,
    featured: !!r.featured,
    featureLocked: !!r.feature_locked,
    createdBy: r.created_by ?? undefined,
    startAt: r.start_at ?? undefined,
    endAt: r.end_at ?? undefined,
    allDay: r.all_day ? true : undefined,
    authorUsername: r.author_username ?? undefined,
    authorDisplay: r.author_display_name ?? undefined,
    recurrence: r.recurrence ?? undefined,
    recurrenceUntil: r.recurrence_until ?? undefined,
  };
}

interface RuntimeEnv { DB?: D1Database }
interface Locals { runtime?: { env?: RuntimeEnv } }

export interface FilterOpts {
  monthKey?: string;        // 'YYYY-MM' archive filter
  source?: string;          // exact source match: 'manual', 'bot:funcheap', 'bot:*', 'seed', etc.
  featuredOnly?: boolean;   // when true, only posts with featured=1 are returned
  /** Keyword query — case-insensitive substring across all text fields. */
  q?: string;
  /** Title-only substring filter (advanced search). */
  qTitle?: string;
  /** Where/location substring filter (advanced search). */
  qWhere?: string;
  /** Date range, ISO YYYY-MM-DD. Applied against posted_at OR start-of-event
   *  parsed from date_text — for v1 we use month_key for coarse filtering. */
  dateFrom?: string;
  dateTo?: string;
  /** Exact paper match (a4, postit, halfsheet, …) */
  paper?: string;
  /** Tag filter — only posts carrying this tag are returned. */
  tag?: string;
  /** Tag intersection — only posts carrying every tag are returned. */
  tagsAll?: string[];
  /** Restrict to a specific board. Defaults to 'public' if omitted.
   *  When set to a non-public slug, includes posts whose board_id matches
   *  AND posts referenced in the board's cross_pins. */
  boardSlug?: string;
  /** Cap rows returned. Without it, /backroom can SSR thousands of cards
   *  into one HTML blob and the page takes 5–10s to ship over mobile. */
  limit?: number;
  /** Board "collection" mode: caller skips month + featured filters and the
   *  results are re-sorted upcoming→past (see compareCollection) instead of by
   *  posted_at. Used by personal/group board pages. */
  collection?: boolean;
}

/** Source-bucket helper for the filter bar. */
export function bucketOf(source: string): 'manual' | 'bot' | 'seed' | 'other' {
  if (source === 'manual') return 'manual';
  if (source === 'seed') return 'seed';
  if (source.startsWith('bot:')) return 'bot';
  return 'other';
}

/** Sort key for a board "collection" view: upcoming events first (soonest
 *  first), then past events (most recent first). Keys on the event start time,
 *  falling back to the posted time when a post has no event date. */
export function compareCollection(
  a: { startAt?: number; postedAt: string },
  b: { startAt?: number; postedAt: string },
  now: number,
): number {
  const ka = a.startAt ?? Date.parse(a.postedAt);
  const kb = b.startAt ?? Date.parse(b.postedAt);
  const aUpcoming = ka >= now;
  const bUpcoming = kb >= now;
  if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
  return aUpcoming ? ka - kb : kb - ka;
}

export async function listPosts(locals: Locals, opts: FilterOpts = {}): Promise<Post[]> {
  const db = locals?.runtime?.env?.DB;
  if (!db) {
    // Sample posts are all considered featured for the dev fallback.
    let posts = samplePosts;
    if (opts.monthKey) posts = posts.filter((p) => p.postedAt.startsWith(opts.monthKey!));
    if (opts.source) posts = posts.filter((p) => matchSource(p.source ?? '', opts.source!));
    if (opts.paper) posts = posts.filter((p) => p.paper === opts.paper);
    if (opts.q) {
      const needle = opts.q.toLowerCase();
      posts = posts.filter((p) =>
        (p.title + ' ' + (p.body ?? '') + ' ' + (p.where ?? '') + ' ' + (p.date ?? ''))
          .toLowerCase().includes(needle));
    }
    return [...posts].sort((a, b) => (a.postedAt < b.postedAt ? 1 : -1));
  }

  // Build SQL piecewise so the active filters compose cleanly. All `posts`
  // columns are aliased through `p.` so the LEFT JOINs below (events for bot
  // timing, users for author display) don't collide on column names.
  const where: string[] = ['p.hidden_at IS NULL'];
  const binds: unknown[] = [];
  const boardSlug = opts.boardSlug ?? 'public';
  if (boardSlug === 'public') {
    where.push('p.board_id = ?');
    binds.push('public');
  } else {
    where.push('(p.board_id = ? OR p.id IN (SELECT post_id FROM cross_pins WHERE board_slug = ?))');
    binds.push(boardSlug, boardSlug);
  }
  if (opts.featuredOnly) where.push('p.featured = 1');
  if (opts.monthKey) { where.push('p.month_key = ?'); binds.push(opts.monthKey); }
  if (opts.source === 'bot') { where.push("p.source LIKE 'bot:%'"); }
  else if (opts.source) { where.push('p.source = ?'); binds.push(opts.source); }
  if (opts.paper) { where.push('p.paper = ?'); binds.push(opts.paper); }
  if (opts.tag) {
    where.push('p.id IN (SELECT post_id FROM post_tags WHERE tag = ?)');
    binds.push(opts.tag);
  }
  if (opts.tagsAll && opts.tagsAll.length) {
    const placeholders = opts.tagsAll.map(() => '?').join(',');
    where.push(
      `p.id IN (SELECT post_id FROM post_tags WHERE tag IN (${placeholders})
                GROUP BY post_id HAVING COUNT(DISTINCT tag) = ?)`,
    );
    binds.push(...opts.tagsAll, opts.tagsAll.length);
  }
  if (opts.q && opts.q.trim()) {
    const needle = `%${opts.q.trim().toLowerCase()}%`;
    where.push(
      '(LOWER(p.title) LIKE ? OR LOWER(COALESCE(p.body, \'\')) LIKE ? OR LOWER(COALESCE(p.where_text, \'\')) LIKE ? OR LOWER(COALESCE(p.date_text, \'\')) LIKE ?)',
    );
    binds.push(needle, needle, needle, needle);
  }
  if (opts.qTitle && opts.qTitle.trim()) {
    where.push('LOWER(p.title) LIKE ?');
    binds.push(`%${opts.qTitle.trim().toLowerCase()}%`);
  }
  if (opts.qWhere && opts.qWhere.trim()) {
    where.push('LOWER(COALESCE(p.where_text, \'\')) LIKE ?');
    binds.push(`%${opts.qWhere.trim().toLowerCase()}%`);
  }
  if (opts.dateFrom && /^\d{4}-\d{2}/.test(opts.dateFrom)) {
    where.push('p.month_key >= ?');
    binds.push(opts.dateFrom.slice(0, 7));
  }
  if (opts.dateTo && /^\d{4}-\d{2}/.test(opts.dateTo)) {
    where.push('p.month_key <= ?');
    binds.push(opts.dateTo.slice(0, 7));
  }

  // LEFT JOIN events for bot timing, LEFT JOIN users for author display.
  // COALESCE collapses (bot events row) ∪ (manual posts row) into one shape.
  const sql = `SELECT p.*,
                      COALESCE(e.start_at, p.start_at) AS start_at,
                      COALESCE(e.end_at,   p.end_at)   AS end_at,
                      COALESCE(e.all_day,  p.all_day)  AS all_day,
                      u.username     AS author_username,
                      u.display_name AS author_display_name
                 FROM posts p
                 LEFT JOIN events e ON e.promoted_post_id = p.id
                 LEFT JOIN users  u ON u.id = p.created_by
                WHERE ${where.join(' AND ')}
                ORDER BY p.posted_at DESC
                ${opts.limit ? `LIMIT ${Math.min(Math.max(opts.limit, 1), 2000)}` : ''}`;
  const stmt = binds.length ? db.prepare(sql).bind(...binds) : db.prepare(sql);
  const { results } = await stmt.all<PostRow>();
  const posts = results.map(rowToPost);
  if (opts.collection) {
    const now = Date.now();
    posts.sort((a, b) => compareCollection(a, b, now));
  }
  if (posts.length === 0) return posts;

  // D1 caps variables per statement at ~100, so chunk the IN list. Earlier
  // versions awaited each chunk serially — at 250 posts that meant ~4
  // sequential D1 round-trips (≈ 0.6-1.5s wasted waiting). Promise.all fires
  // them concurrently so the latency is one round-trip instead of N.
  const ids = posts.map((p) => p.id);
  const CHUNK = 80;
  const tagPromises: Promise<{ results: { post_id: string; tag: string }[] | undefined }>[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const placeholders = chunk.map(() => '?').join(',');
    tagPromises.push(
      db.prepare(`SELECT post_id, tag FROM post_tags WHERE post_id IN (${placeholders}) ORDER BY tag`)
        .bind(...chunk)
        .all<{ post_id: string; tag: string }>(),
    );
  }
  const tagResults = await Promise.all(tagPromises);
  const byPost = new Map<string, string[]>();
  for (const { results: tagRows } of tagResults) {
    for (const r of tagRows ?? []) {
      const arr = byPost.get(r.post_id) ?? [];
      arr.push(r.tag);
      byPost.set(r.post_id, arr);
    }
  }
  for (const p of posts) p.tags = byPost.get(p.id) ?? [];
  return posts;
}

function matchSource(actual: string, filter: string): boolean {
  if (filter === 'bot') return actual.startsWith('bot:');
  return actual === filter;
}

/** Distinct source values present in the DB, for the filter bar. */
export async function listSources(locals: Locals): Promise<string[]> {
  const db = locals?.runtime?.env?.DB;
  if (!db) return [...new Set(samplePosts.map((p) => p.source ?? 'manual'))].sort();
  const { results } = await db
    .prepare(
      'SELECT DISTINCT source FROM posts WHERE hidden_at IS NULL ORDER BY source',
    )
    .all<{ source: string }>();
  return results.map((r) => r.source);
}

/** Lookup a single post by id (for /event/[id].ics). */
export async function getPost(locals: Locals, id: string): Promise<Post | null> {
  const db = locals?.runtime?.env?.DB;
  if (!db) {
    const p = samplePosts.find((p) => p.id === id);
    return p ?? null;
  }
  const row = await db
    .prepare(
      `SELECT p.*,
              COALESCE(e.start_at, p.start_at) AS start_at,
              COALESCE(e.end_at,   p.end_at)   AS end_at,
              COALESCE(e.all_day,  p.all_day)  AS all_day,
              u.username     AS author_username,
              u.display_name AS author_display_name
         FROM posts p
         LEFT JOIN events e ON e.promoted_post_id = p.id
         LEFT JOIN users  u ON u.id = p.created_by
        WHERE p.id = ?`,
    )
    .bind(id)
    .first<PostRow>();
  if (!row) return null;
  const post = rowToPost(row);
  const { results: tagRows } = await db
    .prepare('SELECT tag FROM post_tags WHERE post_id = ? ORDER BY tag')
    .bind(id)
    .all<{ tag: string }>();
  post.tags = tagRows.map((r) => r.tag);
  return post;
}

/** Backwards-compat alias for the old single-arg shape. */
export async function listPostsForMonth(locals: Locals, monthKey?: string): Promise<Post[]> {
  return listPosts(locals, { monthKey });
}

export type { Post };
