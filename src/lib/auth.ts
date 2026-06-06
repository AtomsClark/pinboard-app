import type { APIContext } from 'astro';
import type { D1Database } from './d1.ts';

export interface User {
  id: string;
  email: string;
  username: string | null;
  display_name: string | null;
  role: 'user' | 'admin';
  ics_token: string;
  created_at: number;
  last_login_at: number | null;
  avatar_url: string | null;
  onboarded_at: number | null;
  invited_via: string | null;
}

const SESSION_COOKIE = 'bulletin_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 60;      // 60 days
const LOGIN_TOKEN_TTL_MS = 1000 * 60 * 30;            // 30 min
const TOKEN_BYTES = 24;

function bytesToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(bytes = TOKEN_BYTES): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return bytesToHex(arr.buffer);
}

export function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function getDB(ctx: APIContext | { locals?: { runtime?: { env?: { DB?: D1Database } } } }): D1Database | null {
  return ctx.locals?.runtime?.env?.DB ?? null;
}

function cookieAttrs(maxAgeSeconds: number, secure: boolean): string {
  const parts = [
    `Path=/`,
    `HttpOnly`,
    `SameSite=Lax`,
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function isSecureRequest(url: URL): boolean {
  return url.protocol === 'https:';
}

export function setSessionCookie(ctx: APIContext, sessionId: string) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const value = encodeURIComponent(sessionId);
  ctx.cookies.set(SESSION_COOKIE, sessionId, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(ctx.url),
    maxAge,
  });
  return value + '; ' + cookieAttrs(maxAge, true);
}

export function clearSessionCookie(ctx: APIContext) {
  ctx.cookies.delete(SESSION_COOKIE, { path: '/' });
}

export function readSessionCookie(ctx: APIContext): string | null {
  return ctx.cookies.get(SESSION_COOKIE)?.value ?? null;
}

// ---------- users ----------

export async function findUserByEmail(db: D1Database, email: string): Promise<User | null> {
  const row = await db.prepare('SELECT * FROM users WHERE email = ?').bind(normalizeEmail(email)).first<User>();
  return row ?? null;
}

export async function findUserById(db: D1Database, id: string): Promise<User | null> {
  const row = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<User>();
  return row ?? null;
}

export async function findUserByUsername(db: D1Database, username: string): Promise<User | null> {
  const row = await db.prepare('SELECT * FROM users WHERE username = ?').bind(username.toLowerCase()).first<User>();
  return row ?? null;
}

export async function findUserByIcsToken(db: D1Database, token: string): Promise<User | null> {
  const row = await db.prepare('SELECT * FROM users WHERE ics_token = ?').bind(token).first<User>();
  return row ?? null;
}

export async function createUser(db: D1Database, email: string, opts: { role?: 'user' | 'admin'; invitedVia?: string | null } = {}): Promise<User> {
  const id = randomToken(12);
  const ics_token = randomToken(24);
  const now = Date.now();
  const role = opts.role ?? 'user';
  const invitedVia = opts.invitedVia ?? null;
  await db.prepare(
    `INSERT INTO users (id, email, role, ics_token, created_at, invited_via) VALUES (?, ?, ?, ?, ?, ?)`
  ).bind(id, normalizeEmail(email), role, ics_token, now, invitedVia).run();
  return {
    id, email: normalizeEmail(email), username: null, display_name: null,
    role, ics_token, created_at: now, last_login_at: null,
    avatar_url: null, onboarded_at: null, invited_via: invitedVia,
  };
}

export async function setAvatarUrl(db: D1Database, userId: string, url: string | null) {
  await db.prepare(`UPDATE users SET avatar_url = ? WHERE id = ?`).bind(url, userId).run();
}

export async function markOnboarded(db: D1Database, userId: string) {
  await db.prepare(`UPDATE users SET onboarded_at = ? WHERE id = ?`).bind(Date.now(), userId).run();
}

export async function clearOnboarded(db: D1Database, userId: string) {
  await db.prepare(`UPDATE users SET onboarded_at = NULL WHERE id = ?`).bind(userId).run();
}

export async function setUsername(db: D1Database, userId: string, username: string, displayName: string | null) {
  await db.prepare(`UPDATE users SET username = ?, display_name = ? WHERE id = ?`)
    .bind(username.toLowerCase(), displayName, userId).run();
}

export async function regenerateIcsToken(db: D1Database, userId: string): Promise<string> {
  const t = randomToken(24);
  await db.prepare('UPDATE users SET ics_token = ? WHERE id = ?').bind(t, userId).run();
  return t;
}

// ---------- sessions ----------

export async function createSession(db: D1Database, userId: string, userAgent: string | null): Promise<string> {
  const id = randomToken(24);
  const now = Date.now();
  await db.prepare(
    `INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).bind(id, userId, now, now + SESSION_TTL_MS, now, userAgent ?? null).run();
  await db.prepare(`UPDATE users SET last_login_at = ? WHERE id = ?`).bind(now, userId).run();
  return id;
}

export async function getSessionUser(db: D1Database, sessionId: string): Promise<User | null> {
  const now = Date.now();
  const row = await db.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ?`
  ).bind(sessionId, now).first<User>();
  if (!row) return null;
  // Bump last_seen lazily, no need to await
  db.prepare(`UPDATE sessions SET last_seen_at = ? WHERE id = ?`).bind(now, sessionId).run().catch(() => {});
  return row;
}

export async function destroySession(db: D1Database, sessionId: string) {
  await db.prepare(`DELETE FROM sessions WHERE id = ?`).bind(sessionId).run();
}

export async function destroyAllSessions(db: D1Database, userId: string) {
  await db.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(userId).run();
}

export async function listSessions(db: D1Database, userId: string) {
  const res = await db.prepare(
    `SELECT id, created_at, expires_at, last_seen_at, user_agent
     FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC`
  ).bind(userId).all<{ id: string; created_at: number; expires_at: number; last_seen_at: number; user_agent: string | null }>();
  return res.results ?? [];
}

// ---------- login tokens ----------

export async function createLoginToken(db: D1Database, email: string, inviteCode: string | null): Promise<string> {
  const token = randomToken(24);
  const now = Date.now();
  await db.prepare(
    `INSERT INTO login_tokens (token, email, invite_code, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`
  ).bind(token, normalizeEmail(email), inviteCode, now, now + LOGIN_TOKEN_TTL_MS).run();
  return token;
}

export interface LoginTokenRow {
  token: string;
  email: string;
  invite_code: string | null;
  created_at: number;
  expires_at: number;
  used_at: number | null;
}

export async function consumeLoginToken(db: D1Database, token: string): Promise<LoginTokenRow | null> {
  const row = await db.prepare(`SELECT * FROM login_tokens WHERE token = ?`).bind(token).first<LoginTokenRow>();
  if (!row) return null;
  if (row.used_at) return null;
  if (row.expires_at < Date.now()) return null;
  await db.prepare(`UPDATE login_tokens SET used_at = ? WHERE token = ?`).bind(Date.now(), token).run();
  return row;
}

// ---------- invites ----------

export interface Invite {
  code: string;
  kind: 'single' | 'open';
  issued_by: string | null;
  label: string | null;
  created_at: number;
  expires_at: number | null;
  max_uses: number;
  used_count: number;
}

export async function findInvite(db: D1Database, code: string): Promise<Invite | null> {
  const row = await db.prepare(`SELECT * FROM invites WHERE code = ?`).bind(code).first<Invite>();
  return row ?? null;
}

export function inviteIsUsable(inv: Invite | null): boolean {
  if (!inv) return false;
  if (inv.expires_at && inv.expires_at < Date.now()) return false;
  return inv.used_count < inv.max_uses;
}

export async function incrementInviteUses(db: D1Database, code: string) {
  await db.prepare(`UPDATE invites SET used_count = used_count + 1 WHERE code = ?`).bind(code).run();
}

export async function createInvite(db: D1Database, opts: {
  issuedBy: string;
  kind: 'single' | 'open';
  label?: string | null;
  maxUses?: number;
  ttlDays?: number;
}): Promise<Invite> {
  const code = randomToken(8);
  const now = Date.now();
  const expires = opts.ttlDays ? now + opts.ttlDays * 86400_000 : null;
  const maxUses = opts.kind === 'open' ? (opts.maxUses ?? 50) : 1;
  await db.prepare(
    `INSERT INTO invites (code, kind, issued_by, label, created_at, expires_at, max_uses, used_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
  ).bind(code, opts.kind, opts.issuedBy, opts.label ?? null, now, expires, maxUses).run();
  return {
    code, kind: opts.kind, issued_by: opts.issuedBy, label: opts.label ?? null,
    created_at: now, expires_at: expires, max_uses: maxUses, used_count: 0,
  };
}

export async function listInvites(db: D1Database): Promise<Invite[]> {
  const res = await db.prepare(`SELECT * FROM invites ORDER BY created_at DESC`).all<Invite>();
  return res.results ?? [];
}

export interface InviteWithRedeemer extends Invite {
  redeemed_username: string | null;
  redeemed_display_name: string | null;
}

export async function listInvitesByIssuer(db: D1Database, userId: string): Promise<InviteWithRedeemer[]> {
  const res = await db.prepare(
    `SELECT i.*, u.username AS redeemed_username, u.display_name AS redeemed_display_name
       FROM invites i
       LEFT JOIN users u ON u.invited_via = i.code
      WHERE i.issued_by = ?
      ORDER BY i.created_at DESC`,
  ).bind(userId).all<InviteWithRedeemer>();
  return res.results ?? [];
}

export async function revokeInvite(db: D1Database, code: string) {
  await db.prepare(`UPDATE invites SET max_uses = used_count WHERE code = ?`).bind(code).run();
}

export const MEMBER_INVITE_BUDGET = 5;

// A revoked-while-unused invite (max_uses dropped to used_count, both 0) frees
// its slot; everything else — pending or redeemed — holds one.
export function inviteConsumesBudget(inv: Invite): boolean {
  return !(inv.max_uses === 0 && inv.used_count === 0);
}

export function remainingInviteBudget(invites: Invite[]): number {
  const used = invites.filter(inviteConsumesBudget).length;
  return Math.max(0, MEMBER_INVITE_BUDGET - used);
}

export type InviteStatus = 'redeemed' | 'revoked' | 'unused';
export function inviteStatus(inv: Invite): InviteStatus {
  if (inv.used_count >= 1) return 'redeemed';
  if (inv.max_uses === 0) return 'revoked';
  return 'unused';
}

// ---------- current user helper ----------

export async function currentUser(ctx: APIContext): Promise<User | null> {
  const db = getDB(ctx);
  if (!db) return null;
  const sid = readSessionCookie(ctx);
  if (!sid) return null;
  return getSessionUser(db, sid);
}

export function isAdmin(u: User | null | undefined): boolean {
  return !!u && u.role === 'admin';
}
