/**
 * Continuous-feed listing helper (Phase 9). Replaces the per-month curated
 * board on `/` with a chronological flow.
 *
 *   upcoming: events from today forward (oldest at top, scroll down for newer).
 *             Manual posts hang on for `MANUAL_GRACE_DAYS` past their date so a
 *             concert photo posted yesterday doesn't disappear overnight.
 *   past:     everything older than the upcoming cutoff. Most-recent-past at
 *             top, scroll down for older. Cursor-paginated via `before`.
 *
 * Effective date is COALESCE(events.start_at, posts.start_at, posts.posted_at).
 * Bot posts use the events table; manual posts use posts.start_at when set,
 * else fall back to posted_at.
 */
import { samplePosts, type Post } from '../data/sample-posts.ts';
import type { D1Database } from './d1.ts';
import { utcMsToPtDate, ptToUtcMs } from './tz.ts';
import { nextOccurrenceMs } from './recurrence.ts';

const MANUAL_GRACE_DAYS = 7;
const MS_PER_DAY = 86_400_000;

interface PostRow {
  id: string;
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
  effective_at: number;
  author_username: string | null;
  author_display_name: string | null;
  recurrence: string | null;
  recurrence_until: number | null;
  next_occurrence_at: number | null;
  sort_at: number;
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

export type FeedDirection = 'upcoming' | 'past';

export interface FeedOpts {
  direction: FeedDirection;
  /** Cursor: ms unix-time. For 'upcoming', returns rows with effective_at > after.
   *  For 'past', returns rows with effective_at < before. */
  after?: number;
  before?: number;
  limit?: number;
  /** Defaults to 'public'. */
  boardSlug?: string;
  /** Curated board mode: only featured=1 rows. Defaults to true. */
  featuredOnly?: boolean;
  /** Source filter (chip-driven). 'manual' = manual posts, 'bot' = any bot
   *  subsource, or an exact source string like 'bot:funcheap'. */
  source?: string;
  /** Free-text search across title/body/where/date_text. */
  q?: string;
  /** Title-only substring search (advanced). */
  qTitle?: string;
  /** Where/location substring search (advanced). */
  qWhere?: string;
  /** Exact paper match. */
  paper?: string;
  /** Tag-intersection (post must carry every tag). */
  tagsAll?: string[];
}

export interface FeedResult {
  posts: Post[];
  /** Next cursor for "older" / "newer" pagination. null when no more. */
  nextCursor: number | null;
  /** ms epoch of the "today" boundary used by this query (midnight PT). */
  todayMs: number;
}

/** Midnight Pacific Time for the current calendar day, as UTC ms. */
export function todayPtMs(now = Date.now()): number {
  const ptDate = utcMsToPtDate(now);                 // "YYYY-MM-DD"
  const ms = ptToUtcMs(ptDate, '00:00');
  return ms ?? now;
}

/**
 * Clamp a requested feed query down to the public wall: upcoming + featured
 * only, no search / discover / past params. The public `/api/feed` honours
 * search and `direction=past` for signed-in users, but for anonymous callers
 * those bypass `featuredOnly` and would expose the full corpus (every bot/
 * backroom post + author identities). Keep the upcoming pagination cursor so
 * the public wall can still scroll.
 */
export function anonFeedOpts(opts: FeedOpts): FeedOpts {
  return {
    direction: 'upcoming',
    featuredOnly: true,
    after: opts.after,
    limit: opts.limit,
  };
}

/** Drop author identity from a feed row — anonymous callers never see who posted. */
export function stripAuthor(p: Post): Post {
  const { authorUsername: _u, authorDisplay: _d, ...rest } = p;
  return rest;
}

export async function listFeed(locals: Locals, opts: FeedOpts): Promise<FeedResult> {
  const db = locals?.runtime?.env?.DB;
  const todayMs = todayPtMs();
  const graceMs = MANUAL_GRACE_DAYS * MS_PER_DAY;
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);
  const featuredOnly = opts.featuredOnly !== false;
  const boardSlug = opts.boardSlug ?? 'public';

  if (!db) {
    // Dev fallback against the sample posts. Treat samples as featured, manual.
    const effective = (p: Post) => p.startAt ?? new Date(p.postedAt).getTime();
    const isBot = (p: Post) => (p.source ?? '').startsWith('bot:');
    const cutoffFor = (p: Post) => isBot(p) ? todayMs : todayMs - graceMs;
    // Mirror the SQL sort key: recurring posts sort on their next occurrence.
    const sortKey = (p: Post) =>
      opts.direction === 'upcoming' && p.recurrence
        ? nextOccurrenceMs(effective(p), p.recurrence, todayMs)
        : effective(p);
    let filtered = samplePosts.filter((p) =>
      opts.direction === 'upcoming'
        ? effective(p) >= cutoffFor(p)
        : effective(p) < cutoffFor(p),
    );
    if (opts.source === 'bot') filtered = filtered.filter((p) => (p.source ?? '').startsWith('bot:'));
    else if (opts.source) filtered = filtered.filter((p) => (p.source ?? '') === opts.source);
    filtered.sort((a, b) =>
      opts.direction === 'upcoming' ? sortKey(a) - sortKey(b) : sortKey(b) - sortKey(a),
    );
    if (opts.direction === 'upcoming' && opts.after != null) {
      filtered = filtered.filter((p) => sortKey(p) > opts.after!);
    }
    if (opts.direction === 'past' && opts.before != null) {
      filtered = filtered.filter((p) => sortKey(p) < opts.before!);
    }
    const page = filtered.slice(0, limit);
    const nextCursor = filtered.length > limit ? sortKey(page[page.length - 1]) : null;
    return { posts: page, nextCursor, todayMs };
  }

  // The cutoff is per-row: bot posts disappear once their date passes; manual
  // posts hang on for MANUAL_GRACE_DAYS so a photo from yesterday's show is
  // still up tomorrow. Encoded as a CASE expression directly in the WHERE.
  // posts.effective_at is denormalized at write time (migration 0017) so we
  // can index it and avoid the LEFT-JOIN-plus-COALESCE-in-WHERE pattern that
  // was forcing D1 into a full table scan (5+ s per page hit).
  const effExpr = 'p.effective_at';
  // Upcoming sort/cursor key: recurring posts carry a `next_occurrence_at`
  // rolled forward by the cron (migration 0021), so they sort on their real
  // next date instead of their past anchor and stop pinning to the top of the
  // oldest-first feed. Non-recurring rows fall back to effective_at. The cutoff
  // / past logic still keys off effective_at (the anchor).
  const sortExpr = `COALESCE(p.next_occurrence_at, ${effExpr})`;
  // Two cutoffs as inline numeric literals — no SQL-injection surface since
  // they're computed from Date.now() / a fixed grace constant.
  const botCutoff = todayMs;
  const manualCutoff = todayMs - graceMs;
  const cutoffExpr = `CASE WHEN p.source LIKE 'bot:%' THEN ${botCutoff} ELSE ${manualCutoff} END`;

  const where: string[] = ['p.hidden_at IS NULL'];
  const binds: unknown[] = [];
  if (boardSlug === 'public') {
    where.push('p.board_id = ?');
    binds.push('public');
  } else {
    where.push('(p.board_id = ? OR p.id IN (SELECT post_id FROM cross_pins WHERE board_slug = ?))');
    binds.push(boardSlug, boardSlug);
  }
  if (featuredOnly) where.push('p.featured = 1');
  if (opts.source) {
    if (opts.source === 'bot') {
      where.push("p.source LIKE 'bot:%'");
    } else {
      where.push('p.source = ?');
      binds.push(opts.source);
    }
  }
  if (opts.paper) { where.push('p.paper = ?'); binds.push(opts.paper); }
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
  if (opts.tagsAll && opts.tagsAll.length) {
    const placeholders = opts.tagsAll.map(() => '?').join(',');
    where.push(
      `p.id IN (SELECT post_id FROM post_tags WHERE tag IN (${placeholders})
                GROUP BY post_id HAVING COUNT(DISTINCT tag) = ?)`,
    );
    binds.push(...opts.tagsAll, opts.tagsAll.length);
  }

  if (opts.direction === 'upcoming') {
    // Normal posts pass the cutoff. Recurring posts ALWAYS appear in upcoming
    // (until their `recurrence_until`, if set) because their next occurrence
    // is presumed soon — sorting them by effective_at would otherwise drop
    // weekly markets into "past" the day after each occurrence.
    // Multi-day events: keep them in upcoming until their end_at passes, so a
    // 3-day festival stays on the wall for all three days even though
    // effective_at points at day 1. end_at lives on events (bot) or posts
    // (manual); use the existing LEFT JOIN's COALESCE.
    where.push(`(${effExpr} >= ${cutoffExpr} OR COALESCE(e.end_at, p.end_at) >= ${botCutoff} OR (p.recurrence IS NOT NULL AND (p.recurrence_until IS NULL OR p.recurrence_until >= ${botCutoff})))`);
    if (opts.after != null) {
      where.push(`${sortExpr} > ?`);
      binds.push(opts.after);
    }
  } else {
    // Past view excludes still-recurring and still-ongoing multi-day posts.
    where.push(`${effExpr} < ${cutoffExpr}`);
    where.push(`(COALESCE(e.end_at, p.end_at) IS NULL OR COALESCE(e.end_at, p.end_at) < ${botCutoff})`);
    where.push('(p.recurrence IS NULL OR (p.recurrence_until IS NOT NULL AND p.recurrence_until < ' + botCutoff + '))');
    if (opts.before != null) {
      where.push(`${effExpr} < ?`);
      binds.push(opts.before);
    }
  }

  const order = opts.direction === 'upcoming'
    ? `${sortExpr} ASC, p.id ASC`
    : `${effExpr} DESC, p.id DESC`;

  // Fetch limit+1 to know whether a next page exists.
  binds.push(limit + 1);

  const sql = `SELECT p.*,
                      COALESCE(e.start_at, p.start_at) AS start_at,
                      COALESCE(e.end_at,   p.end_at)   AS end_at,
                      COALESCE(e.all_day,  p.all_day)  AS all_day,
                      ${effExpr} AS effective_at,
                      ${sortExpr} AS sort_at,
                      u.username     AS author_username,
                      u.display_name AS author_display_name
                 FROM posts p
                 LEFT JOIN events e ON e.promoted_post_id = p.id
                 LEFT JOIN users  u ON u.id = p.created_by
                WHERE ${where.join(' AND ')}
                ORDER BY ${order}
                LIMIT ?`;

  const { results } = await db.prepare(sql).bind(...binds).all<PostRow>();
  const rows = results ?? [];
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const posts = page.map(rowToPost);
  // Recurring upcoming cards display their *next* occurrence, not the original
  // (past) anchor — otherwise a weekly event sorted into June still reads "May"
  // on its details. Roll start/end forward by the same key we sort on, keeping
  // the original duration. PERMANENT cards have no concrete date to roll.
  if (opts.direction === 'upcoming') {
    for (let i = 0; i < posts.length; i++) {
      const r = page[i];
      if (r.recurrence && r.recurrence !== 'PERMANENT' && r.next_occurrence_at && r.start_at != null) {
        const duration = (r.end_at ?? r.start_at) - r.start_at;
        posts[i].startAt = r.next_occurrence_at;
        posts[i].endAt = r.end_at != null ? r.next_occurrence_at + duration : undefined;
      }
    }
  }
  const nextCursor = hasMore
    ? (opts.direction === 'upcoming' ? page[page.length - 1].sort_at : page[page.length - 1].effective_at)
    : null;

  // Hydrate tags concurrently — same chunked IN trick as listPosts but fired
  // in parallel via Promise.all so the latency is one D1 round-trip instead
  // of N (matters once a page hits 100+ cards).
  if (posts.length > 0) {
    const ids = posts.map((p) => p.id);
    const CHUNK = 80;
    const tagPromises: Promise<{ results: { post_id: string; tag: string }[] | undefined }>[] = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      const placeholders = chunk.map(() => '?').join(',');
      tagPromises.push(
        db.prepare(`SELECT post_id, tag FROM post_tags WHERE post_id IN (${placeholders}) ORDER BY post_id, rowid`)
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
  }

  return { posts, nextCursor, todayMs };
}

// Single-post fetch for the shareable /p/<id> page. Reuses the listFeed column
// shape so the card renders identically (tags, image, rolled recurring dates).
// Returns null when the id is unknown. No featured/board filter — the caller
// (share page) decides visibility via lib/share.ts.
export async function getPostById(locals: Locals, id: string): Promise<Post | null> {
  const db = locals?.runtime?.env?.DB;
  if (!db) {
    return samplePosts.find((p) => p.id === id) ?? null;
  }
  const sql = `SELECT p.*,
                      COALESCE(e.start_at, p.start_at) AS start_at,
                      COALESCE(e.end_at,   p.end_at)   AS end_at,
                      COALESCE(e.all_day,  p.all_day)  AS all_day,
                      p.effective_at AS effective_at,
                      COALESCE(p.next_occurrence_at, p.effective_at) AS sort_at,
                      u.username     AS author_username,
                      u.display_name AS author_display_name
                 FROM posts p
                 LEFT JOIN events e ON e.promoted_post_id = p.id
                 LEFT JOIN users  u ON u.id = p.created_by
                WHERE p.id = ? AND p.hidden_at IS NULL
                LIMIT 1`;
  const { results } = await db.prepare(sql).bind(id).all<PostRow>();
  const r = (results ?? [])[0];
  if (!r) return null;
  const post = rowToPost(r);
  // Roll a recurring card's displayed dates forward, same as upcoming feed.
  if (r.recurrence && r.recurrence !== 'PERMANENT' && r.next_occurrence_at && r.start_at != null) {
    const duration = (r.end_at ?? r.start_at) - r.start_at;
    post.startAt = r.next_occurrence_at;
    post.endAt = r.end_at != null ? r.next_occurrence_at + duration : undefined;
  }
  const { results: tagRows } = await db
    .prepare(`SELECT tag FROM post_tags WHERE post_id = ? ORDER BY rowid`)
    .bind(id)
    .all<{ tag: string }>();
  post.tags = (tagRows ?? []).map((t) => t.tag);
  return post;
}
