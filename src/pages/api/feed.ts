/**
 * GET /api/feed
 *   ?direction=upcoming|past
 *   ?after=<ms>   (upcoming pagination cursor — return rows with eff_at > after)
 *   ?before=<ms>  (past pagination cursor — return rows with eff_at < before)
 *   ?limit=<n>    (default 30, max 80)
 *
 * Returns { posts: Post[], nextCursor: number | null }. Powers infinite-scroll
 * on `/` so we don't dump hundreds of cards into the initial HTML.
 *
 * Same auth posture as `/`: this is reachable without a session (it backs the
 * public wall). When that changes, gate via middleware.
 */
import type { APIRoute } from 'astro';
import { listFeed, anonFeedOpts, stripAuthor, type FeedDirection, type FeedOpts } from '../../lib/feed.ts';

export const prerender = false;

const MAX_LIMIT = 80;
const DEFAULT_LIMIT = 30;

function parseIntParam(raw: string | null, fallback: number, max?: number): number {
  if (!raw || !/^\d+$/.test(raw)) return fallback;
  const n = +raw;
  return max != null ? Math.min(n, max) : n;
}

export const GET: APIRoute = async (ctx) => {
  const url = new URL(ctx.request.url);
  const direction: FeedDirection =
    url.searchParams.get('direction') === 'past' ? 'past' : 'upcoming';
  const after = url.searchParams.get('after');
  const before = url.searchParams.get('before');
  const limit = parseIntParam(url.searchParams.get('limit'), DEFAULT_LIMIT, MAX_LIMIT);

  const source = url.searchParams.get('source') || undefined;
  const q = url.searchParams.get('q') || undefined;
  const qTitle = url.searchParams.get('qTitle') || undefined;
  const qWhere = url.searchParams.get('qWhere') || undefined;
  const paper = url.searchParams.get('paper') || undefined;
  const tagRaw = url.searchParams.get('tag') || '';
  const tagsAll = tagRaw.split(/[+,\s]+/).map((s) => s.toLowerCase().replace(/[^a-z0-9-]/g, '')).filter(Boolean);
  const isSearching = !!(q || qTitle || qWhere || paper || tagsAll.length);

  // `/api/feed` is reachable without a session (it backs the public wall). For
  // signed-in users it honours search + past + source. For anonymous callers
  // those params bypass featuredOnly and would leak the full corpus + author
  // identities, so clamp them to the public wall (upcoming + featured only).
  const authed = !!ctx.locals.user;
  let feedOpts: FeedOpts = {
    direction,
    after: direction === 'upcoming' && after && /^\d+$/.test(after) ? +after : undefined,
    before: direction === 'past' && before && /^\d+$/.test(before) ? +before : undefined,
    limit,
    featuredOnly: direction === 'upcoming' && !isSearching,
    source,
    q, qTitle, qWhere, paper,
    tagsAll: tagsAll.length ? tagsAll : undefined,
  };
  if (!authed) feedOpts = anonFeedOpts(feedOpts);

  const { posts, nextCursor, todayMs } = await listFeed(ctx.locals, feedOpts);
  const safePosts = authed ? posts : posts.map(stripAuthor);

  return new Response(JSON.stringify({ posts: safePosts, nextCursor, todayMs }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, max-age=30',
    },
  });
};
