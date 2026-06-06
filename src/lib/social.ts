/**
 * Comments + RSVPs for Phase 8.
 */
import type { D1Database } from './d1.ts';
import { randomToken } from './auth.ts';

export const REACTION_EMOJI = ['🔥', '❤️', '😂', '👀', '🎉', '👍'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJI)[number];
const REACTION_SET = new Set<string>(REACTION_EMOJI);

export function isAllowedReaction(emoji: string): emoji is ReactionEmoji {
  return REACTION_SET.has(emoji);
}

export interface CommentRow {
  id: string;
  post_id: string;
  user_id: string;
  body: string;
  posted_at: number;
  edited_at: number | null;
}

export interface CommentDisplay extends CommentRow {
  username: string;
  display_name: string | null;
}

export async function listComments(db: D1Database, postId: string): Promise<CommentDisplay[]> {
  const res = await db
    .prepare(
      `SELECT c.id, c.post_id, c.user_id, c.body, c.posted_at, c.edited_at,
              u.username, u.display_name
         FROM comments c JOIN users u ON u.id = c.user_id
        WHERE c.post_id = ? AND c.hidden_at IS NULL
        ORDER BY c.posted_at ASC`,
    )
    .bind(postId)
    .all<CommentDisplay>();
  return res.results ?? [];
}

export async function addComment(db: D1Database, postId: string, userId: string, body: string): Promise<string> {
  const id = `c-${randomToken(8)}`;
  await db
    .prepare(
      `INSERT INTO comments (id, post_id, user_id, body, posted_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(id, postId, userId, body, Date.now())
    .run();
  return id;
}

export async function deleteComment(db: D1Database, commentId: string, userId: string, isAdmin: boolean) {
  // Soft-delete: hide instead of removing rows so admin moderation leaves a trail.
  const row = await db.prepare(`SELECT user_id FROM comments WHERE id = ?`).bind(commentId).first<{ user_id: string }>();
  if (!row) return { ok: false, status: 404 } as const;
  if (row.user_id !== userId && !isAdmin) return { ok: false, status: 403 } as const;
  await db.prepare(`UPDATE comments SET hidden_at = ? WHERE id = ?`).bind(Date.now(), commentId).run();
  return { ok: true } as const;
}

export async function editComment(db: D1Database, commentId: string, userId: string, body: string) {
  // Author-only: admins moderate by deleting, they don't rewrite others' words.
  const row = await db.prepare(`SELECT user_id FROM comments WHERE id = ?`).bind(commentId).first<{ user_id: string }>();
  if (!row) return { ok: false, status: 404 } as const;
  if (row.user_id !== userId) return { ok: false, status: 403 } as const;
  await db.prepare(`UPDATE comments SET body = ?, edited_at = ? WHERE id = ?`).bind(body, Date.now(), commentId).run();
  return { ok: true } as const;
}

// ----- RSVPs -----

export async function toggleRsvp(db: D1Database, postId: string, userId: string): Promise<{ attending: boolean }> {
  const existing = await db
    .prepare(`SELECT 1 FROM rsvps WHERE post_id = ? AND user_id = ?`)
    .bind(postId, userId)
    .first<{ 1: number }>();
  if (existing) {
    await db.prepare(`DELETE FROM rsvps WHERE post_id = ? AND user_id = ?`).bind(postId, userId).run();
    return { attending: false };
  }
  await db.prepare(`INSERT INTO rsvps (post_id, user_id, created_at) VALUES (?, ?, ?)`)
    .bind(postId, userId, Date.now()).run();
  return { attending: true };
}

export async function rsvpCounts(db: D1Database, postIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!postIds.length) return map;
  // D1 IN-list cap: chunk at 80.
  for (let i = 0; i < postIds.length; i += 80) {
    const chunk = postIds.slice(i, i + 80);
    const ph = chunk.map(() => '?').join(',');
    const res = await db
      .prepare(`SELECT post_id, COUNT(*) AS n FROM rsvps WHERE post_id IN (${ph}) GROUP BY post_id`)
      .bind(...chunk)
      .all<{ post_id: string; n: number }>();
    for (const r of res.results ?? []) map.set(r.post_id, r.n);
  }
  return map;
}

export async function rsvpsByUser(db: D1Database, userId: string): Promise<string[]> {
  const res = await db.prepare(`SELECT post_id FROM rsvps WHERE user_id = ?`).bind(userId).all<{ post_id: string }>();
  return (res.results ?? []).map((r) => r.post_id);
}

export async function rsvpAttendees(db: D1Database, postId: string, limit = 20) {
  const res = await db
    .prepare(
      `SELECT u.username, u.display_name, u.avatar_url
         FROM rsvps r JOIN users u ON u.id = r.user_id
        WHERE r.post_id = ?
        ORDER BY r.created_at DESC
        LIMIT ?`,
    )
    .bind(postId, limit)
    .all<{ username: string; display_name: string | null; avatar_url: string | null }>();
  return res.results ?? [];
}

// ----- reactions -----

// Low-level toggle primitive (mirrors toggleRsvp). Callers MUST pre-validate
// `emoji` with isAllowedReaction — the trust boundary is the /api/reactions route.
export async function toggleReaction(db: D1Database, postId: string, userId: string, emoji: string): Promise<{ reacted: boolean }> {
  const existing = await db
    .prepare(`SELECT 1 FROM reactions WHERE post_id = ? AND user_id = ? AND emoji = ?`)
    .bind(postId, userId, emoji)
    .first<{ 1: number }>();
  if (existing) {
    await db.prepare(`DELETE FROM reactions WHERE post_id = ? AND user_id = ? AND emoji = ?`).bind(postId, userId, emoji).run();
    return { reacted: false };
  }
  await db.prepare(`INSERT INTO reactions (post_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)`)
    .bind(postId, userId, emoji, Date.now()).run();
  return { reacted: true };
}

export interface ReactionTally { emoji: string; count: number; }

export async function reactionCounts(db: D1Database, postIds: string[]): Promise<Map<string, ReactionTally[]>> {
  const map = new Map<string, ReactionTally[]>();
  if (!postIds.length) return map;
  for (let i = 0; i < postIds.length; i += 80) {
    const chunk = postIds.slice(i, i + 80);
    const ph = chunk.map(() => '?').join(',');
    const res = await db
      .prepare(`SELECT post_id, emoji, COUNT(*) AS n FROM reactions WHERE post_id IN (${ph}) GROUP BY post_id, emoji ORDER BY n DESC`)
      .bind(...chunk)
      .all<{ post_id: string; emoji: string; n: number }>();
    for (const r of res.results ?? []) {
      const arr = map.get(r.post_id) ?? [];
      arr.push({ emoji: r.emoji, count: r.n });
      map.set(r.post_id, arr);
    }
  }
  return map;
}

// Returns a set of "postId:emoji" keys for the user's own reactions.
export async function reactionsByUser(db: D1Database, userId: string): Promise<Set<string>> {
  const res = await db.prepare(`SELECT post_id, emoji FROM reactions WHERE user_id = ?`).bind(userId).all<{ post_id: string; emoji: string }>();
  return new Set((res.results ?? []).map((r) => `${r.post_id}:${r.emoji}`));
}

// ----- @mentions -----

interface RecordMentionsArgs {
  postId: string;
  commentId: string | null;
  byUserId: string;
  usernames: string[];
}

/** Resolve `usernames` to user ids and insert a mention row per resolved user,
 *  skipping unknown handles and self-mentions. Idempotent enough for our use —
 *  callers clear post-body mentions before re-recording on edit. */
export async function recordMentions(db: D1Database, a: RecordMentionsArgs): Promise<void> {
  const unique = [...new Set(a.usernames.map((u) => u.toLowerCase()))].filter(Boolean);
  if (!unique.length) return;

  const idByName = new Map<string, string>();
  // D1 IN-list cap: chunk at 80.
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    const ph = chunk.map(() => '?').join(',');
    const res = await db
      .prepare(`SELECT id, username FROM users WHERE username IN (${ph})`)
      .bind(...chunk)
      .all<{ id: string; username: string }>();
    for (const r of res.results ?? []) idByName.set(r.username, r.id);
  }

  const targetIds = [...idByName.values()].filter((uid) => uid !== a.byUserId);
  if (!targetIds.length) return;

  const now = Date.now();
  await db.batch(
    targetIds.map((uid) =>
      db
        .prepare(
          `INSERT INTO mentions (id, post_id, comment_id, mentioned_user_id, mentioned_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(`m-${randomToken(8)}`, a.postId, a.commentId, uid, a.byUserId, now),
    ),
  );
}

/** Remove a post's body mentions (comment_id IS NULL) so a PATCH can re-record. */
export async function clearPostBodyMentions(db: D1Database, postId: string): Promise<void> {
  await db
    .prepare(`DELETE FROM mentions WHERE post_id = ? AND comment_id IS NULL`)
    .bind(postId)
    .run();
}

/** Remove a single comment's mentions so a PATCH can re-record them. */
export async function clearCommentMentions(db: D1Database, commentId: string): Promise<void> {
  await db
    .prepare(`DELETE FROM mentions WHERE comment_id = ?`)
    .bind(commentId)
    .run();
}
