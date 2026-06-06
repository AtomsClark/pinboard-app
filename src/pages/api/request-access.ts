/**
 * POST /api/request-access
 *   body: form-data { email, note? }
 *
 * Public — anyone can request access. The submission goes into the
 * `access_requests` queue for the admin to review at /admin/users.
 */
import type { APIRoute } from 'astro';
import type { D1Database } from '../../lib/d1.ts';
import { randomToken, normalizeEmail } from '../../lib/auth.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals, redirect }) => {
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });

  const form = await request.formData();
  const email = normalizeEmail(String(form.get('email') ?? ''));
  const note = String(form.get('note') ?? '').trim().slice(0, 400) || null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return redirect('/login?req=bad');
  }

  // Rate-limit duplicate pending requests from the same email — overwrite
  // the note + timestamp rather than spam the queue.
  const existing = await db.prepare(
    `SELECT id FROM access_requests WHERE email = ? AND status = 'pending'`,
  ).bind(email).first<{ id: string }>();

  if (existing) {
    await db.prepare(
      `UPDATE access_requests SET note = ?, created_at = ? WHERE id = ?`,
    ).bind(note, Date.now(), existing.id).run();
  } else {
    // Cap the pending queue so an anonymous flood of distinct emails can't grow
    // the table without bound. Past the cap we silently drop new requests (the
    // user still sees "sent" — no point telling a spammer the queue is full).
    const MAX_PENDING = 500;
    const { count } = await db.prepare(
      `SELECT COUNT(*) AS count FROM access_requests WHERE status = 'pending'`,
    ).first<{ count: number }>() ?? { count: 0 };
    if (count < MAX_PENDING) {
      const id = `req-${randomToken(8)}`;
      await db.prepare(
        `INSERT INTO access_requests (id, email, note, user_agent, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).bind(id, email, note, request.headers.get('user-agent') ?? null, Date.now()).run();
    }
  }

  return redirect('/login?req=sent');
};
