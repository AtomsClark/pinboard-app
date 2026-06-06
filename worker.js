// Wrapper around Astro's generated Cloudflare worker that adds a scheduled()
// handler for the Cron Trigger. Astro builds dist/_worker.js/index.js as a
// fetch-only Module Worker; we re-export it and dispatch cron firings through
// its own /api/ingest endpoint so the bot code only lives in one place.

import astroWorker from './dist/_worker.js/index.js';

// Self-identifying AI/scraper crawlers we want nothing to do with. robots.txt
// is advisory; this is enforcement. Matched case-insensitively against the
// User-Agent header. Real humans never carry these strings.
const BLOCKED_UA_RE = /(GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|anthropic-ai|Claude-Web|CCBot|Bytespider|Amazonbot|PerplexityBot|Google-Extended|Applebot-Extended|Diffbot|Omgili|FacebookBot|meta-externalagent|ImagesiftBot|cohere-ai|YouBot|DuckAssistBot)/i;

// Belt-and-suspenders for the month fractal: even though the route handlers
// in src/pages/m/[month].astro and src/pages/backroom/[month].astro already
// 404 out-of-range months, doing the same check here short-circuits before
// Astro spins up — cheaper per blocked request when a scraper is hammering.
// Kept in sync with EARLIEST_MONTH/FUTURE_MONTH_HORIZON in src/lib/months.ts.
const MONTH_PATH_RE = /^\/(m|backroom)\/(\d{4})-(\d{2})\b/;
const EARLIEST_YEAR = 2024;
const FUTURE_YEAR_HORIZON = 1;
function monthPathInBounds(pathname, now = new Date()) {
  const m = MONTH_PATH_RE.exec(pathname);
  if (!m) return true;
  const year = parseInt(m[2], 10);
  const month = parseInt(m[3], 10);
  if (month < 1 || month > 12) return false;
  const maxYear = now.getFullYear() + FUTURE_YEAR_HORIZON;
  return year >= EARLIEST_YEAR && year <= maxYear;
}

export default {
  fetch(request, env, ctx) {
    const ua = request.headers.get('user-agent') ?? '';
    if (BLOCKED_UA_RE.test(ua)) {
      return new Response('blocked', { status: 403 });
    }
    const { pathname } = new URL(request.url);
    if (!monthPathInBounds(pathname)) {
      return new Response('not found', { status: 404 });
    }
    return astroWorker.fetch(request, env, ctx);
  },

  async scheduled(_event, env, ctx) {
    const req = new Request('https://cron.internal/api/ingest', {
      method: 'POST',
      headers: { 'x-ingest-secret': env.INGEST_SECRET ?? '' },
    });
    ctx.waitUntil(
      astroWorker.fetch(req, env, ctx).then(async (res) => {
        if (!res.ok) {
          console.error('cron ingest failed:', res.status, await res.text());
        }
      }),
    );
  },
};
