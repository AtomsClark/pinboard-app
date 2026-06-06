import { defineMiddleware } from 'astro:middleware';
import { getDB, getSessionUser, readSessionCookie } from './lib/auth.ts';
import type { User } from './lib/auth.ts';

declare global {
  namespace App {
    interface Locals {
      user?: User | null;
      runtime?: { env?: Record<string, unknown> };
    }
  }
}

// Routes that always render unauthenticated. Everything else under /m, /backroom,
// /t, /post, search, and most /api endpoints requires a session.
const PUBLIC_PREFIXES = [
  '/login',
  '/logout',
  '/signup',
  '/api/login',
  '/api/logout',
  '/api/request-access',
  '/favicon',
  '/apple-touch-icon',
  '/icon-',
  '/manifest.webmanifest',
  '/og-',
  '/robots.txt',
  // Astro-pipeline fingerprinted assets (CSS/JS) live here. Without this the
  // middleware would 302-redirect anonymous /_astro/global.<hash>.css to
  // /login, breaking the public home wall's styling completely.
  '/_astro/',
];

// Public exact paths.
const PUBLIC_EXACT = new Set<string>(['/', '/faq', '/api/feed']);

// API endpoints that must stay reachable by the cron / curl harness using
// INGEST_SECRET (no session). They authenticate themselves.
const PUBLIC_INGEST_API = new Set<string>(['/api/ingest', '/api/backfill']);

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT.has(pathname)) return true;
  if (PUBLIC_INGEST_API.has(pathname)) return true;
  // single-event ICS stays public — single id, no enumeration surface.
  if (/^\/event\/[^/]+\.ics$/.test(pathname)) return true;
  // shareable single-card page — single id, no enumeration surface, and the
  // page itself gates the social layer + back-room cards behind a session.
  if (/^\/p\/[^/]+$/.test(pathname)) return true;
  // shareable board preview — single unguessable token, no enumeration surface;
  // the page renders read-only cards only (no comments/RSVP/identity).
  if (/^\/sb\/[^/]+$/.test(pathname)) return true;
  // per-user signed ICS feed
  if (/^\/calendars\/u\/[^/]+\.ics$/.test(pathname)) return true;
  // R2-backed images: already public via being baked into card markup.
  if (/^\/i\/[^/]+/.test(pathname)) return true;
  // NOTE: /api/resolve-url is intentionally NOT public — it server-fetches an
  // arbitrary user-supplied URL (SSRF surface). Its only caller is the
  // auth-gated composer, so it sits behind the session gate like everything else.
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p + '?'));
}

// Force iOS PWA shells to revalidate HTML on every load. Without this the
// homescreen app can keep serving a months-old HTML cache (with the old
// inline <script> from Base.astro), so even fingerprinted CSS/JS won't
// rescue users whose shell HTML is stale. ICS/JSON/asset responses keep
// whatever caching their handler set.
function noCacheHtml(res: Response): Response {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('text/html')) return res;
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-cache, must-revalidate');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export const onRequest = defineMiddleware(async (ctx, next) => {
  const db = getDB(ctx);
  const sid = readSessionCookie(ctx);
  let user: User | null = null;
  if (db && sid) {
    user = await getSessionUser(db, sid);
  }
  ctx.locals.user = user;

  const { pathname, search } = ctx.url;

  if (isPublicPath(pathname)) {
    return noCacheHtml(await next());
  }

  if (!user) {
    const dest = pathname + (search || '');
    return ctx.redirect(`/login?next=${encodeURIComponent(dest)}`);
  }

  // Logged-in but never set a username → bounce to /signup to finish.
  if (!user.username && !pathname.startsWith('/signup')) {
    return ctx.redirect('/signup');
  }

  // Admin gate
  if (pathname.startsWith('/admin') && user.role !== 'admin') {
    return new Response('not found', { status: 404 });
  }

  return noCacheHtml(await next());
});
