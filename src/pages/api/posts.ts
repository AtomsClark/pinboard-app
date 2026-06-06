/**
 * POST /api/posts
 *   body: { paper, color?, pin, title, body?, date?, where?, url?, image?,
 *           caption?, receiptVendor?, receiptTotal?, receiptItems?,
 *           featured?: 0 | 1 }
 *
 * Creates a manual (originals) post. Public for now — same trust model as
 * the pin-to-board toggle (URL is the soft secret until Phase 6 auth lands).
 */

import type { APIRoute } from 'astro';
import type { D1Database } from '../../lib/d1.ts';
import { extractTags, normalizeTag } from '../../lib/tags.ts';
import { ptToUtcMs } from '../../lib/tz.ts';
import { nextOccurrenceMs } from '../../lib/recurrence.ts';
import { recordMentions } from '../../lib/social.ts';
import { extractMentions } from '../../lib/mentions.ts';

export const prerender = false;

const PAPERS = ['a4', 'postit', 'index', 'polaroid', 'halfsheet', 'receipt',
                'business', 'concert', 'matchbook', 'ticket', 'ribbon'];
const PINS = ['red', 'blue', 'yellow', 'green', 'silver', 'black'];

interface PostBody {
  paper?: string;
  color?: string;
  pin?: string;
  title?: string;
  body?: string;
  date?: string;
  where?: string;
  url?: string;
  image?: string;
  caption?: string;
  imagePosition?: string;
  receiptVendor?: string;
  receiptTotal?: string;
  receiptItems?: { name: string; price: string }[];
  featured?: number | boolean;
  /** Optional user-supplied tags. Merged with auto-extracted tags. */
  tags?: string[];
  /** Structured timing — interpreted as Pacific Time. */
  startDate?: string;       // "YYYY-MM-DD"
  startTime?: string | null;// "HH:MM" or null
  endDate?: string | null;  // "YYYY-MM-DD" for multi-day events, or null
  endTime?: string | null;  // "HH:MM" or null
  allDay?: boolean;
  /** Phase 10 recurrence. Allowed values: 'PERMANENT', 'FREQ=DAILY',
   *  'FREQ=WEEKLY[;INTERVAL=N]', 'FREQ=MONTHLY', 'FREQ=YEARLY',
   *  'FREQ=MONTHLY;BYDAY=<1-5><SU..SA>' (nth weekday, e.g. 2TH = 2nd Thursday). */
  recurrence?: string | null;
  /** Optional series end as "YYYY-MM-DD" in PT, or null/undefined to never end. */
  recurrenceUntil?: string | null;
}

// PERMANENT | FREQ=<freq>[;INTERVAL=n] | FREQ=MONTHLY;BYDAY=<ord><weekday>
// where ord is 1-5 (nth weekday of the month) and weekday is SU..SA. BYDAY is
// only meaningful for MONTHLY (e.g. "2nd Thursday" = FREQ=MONTHLY;BYDAY=2TH).
const RECURRENCE_RE = /^(PERMANENT|FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;INTERVAL=\d{1,3})?|FREQ=MONTHLY;BYDAY=[1-5](SU|MO|TU|WE|TH|FR|SA))$/;

/** Whitelist + normalize the recurrence string. Returns null on invalid input. */
export function normalizeRecurrence(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).trim().toUpperCase();
  return RECURRENCE_RE.test(s) ? s : null;
}

/** Recurrence-until: parse "YYYY-MM-DD" (PT) into unix ms, else null. */
export function parseRecurrenceUntil(v: string | null | undefined): number | null {
  if (!v) return null;
  const ms = ptToUtcMs(String(v), null);
  return ms ?? null;
}

/** Parse the composer's timing block into unix ms columns. */
function parseTiming(p: PostBody): { start_at: number | null; end_at: number | null; all_day: number } {
  if (!p.startDate) return { start_at: null, end_at: null, all_day: 0 };
  const allDay = !!p.allDay || !p.startTime;
  const start = ptToUtcMs(p.startDate, allDay ? null : p.startTime ?? null);
  if (!start) return { start_at: null, end_at: null, all_day: 0 };
  let end: number | null = null;
  // Multi-day support: when endDate is supplied and differs from startDate,
  // anchor the end on that day. For timed events, endTime applies on endDate;
  // for all-day events, end_at points at midnight of (endDate + 1) so the ICS
  // serializer's DTEND-exclusive logic still spans the full last day.
  const endDate = p.endDate && p.endDate !== p.startDate ? p.endDate : null;
  if (endDate) {
    if (allDay) {
      const d = new Date(endDate + 'T00:00:00');
      d.setDate(d.getDate() + 1);
      const next = d.toISOString().slice(0, 10);
      end = ptToUtcMs(next, '00:00');
    } else {
      end = ptToUtcMs(endDate, p.endTime || '23:59');
    }
  } else if (!allDay && p.endTime) {
    end = ptToUtcMs(p.startDate, p.endTime);
    if (end && end < start) end = end + 24 * 3600 * 1000;
  }
  return { start_at: start, end_at: end, all_day: allDay ? 1 : 0 };
}

function monthKeyOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Minimal id generator — random 12-hex-char suffix on a `manual-` prefix. */
function newId(): string {
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  const hex = [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `manual-${hex}`;
}

/** Edit token — opaque secret returned once on create, stashed in
 *  localStorage on the client. PATCH/DELETE require it via x-edit-token. */
function newEditToken(): string {
  const buf = new Uint8Array(24);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const POST: APIRoute = async ({ request, locals }) => {
  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return new Response('no DB binding', { status: 500 });
  const user = (locals as any)?.user ?? null;
  if (!user) return new Response('not signed in', { status: 401 });

  let p: PostBody;
  try { p = await request.json() as PostBody; }
  catch { return new Response('bad JSON', { status: 400 }); }

  const paper = (p.paper ?? '').trim();
  const pin = (p.pin ?? '').trim();
  const title = (p.title ?? '').trim();

  if (!PAPERS.includes(paper)) return new Response('invalid paper', { status: 400 });
  if (!PINS.includes(pin)) return new Response('invalid pin', { status: 400 });
  if (!title) return new Response('title required', { status: 400 });

  // Image validation: cap data URLs at ~400KB base64 (≈ 300KB raw). Keeps
  // us well inside D1's per-row ceiling and any free-tier request limits.
  // The composer aggressively resizes phone photos client-side to fit.
  // Move to R2 when this starts pinching real users.
  const image = (p.image ?? '').trim();
  if (image) {
    if (image.startsWith('data:image/')) {
      if (image.length > 400_000) return new Response('image too large (max ~300KB after resize)', { status: 400 });
    } else if (!/^https?:\/\//i.test(image) && !/^\/i\//.test(image)) {
      return new Response('image must be a URL, /i/<key>, or data:image/* base64', { status: 400 });
    }
  }

  const id = newId();
  const editToken = newEditToken();
  const now = Date.now();
  const featured = p.featured === 1 || p.featured === true ? 1 : 0;

  const receiptItemsJson = Array.isArray(p.receiptItems) && p.receiptItems.length
    ? JSON.stringify(p.receiptItems.filter((it) => it.name?.trim()).slice(0, 12))
    : null;

  const timing = parseTiming(p);
  const recurrence = normalizeRecurrence(p.recurrence);
  const recurrenceUntil = parseRecurrenceUntil(p.recurrenceUntil);
  const effectiveAt = timing.start_at ?? now;
  const nextOccurrenceAt = recurrence ? nextOccurrenceMs(effectiveAt, recurrence, now) : null;

  await db
    .prepare(
      `INSERT INTO posts
         (id, author_id, author_display, source,
          paper, color, pin,
          title, body, date_text, where_text, url,
          image, caption,
          receipt_vendor, receipt_total, receipt_items_json,
          posted_at, month_key, featured, is_demo, edit_token,
          start_at, end_at, all_day, created_by, image_position, effective_at,
          recurrence, recurrence_until, next_occurrence_at)
       VALUES (?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      user.id,
      user.display_name || user.username || 'you',
      paper,
      p.color?.trim() || null,
      pin,
      title,
      p.body?.trim() || null,
      p.date?.trim() || null,
      p.where?.trim() || null,
      p.url?.trim() || null,
      image || null,
      p.caption?.trim() || null,
      p.receiptVendor?.trim() || null,
      p.receiptTotal?.trim() || null,
      receiptItemsJson,
      now,
      monthKeyOf(now),
      featured,
      editToken,
      timing.start_at,
      timing.end_at,
      timing.all_day,
      user.id,
      p.imagePosition?.trim() || null,
      effectiveAt,
      recurrence,
      recurrenceUntil,
      nextOccurrenceAt,
    )
    .run();

  // Auto-tag from title + body + where, plus any user-supplied tags. Single
  // batched write to stay inside the subrequest budget.
  const auto = extractTags(`${title} ${p.body ?? ''} ${p.where ?? ''}`);
  const userTags = (p.tags ?? []).map(normalizeTag).filter((t): t is string => !!t);
  const allTags = [...new Set([...auto, ...userTags])];
  if (allTags.length) {
    await db.batch(
      allTags.map((tag) =>
        db.prepare('INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (?, ?)')
          .bind(id, tag)),
    );
  }

  // Persist @mentions in the (manual) post body for later notifications.
  await recordMentions(db, {
    postId: id, commentId: null, byUserId: user.id, usernames: extractMentions(p.body ?? ''),
  });

  return new Response(
    JSON.stringify({ id, featured: !!featured, editToken, tags: allTags }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
};
