/**
 * POST /api/onboarding-done — marks the current user as onboarded so the
 * welcome modal stops auto-opening on / .
 */
import type { APIRoute } from 'astro';
import { markOnboarded } from '../../lib/auth.ts';
import type { D1Database } from '../../lib/d1.ts';

export const prerender = false;

export const POST: APIRoute = async ({ locals }) => {
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB', { status: 500 });
  await markOnboarded(db, user.id);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
