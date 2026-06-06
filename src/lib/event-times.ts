/**
 * Event-timing lookups. Bot posts get their timing from the `events` table
 * (filled in by ingest). Manual posts now carry timing directly on the post
 * (`posts.start_at` / `end_at` / `all_day`), so the ICS feed has to read
 * from both shapes.
 */
import type { D1Database } from './d1.ts';

export interface UpcomingEvent {
  id: string;
  title: string;
  description: string | null;
  url: string | null;
  where_text: string | null;
  start_at: number;
  end_at: number | null;
  all_day: number;
}

/**
 * One row's worth of "what's on this card and when" for ICS rendering.
 * Returns null when the card has no usable timing.
 */
export async function eventForPost(
  db: D1Database,
  postId: string,
): Promise<{ startMs?: number; endMs?: number; where?: string; description?: string; url?: string; allDay?: boolean } | null> {
  // Manual post timing first — overrides events table when both exist.
  const post = await db
    .prepare(
      `SELECT start_at, end_at, all_day, where_text, body, url
         FROM posts WHERE id = ? AND hidden_at IS NULL`,
    )
    .bind(postId)
    .first<{
      start_at: number | null; end_at: number | null; all_day: number;
      where_text: string | null; body: string | null; url: string | null;
    }>();
  if (post?.start_at) {
    return {
      startMs: post.start_at,
      endMs: post.end_at ?? undefined,
      where: post.where_text ?? undefined,
      description: post.body ?? undefined,
      url: post.url ?? undefined,
      allDay: !!post.all_day,
    };
  }

  const row = await db
    .prepare(
      `SELECT start_at, end_at, where_text, description, url, all_day
         FROM events WHERE promoted_post_id = ? LIMIT 1`,
    )
    .bind(postId)
    .first<{ start_at: number | null; end_at: number | null; where_text: string | null; description: string | null; url: string | null; all_day: number | null }>();
  if (!row) return null;
  return {
    startMs: row.start_at ?? undefined,
    endMs: row.end_at ?? undefined,
    where: row.where_text ?? undefined,
    description: row.description ?? undefined,
    url: row.url ?? undefined,
    allDay: !!row.all_day,
  };
}

/**
 * Subset of upcoming events for a specific user: things they've RSVPed to,
 * plus anything cross-pinned to their personal board. Returns null when the
 * user has no signals at all — caller can fall back to the firehose.
 */
export async function upcomingEventsForUser(
  db: D1Database,
  userId: string,
  username: string | null,
  limit = 500,
): Promise<UpcomingEvent[] | null> {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const personalSlug = username ?? '__none__';
  const { results } = await db
    .prepare(
      `WITH unified AS (
         SELECT p.id AS id, p.title AS title,
                COALESCE(e.description, p.body) AS description,
                COALESCE(e.url, p.url) AS url,
                COALESCE(e.where_text, p.where_text) AS where_text,
                COALESCE(e.start_at, p.start_at) AS start_at,
                COALESCE(e.end_at, p.end_at) AS end_at,
                COALESCE(e.all_day, p.all_day) AS all_day
           FROM posts p
           LEFT JOIN events e ON e.promoted_post_id = p.id
          WHERE p.hidden_at IS NULL
            AND COALESCE(e.start_at, p.start_at) IS NOT NULL
       )
       SELECT u.* FROM unified u
        WHERE u.start_at >= ?1
          AND (
            u.id IN (SELECT post_id FROM rsvps WHERE user_id = ?2)
            OR u.id IN (SELECT post_id FROM cross_pins WHERE board_slug = ?3)
          )
        ORDER BY u.start_at ASC LIMIT ?4`,
    )
    .bind(cutoff, userId, personalSlug, limit)
    .all<UpcomingEvent>();
  const rows = results ?? [];
  return rows.length ? rows : null;
}

/**
 * All upcoming events for the per-user ICS feed. Unions:
 *   - bot events that have been promoted to a non-hidden post
 *   - manual posts that have their own `start_at`
 * Sorted by start time, capped at `limit`.
 */
export async function upcomingEvents(db: D1Database, limit = 500): Promise<UpcomingEvent[]> {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const { results } = await db
    .prepare(
      `WITH unified AS (
         SELECT p.id           AS id,
                p.title        AS title,
                e.description  AS description,
                e.url          AS url,
                e.where_text   AS where_text,
                e.start_at     AS start_at,
                e.end_at       AS end_at,
                e.all_day      AS all_day
           FROM events e
           JOIN posts p ON p.id = e.promoted_post_id
          WHERE p.hidden_at IS NULL
            AND e.start_at IS NOT NULL
         UNION ALL
         SELECT p.id           AS id,
                p.title        AS title,
                p.body         AS description,
                p.url          AS url,
                p.where_text   AS where_text,
                p.start_at     AS start_at,
                p.end_at       AS end_at,
                p.all_day      AS all_day
           FROM posts p
          WHERE p.hidden_at IS NULL
            AND p.source     = 'manual'
            AND p.start_at IS NOT NULL
       )
       SELECT * FROM unified
        WHERE start_at >= ?
        ORDER BY start_at ASC
        LIMIT ?`,
    )
    .bind(cutoff, limit)
    .all<UpcomingEvent>();
  return results ?? [];
}
