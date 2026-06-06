/**
 * Bot runner: fetch enabled sources → upsert events → promote unpromoted to posts.
 *
 * Called from the `/api/ingest` endpoint (curl-able locally with INGEST_SECRET,
 * Cron-triggered in production).
 *
 * **Subrequest budget**: Cloudflare Workers caps total subrequests per Worker
 * invocation (50 on free, 1000 on paid). Each D1 query is one subrequest. With
 * 5 sources × ~200 events × ~3 writes/event we'd blow past both caps quickly.
 * Everything heavy goes through `db.batch([...])` which bundles many prepared
 * statements into a single subrequest.
 */

import type { D1Database } from '../lib/d1.ts';
import type { RawEvent, Source } from './types.ts';
import { formatDate, sha1Hex } from './util.ts';
import { nextOccurrenceMs } from '../lib/recurrence.ts';
import { fetchOgImage } from '../lib/og.ts';
import { cacheRemoteImage } from '../lib/poster.ts';
import type { R2Bucket } from '../lib/r2.ts';
import { funcheap } from './sources/funcheap.ts';
import { datasfPermits } from './sources/datasf-permits.ts';
import { our415 } from './sources/our415.ts';
import { nineteenHz } from './sources/nineteenhz.ts';
import { personalIcsFactory } from './sources/personal-ics.ts';
import { seatgeekFactory } from './sources/seatgeek.ts';
import { sfTentpole } from './sources/sf-tentpole.ts';
import { extractTags } from '../lib/tags.ts';
import { styleFor } from './classify.ts';

/** Build the registry. Sources that read env config are factories. */
export function buildSources(env?: Record<string, string | undefined>): Source[] {
  return [
    sfTentpole,
    funcheap,
    datasfPermits,
    our415,
    nineteenHz,
    personalIcsFactory(env),
    seatgeekFactory(env),
  ];
}

export const SOURCES = buildSources();

export interface IngestResult {
  source: string;
  fetched: number;
  inserted: number;
  promoted: number;
  error?: string;
  ms: number;
}

export async function runIngestion(
  db: D1Database,
  env?: Record<string, string | undefined>,
): Promise<IngestResult[]> {
  const sources = buildSources(env);
  // The R2 IMAGES binding rides on the same runtime env as the string vars.
  const bucket = (env as { pinboard_images?: R2Bucket } | undefined)?.pinboard_images;
  const results: IngestResult[] = [];
  for (const source of sources.filter((s) => s.enabled)) {
    results.push(await runOne(db, source, bucket));
  }
  await refreshRecurringSortKeys(db);
  await enrichMissingImages(db, bucket);
  return results;
}

/**
 * Attach poster images to featured bot cards that don't have one yet, by
 * scraping each event page for an og:image and caching it into R2 (same path
 * as freshly-promoted events). Capped per run; the image_checked flag means a
 * page is only scraped once even if it has no usable image. No-op without R2.
 */
async function enrichMissingImages(db: D1Database, bucket?: R2Bucket, limit = 50): Promise<void> {
  if (!bucket) return;
  const { results } = await db
    .prepare(
      `SELECT id, url FROM posts
        WHERE featured = 1 AND source LIKE 'bot:%' AND image_checked = 0
          AND url IS NOT NULL AND url != '' AND (image IS NULL OR image = '')
        LIMIT ?`,
    )
    .bind(limit)
    .all<{ id: string; url: string }>();
  for (const r of results ?? []) {
    const og = await fetchOgImage(r.url);
    const image = og ? await cacheRemoteImage(bucket, r.id, og) : null;
    if (image) {
      await db.prepare('UPDATE posts SET image = ?, image_checked = 1 WHERE id = ?').bind(image, r.id).run();
    } else {
      await db.prepare('UPDATE posts SET image_checked = 1 WHERE id = ?').bind(r.id).run();
    }
  }
}

/**
 * Roll every recurring post's `next_occurrence_at` forward to its next
 * occurrence on/after today (calendar math SQLite can't do), so the upcoming
 * feed sorts them on their real next date instead of their original anchor.
 * Authoritative source for the column: also clears keys left on posts whose
 * recurrence was removed. Touches a handful of rows, so one batch is plenty.
 */
export async function refreshRecurringSortKeys(db: D1Database, now = Date.now()): Promise<void> {
  await db
    .prepare('UPDATE posts SET next_occurrence_at = NULL WHERE recurrence IS NULL AND next_occurrence_at IS NOT NULL')
    .run();
  const { results } = await db
    .prepare('SELECT id, effective_at, recurrence FROM posts WHERE recurrence IS NOT NULL')
    .all<{ id: string; effective_at: number; recurrence: string }>();
  const rows = results ?? [];
  if (!rows.length) return;
  await db.batch(
    rows.map((r) =>
      db
        .prepare('UPDATE posts SET next_occurrence_at = ? WHERE id = ?')
        .bind(nextOccurrenceMs(r.effective_at, r.recurrence, now), r.id),
    ),
  );
}

async function runOne(db: D1Database, source: Source, bucket?: R2Bucket): Promise<IngestResult> {
  const startedAt = Date.now();
  const runStart = await db
    .prepare(
      'INSERT INTO bot_runs (started_at, source, fetched, inserted, promoted) VALUES (?, ?, 0, 0, 0) RETURNING id',
    )
    .bind(startedAt, source.id)
    .first<{ id: number }>();
  const runId = runStart?.id;

  let fetched = 0;
  let inserted = 0;
  let promoted = 0;
  let error: string | undefined;

  try {
    const events = await source.fetch();
    fetched = events.length;
    inserted = await batchUpsertEvents(db, source, events);
    promoted = await batchPromote(db, source, bucket);
    // Sources that don't ship their own autoFeature hook get a quality-score
    // pass that pins one top-scoring post per (paper, month) bucket. Skips
    // anything already featured or feature_locked. The SF tentpole source
    // handles its own pinning, so we don't double-tap.
    if (!source.autoFeature) {
      await autoFeatureHeuristic(db, source.id);
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  const finishedAt = Date.now();
  if (runId !== undefined) {
    await db
      .prepare(
        'UPDATE bot_runs SET finished_at = ?, fetched = ?, inserted = ?, promoted = ?, error = ? WHERE id = ?',
      )
      .bind(finishedAt, fetched, inserted, promoted, error ?? null, runId)
      .run();
  }

  return { source: source.id, fetched, inserted, promoted, error, ms: finishedAt - startedAt };
}

/** Insert all events for a source in ONE batched D1 call. `INSERT OR IGNORE`
 *  handles existing rows (UNIQUE on source+external_id). The returned count
 *  is the number of new rows actually inserted. */
async function batchUpsertEvents(
  db: D1Database,
  source: Source,
  events: RawEvent[],
): Promise<number> {
  if (events.length === 0) return 0;
  const now = Date.now();
  const stmts = events.map((e) => {
    const id = `${source.id}:${e.externalId}`;
    const topics = JSON.stringify([...new Set([...source.topics, ...(e.topics ?? [])])]);
    const raw = e.raw === undefined ? null : JSON.stringify(e.raw);
    return db
      .prepare(
        `INSERT OR IGNORE INTO events
          (id, source, external_id, title, description, url, start_at, end_at, where_text, topics_json, raw_json, ingested_at, all_day, image)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        source.id,
        e.externalId,
        e.title,
        e.description ?? null,
        e.url ?? null,
        e.startAt ?? null,
        e.endAt ?? null,
        e.where ?? null,
        topics,
        raw,
        now,
        e.allDay ? 1 : 0,
        e.image ?? null,
      );
  });
  const results = await db.batch(stmts);
  return results.reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
}

/** Promote unpromoted events into posts (featured=0). All writes go in ONE
 *  batched D1 call — each event contributes an INSERT into `posts` and an
 *  UPDATE on `events.promoted_post_id`. INSERT OR IGNORE keeps the operation
 *  idempotent. */
async function batchPromote(db: D1Database, source: Source, bucket?: R2Bucket): Promise<number> {
  const { results: events } = await db
    .prepare(
      `SELECT * FROM events
        WHERE source = ? AND promoted_post_id IS NULL
        ORDER BY start_at ASC`,
    )
    .bind(source.id)
    .all<{
      id: string;
      external_id: string;
      title: string;
      description: string | null;
      url: string | null;
      start_at: number | null;
      where_text: string | null;
      topics_json: string | null;
      image: string | null;
    }>();

  if (events.length === 0) return 0;

  const now = Date.now();
  const stmts: ReturnType<D1Database['prepare']>[] = [];
  const postInsertIndices: number[] = [];
  // Scraping og:image means an extra page fetch per image-less event — cap it
  // so a large promote backlog can't blow the Workers subrequest budget.
  let ogFetches = 0;
  const MAX_OG_FETCHES = 30;

  for (const ev of events) {
    const postId = `bot-${source.id}-${(await sha1Hex(ev.id)).slice(0, 12)}`;
    const monthKey = monthKeyOf(ev.start_at ?? now);
    const dateText = ev.start_at ? formatDate(ev.start_at) : null;
    const style = styleFor(ev, source.defaults);
    const autoFeatured = source.autoFeature?.({
      externalId: ev.external_id,
      title: ev.title,
      description: ev.description ?? undefined,
      url: ev.url ?? undefined,
      startAt: ev.start_at ?? undefined,
      where: ev.where_text ?? undefined,
    }) ? 1 : 0;

    // Poster image: native source image, else og:image from the event page.
    // In prod we cache into R2 and serve from /i/ (null = no image on failure);
    // with no bucket (dev) we hotlink the source URL so it still previews.
    let posterUrl = ev.image ?? null;
    if (!posterUrl && ev.url && ogFetches < MAX_OG_FETCHES) {
      ogFetches++;
      posterUrl = (await fetchOgImage(ev.url)) ?? null;
    }
    let image: string | null = null;
    if (posterUrl) image = bucket ? await cacheRemoteImage(bucket, postId, posterUrl) : posterUrl;

    postInsertIndices.push(stmts.length);
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO posts
             (id, author_id, author_display, source,
              paper, color, pin,
              title, body, date_text, where_text, url, image,
              posted_at, month_key, featured, effective_at)
           VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          postId,
          'bot',
          `bot:${source.id}`,
          style.paper,
          style.color ?? null,
          style.pin,
          ev.title,
          ev.description,
          dateText,
          ev.where_text,
          ev.url,
          image,
          now,
          monthKey,
          autoFeatured,
          ev.start_at ?? now,
        ),
    );
    stmts.push(
      db
        .prepare('UPDATE events SET promoted_post_id = ? WHERE id = ?')
        .bind(postId, ev.id),
    );
    // Tags derived from title + description + where text. INSERT OR IGNORE
    // keeps re-ingest idempotent. Topics declared by the source (e.g.
    // tentpole tags like 'mission', 'pride') are merged in via the events.
    // topics_json field is in the events row but we re-derive here from text
    // for consistency with manual posts.
    const tagText = `${ev.title} ${ev.description ?? ''} ${ev.where_text ?? ''}`;
    const tags = new Set(extractTags(tagText));
    // Carry through any source-declared "demoted" topics (e.g. SeatGeek tags
    // comedy events) so the auto-feature heuristic can keep them off the wall.
    for (const topic of parseTopics(ev.topics_json)) {
      if (DEMOTED_TAGS.has(topic)) tags.add(topic);
    }
    for (const tag of tags) {
      stmts.push(
        db.prepare('INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (?, ?)')
          .bind(postId, tag),
      );
    }
  }

  const results = await db.batch(stmts);
  // Count successful post inserts only. UPDATE rows + tag inserts are
  // best-effort — IGNORE'd post inserts mean the event was already promoted
  // in an earlier run and the follow-up statements are no-ops.
  let promoted = 0;
  for (const idx of postInsertIndices) {
    if ((results[idx]?.meta?.changes ?? 0) > 0) promoted++;
  }
  return promoted;
}

function monthKeyOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Quality-score auto-feature for sources without an explicit autoFeature hook.
 *
 * Compute the *desired* set of featured post ids from scratch each run, then
 * reconcile. A late-arriving higher-scoring post bumps a lower-scoring earlier
 * pick — but feature_locked = 1 (user explicitly pinned/unpinned) always wins.
 *
 * Per bucket (source, paper, month):
 *   - if any post has feature_locked=1 AND featured=1, leave bucket alone
 *   - else the highest-scoring unlocked post with score >= 3 is the winner
 *
 * Per (source, month): keep at most FEATURE_CAP_PER_MONTH bucket-winners,
 * ranked by score (not insertion order).
 *
 * Score:
 *   url present + where_text present + date_text present + body > 60 chars
 *   + tiebreaker: more recent posted_at, then smaller id
 */
const FEATURE_CAP_PER_MONTH = 3;
const MIN_SCORE = 3;

// Tags whose posts the quality heuristic never auto-features — low-signal
// categories that should only reach the wall when a human explicitly pins
// them. Tagged at promote time from source-declared topics (see batchPromote).
const DEMOTED_TAGS = new Set(['comedy']);

function parseTopics(json: string | null): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

async function autoFeatureHeuristic(db: D1Database, sourceId: string): Promise<number> {
  const source = `bot:${sourceId}`;

  // Demoted-tag posts are never eligible to win a bucket (numbered binds ?2…).
  const demoted = [...DEMOTED_TAGS];
  const demotedExclusion = demoted.length
    ? `AND s.id NOT IN (SELECT post_id FROM post_tags WHERE tag IN (${demoted.map((_, i) => `?${i + 2}`).join(', ')}))`
    : '';

  // 1. Compute the desired winner ids.
  const winnersSql = `
    WITH scored AS (
      SELECT id, paper, month_key, posted_at,
             featured, feature_locked,
             (CASE WHEN url IS NOT NULL AND url != '' THEN 1 ELSE 0 END
            + CASE WHEN where_text IS NOT NULL AND where_text != '' THEN 1 ELSE 0 END
            + CASE WHEN date_text IS NOT NULL AND date_text != '' THEN 1 ELSE 0 END
            + CASE WHEN LENGTH(COALESCE(body, '')) > 60 THEN 1 ELSE 0 END) AS score
        FROM posts
       WHERE source = ?1 AND hidden_at IS NULL
    ),
    locked_buckets AS (
      SELECT DISTINCT paper, month_key
        FROM scored
       WHERE feature_locked = 1 AND featured = 1
    ),
    bucket_best AS (
      SELECT s.id, s.paper, s.month_key, s.score,
             ROW_NUMBER() OVER (PARTITION BY s.paper, s.month_key
                                ORDER BY s.score DESC, s.posted_at DESC, s.id ASC) AS rn
        FROM scored s
        LEFT JOIN locked_buckets lb
          ON lb.paper = s.paper AND lb.month_key = s.month_key
       WHERE s.feature_locked = 0 AND s.score >= ${MIN_SCORE} AND lb.paper IS NULL
         ${demotedExclusion}
    ),
    bucket_winners AS (
      SELECT id, paper, month_key, score FROM bucket_best WHERE rn = 1
    ),
    capped AS (
      SELECT id,
             ROW_NUMBER() OVER (PARTITION BY month_key
                                ORDER BY score DESC, id ASC) AS rn_month
        FROM bucket_winners
    )
    SELECT id FROM capped WHERE rn_month <= ${FEATURE_CAP_PER_MONTH}
  `;
  const { results } = await db.prepare(winnersSql).bind(source, ...demoted).all<{ id: string }>();
  const desired = new Set((results ?? []).map((r) => r.id));

  // 2. Reconcile in two batched updates:
  //    a) unfeature anything currently featured-and-unlocked that ISN'T desired
  //    b) feature anything currently unfeatured-and-unlocked that IS desired
  // feature_locked posts are never touched.
  let changed = 0;

  const downgradeRows = await db.prepare(
    `SELECT id FROM posts
      WHERE source = ?1 AND hidden_at IS NULL
        AND featured = 1 AND feature_locked = 0`,
  ).bind(source).all<{ id: string }>();
  const toDowngrade = (downgradeRows.results ?? []).map((r) => r.id).filter((id) => !desired.has(id));

  const upgradeRows = await db.prepare(
    `SELECT id FROM posts
      WHERE source = ?1 AND hidden_at IS NULL
        AND featured = 0 AND feature_locked = 0`,
  ).bind(source).all<{ id: string }>();
  const toUpgrade = (upgradeRows.results ?? []).map((r) => r.id).filter((id) => desired.has(id));

  // D1 IN-list cap (see CLAUDE.md): chunk at 80.
  const chunk = <T>(arr: T[], n: number): T[][] =>
    Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

  const stmts: ReturnType<D1Database['prepare']>[] = [];
  for (const ids of chunk(toDowngrade, 80)) {
    const ph = ids.map(() => '?').join(',');
    stmts.push(db.prepare(`UPDATE posts SET featured = 0 WHERE id IN (${ph})`).bind(...ids));
  }
  for (const ids of chunk(toUpgrade, 80)) {
    const ph = ids.map(() => '?').join(',');
    stmts.push(db.prepare(`UPDATE posts SET featured = 1 WHERE id IN (${ph})`).bind(...ids));
  }
  if (stmts.length) {
    const out = await db.batch(stmts);
    changed = out.reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
  }
  return changed;
}
