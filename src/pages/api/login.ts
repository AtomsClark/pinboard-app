import type { APIRoute } from 'astro';
import {
  getDB, normalizeEmail, findUserByEmail, findInvite, inviteIsUsable,
  createLoginToken,
} from '../../lib/auth.ts';
import { sendEmail, magicLinkEmail } from '../../lib/email.ts';

export const POST: APIRoute = async (ctx) => {
  const db = getDB(ctx);
  if (!db) return new Response('db unavailable', { status: 500 });

  const form = await ctx.request.formData();
  const email = normalizeEmail(String(form.get('email') ?? ''));
  const inviteRaw = String(form.get('invite') ?? '').trim();
  const next = String(form.get('next') ?? '');

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return ctx.redirect('/login?error=invite-bad');
  }

  const existing = await findUserByEmail(db, email);
  let inviteCode: string | null = null;

  if (!existing) {
    if (!inviteRaw) {
      return ctx.redirect(`/login?error=invite-required&next=${encodeURIComponent(next)}`);
    }
    const inv = await findInvite(db, inviteRaw);
    if (!inviteIsUsable(inv)) {
      return ctx.redirect(`/login?error=invite-bad&next=${encodeURIComponent(next)}`);
    }
    inviteCode = inviteRaw;
  }

  const token = await createLoginToken(db, email, inviteCode);
  const origin = new URL(ctx.request.url).origin;
  const url = new URL('/login/verify', origin);
  url.searchParams.set('token', token);
  if (next) url.searchParams.set('next', next);

  const env = (ctx.locals as any)?.runtime?.env ?? {};
  const result = await sendEmail(env, magicLinkEmail(url.toString(), email));

  if (!result.ok && env.RESEND_API_KEY) {
    return ctx.redirect(`/login?error=send-failed&next=${encodeURIComponent(next)}`);
  }

  // When running without a Resend key, surface the link in the UI so the
  // developer (or admin testing locally) can grab it without digging in logs.
  const stub = env.RESEND_API_KEY ? '' : url.toString();
  const qs = new URLSearchParams({ sent: '1' });
  if (stub) qs.set('stub', stub);
  return ctx.redirect(`/login?${qs.toString()}`);
};
