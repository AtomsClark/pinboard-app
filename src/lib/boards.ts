/**
 * Boards / membership / cross-pins.
 *
 * `public` is the wall — every invited user is implicitly a member.
 * `personal` boards are auto-created per user on signup (slug = username).
 * `group` boards are user-created with explicit invites.
 */
import type { D1Database } from './d1.ts';
import { randomToken } from './auth.ts';

export interface Board {
  slug: string;
  name: string;
  description: string | null;
  kind: 'public' | 'personal' | 'group';
  owner_id: string;
  created_at: number;
  share_token: string | null;
}

export interface BoardMember {
  board_slug: string;
  user_id: string;
  role: 'owner' | 'admin' | 'member';
  joined_at: number;
}

export async function findBoard(db: D1Database, slug: string): Promise<Board | null> {
  return (await db.prepare('SELECT * FROM boards WHERE slug = ?').bind(slug).first<Board>()) ?? null;
}

export async function listBoardsForUser(db: D1Database, userId: string): Promise<Board[]> {
  // Public + owned + joined, deduped by slug.
  const res = await db
    .prepare(
      `SELECT b.* FROM boards b
        WHERE b.slug = 'public'
           OR b.owner_id = ?
           OR b.slug IN (SELECT board_slug FROM board_members WHERE user_id = ?)
        GROUP BY b.slug
        ORDER BY CASE b.kind WHEN 'public' THEN 0 WHEN 'personal' THEN 1 ELSE 2 END,
                 b.name ASC`,
    )
    .bind(userId, userId)
    .all<Board>();
  return res.results ?? [];
}

export async function userCanRead(db: D1Database, slug: string, userId: string | null): Promise<boolean> {
  if (slug === 'public') return !!userId;     // every signed-in user
  if (!userId) return false;
  const b = await findBoard(db, slug);
  if (!b) return false;
  if (b.owner_id === userId) return true;
  const m = await db
    .prepare('SELECT 1 FROM board_members WHERE board_slug = ? AND user_id = ?')
    .bind(slug, userId)
    .first<{ 1: number }>();
  return !!m;
}

export async function userCanPost(db: D1Database, slug: string, userId: string | null): Promise<boolean> {
  // Same rule as read for v1: any member can post. Differentiate later if
  // group owners want a "members-can't-post" mode.
  return userCanRead(db, slug, userId);
}

export async function userCanManage(db: D1Database, slug: string, userId: string): Promise<boolean> {
  const b = await findBoard(db, slug);
  if (!b) return false;
  if (b.owner_id === userId) return true;
  const m = await db
    .prepare(
      `SELECT role FROM board_members WHERE board_slug = ? AND user_id = ?`,
    )
    .bind(slug, userId)
    .first<{ role: string }>();
  return m?.role === 'owner' || m?.role === 'admin';
}

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,30}$/;
const RESERVED = new Set([
  'public', 'system', 'admin', 'account', 'api', 'login', 'logout', 'signup',
  'faq', 'post', 'event', 'calendars', 'm', 'b', 't', 'i', 'backroom',
]);

export function isValidSlug(s: string): boolean {
  if (!SLUG_RE.test(s)) return false;
  return !RESERVED.has(s);
}

export async function createBoard(
  db: D1Database,
  opts: { slug: string; name: string; description?: string; kind: 'personal' | 'group'; ownerId: string },
): Promise<Board | { error: string }> {
  if (!isValidSlug(opts.slug)) return { error: 'invalid slug (2–31 chars, lowercase alphanumeric / - / _)' };
  const existing = await findBoard(db, opts.slug);
  if (existing) return { error: 'slug taken' };
  const now = Date.now();
  await db.batch([
    db.prepare(
      `INSERT INTO boards (slug, name, description, kind, owner_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(opts.slug, opts.name, opts.description ?? null, opts.kind, opts.ownerId, now),
    db.prepare(
      `INSERT INTO board_members (board_slug, user_id, role, joined_at)
       VALUES (?, ?, 'owner', ?)`,
    ).bind(opts.slug, opts.ownerId, now),
  ]);
  return {
    slug: opts.slug, name: opts.name, description: opts.description ?? null,
    kind: opts.kind, owner_id: opts.ownerId, created_at: now,
  };
}

/** Rename / re-describe a board. Refuses to touch `'public'`. */
export async function updateBoard(
  db: D1Database,
  slug: string,
  patch: { name?: string; description?: string | null },
): Promise<void> {
  if (slug === 'public') return;
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (patch.name !== undefined) { sets.push('name = ?'); binds.push(patch.name); }
  if (patch.description !== undefined) { sets.push('description = ?'); binds.push(patch.description); }
  if (!sets.length) return;
  binds.push(slug);
  await db.prepare(`UPDATE boards SET ${sets.join(', ')} WHERE slug = ?`).bind(...binds).run();
}

/** Auto-create the user's personal board on first login. Idempotent. */
export async function ensurePersonalBoard(db: D1Database, user: { id: string; username: string }) {
  const slug = user.username;
  if (!slug || !isValidSlug(slug)) return null;
  const existing = await findBoard(db, slug);
  if (existing) return existing;
  const res = await createBoard(db, {
    slug, name: `@${user.username}`, kind: 'personal', ownerId: user.id,
  });
  if ('error' in res) return null;
  return res;
}

export async function listMembers(db: D1Database, slug: string) {
  const res = await db
    .prepare(
      `SELECT m.*, u.username, u.display_name, u.email
         FROM board_members m JOIN users u ON u.id = m.user_id
        WHERE m.board_slug = ?
        ORDER BY m.role = 'owner' DESC, m.joined_at ASC`,
    )
    .bind(slug)
    .all<{ user_id: string; role: string; joined_at: number; username: string; display_name: string | null; email: string }>();
  return res.results ?? [];
}

export async function addMember(db: D1Database, slug: string, userId: string, role: 'owner' | 'admin' | 'member' = 'member') {
  await db
    .prepare(
      `INSERT OR IGNORE INTO board_members (board_slug, user_id, role, joined_at)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(slug, userId, role, Date.now())
    .run();
}

export async function removeMember(db: D1Database, slug: string, userId: string) {
  await db.prepare(`DELETE FROM board_members WHERE board_slug = ? AND user_id = ?`)
    .bind(slug, userId).run();
}

/** Delete a board entirely. FK cascades remove members, invites, and
 *  cross_pins. Refuses to nuke the public board. */
export async function deleteBoard(db: D1Database, slug: string): Promise<{ ok: boolean; reason?: string }> {
  if (slug === 'public') return { ok: false, reason: 'cannot delete the public board' };
  await db.prepare(`DELETE FROM boards WHERE slug = ?`).bind(slug).run();
  return { ok: true };
}

/** Username prefix search — small, capped. */
export async function searchUsers(db: D1Database, q: string, limit = 8) {
  const needle = `${q.toLowerCase().replace(/[^a-z0-9_-]/g, '')}%`;
  if (needle.length < 2) return [];
  const res = await db
    .prepare(
      `SELECT id, username, display_name FROM users
        WHERE username IS NOT NULL AND username LIKE ?
        ORDER BY username ASC LIMIT ?`,
    )
    .bind(needle, limit)
    .all<{ id: string; username: string; display_name: string | null }>();
  return res.results ?? [];
}

// ----- board invites -----

export interface BoardInvite {
  code: string;
  board_slug: string;
  issued_by: string;
  label: string | null;
  max_uses: number;
  used_count: number;
  expires_at: number | null;
  created_at: number;
}

export async function createBoardInvite(
  db: D1Database,
  opts: { boardSlug: string; issuedBy: string; label?: string | null; maxUses?: number; ttlDays?: number },
): Promise<BoardInvite> {
  const code = randomToken(8);
  const now = Date.now();
  const expires = opts.ttlDays ? now + opts.ttlDays * 86400_000 : null;
  const maxUses = opts.maxUses ?? 1;
  await db
    .prepare(
      `INSERT INTO board_invites (code, board_slug, issued_by, label, max_uses, used_count, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    .bind(code, opts.boardSlug, opts.issuedBy, opts.label ?? null, maxUses, expires, now)
    .run();
  return {
    code, board_slug: opts.boardSlug, issued_by: opts.issuedBy,
    label: opts.label ?? null, max_uses: maxUses, used_count: 0,
    expires_at: expires, created_at: now,
  };
}

export async function listBoardInvites(db: D1Database, slug: string): Promise<BoardInvite[]> {
  const res = await db.prepare(`SELECT * FROM board_invites WHERE board_slug = ? ORDER BY created_at DESC`).bind(slug).all<BoardInvite>();
  return res.results ?? [];
}

export async function findBoardInvite(db: D1Database, code: string): Promise<BoardInvite | null> {
  return (await db.prepare(`SELECT * FROM board_invites WHERE code = ?`).bind(code).first<BoardInvite>()) ?? null;
}

export function boardInviteUsable(inv: BoardInvite | null): boolean {
  if (!inv) return false;
  if (inv.expires_at && inv.expires_at < Date.now()) return false;
  return inv.used_count < inv.max_uses;
}

export async function claimBoardInvite(db: D1Database, code: string, userId: string): Promise<{ ok: true; slug: string } | { ok: false; reason: string }> {
  const inv = await findBoardInvite(db, code);
  if (!boardInviteUsable(inv)) return { ok: false, reason: 'invite expired or used' };
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO board_members (board_slug, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`)
      .bind(inv!.board_slug, userId, Date.now()),
    db.prepare(`UPDATE board_invites SET used_count = used_count + 1 WHERE code = ?`).bind(code),
  ]);
  return { ok: true, slug: inv!.board_slug };
}

// ----- cross-pins -----

export async function crossPin(db: D1Database, boardSlug: string, postId: string, userId: string) {
  await db
    .prepare(
      `INSERT OR IGNORE INTO cross_pins (board_slug, post_id, pinned_by, pinned_at)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(boardSlug, postId, userId, Date.now())
    .run();
}

export async function uncrossPin(db: D1Database, boardSlug: string, postId: string) {
  await db.prepare(`DELETE FROM cross_pins WHERE board_slug = ? AND post_id = ?`)
    .bind(boardSlug, postId).run();
}

/** For the given board slugs, return a Set of "postId:boardSlug" keys for every
 *  cross-pin — lets the card UI show which of a viewer's boards a post is on.
 *  Chunks the IN-list at 80 (D1 variable cap). */
export async function crossPinsForBoards(db: D1Database, slugs: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < slugs.length; i += 80) {
    const chunk = slugs.slice(i, i + 80);
    if (!chunk.length) continue;
    const ph = chunk.map(() => '?').join(',');
    const res = await db
      .prepare(`SELECT board_slug, post_id FROM cross_pins WHERE board_slug IN (${ph})`)
      .bind(...chunk)
      .all<{ board_slug: string; post_id: string }>();
    for (const r of res.results ?? []) out.add(`${r.post_id}:${r.board_slug}`);
  }
  return out;
}

// ----- public share tokens -----

export async function findBoardByShareToken(db: D1Database, token: string): Promise<Board | null> {
  if (!token) return null;
  return (await db.prepare('SELECT * FROM boards WHERE share_token = ?').bind(token).first<Board>()) ?? null;
}

/** Set a fresh public share token on a board and return it (rotate/revoke). */
export async function mintBoardShareToken(db: D1Database, slug: string): Promise<string> {
  const token = randomToken(24);
  await db.prepare('UPDATE boards SET share_token = ? WHERE slug = ?').bind(token, slug).run();
  return token;
}

/** Return the board's existing share token, minting one if it has none. */
export async function ensureBoardShareToken(db: D1Database, slug: string): Promise<string> {
  const b = await findBoard(db, slug);
  if (b?.share_token) return b.share_token;
  return mintBoardShareToken(db, slug);
}
