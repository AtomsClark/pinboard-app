/**
 * GET /api/resolve-url?url=<encoded>
 *   Fetch the URL, extract Open Graph / schema.org event metadata, return a
 *   normalized payload the composer can prefill.
 *
 * Designed for Partiful links (no public events feed, but every event page
 * renders OG tags) but works on any URL with sensible meta tags. Output
 * shape matches the composer field names so a single Object.assign prefills
 * the form.
 *
 * Safety:
 *   - Only http/https URLs.
 *   - 5s timeout, max 256KB response body (truncated).
 *   - Strips HTML / decodes entities before returning to client.
 *   - No follow of redirects to private IP ranges — relies on the Workers
 *     runtime to refuse internal addresses (it does by default).
 */
import type { APIRoute } from 'astro';
import { metaTag, decodeEntities, parseEventLd, extractImageUrl } from '../../lib/og.ts';

export const prerender = false;

const MAX_BYTES = 256_000;
const TIMEOUT_MS = 5000;

function pageTitle(html: string): string | undefined {
  const m = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
  return m ? decodeEntities(m[1].trim()) : undefined;
}

function locationToString(loc: any): string | undefined {
  if (!loc) return undefined;
  if (typeof loc === 'string') return loc;
  if (loc.name && loc.address?.streetAddress) return `${loc.name}, ${loc.address.streetAddress}`;
  if (loc.name) return loc.name;
  if (loc.address?.streetAddress) return loc.address.streetAddress;
  return undefined;
}

function formatDateText(iso: string): string | undefined {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return undefined;
  const wk = d.toLocaleDateString('en-US', { weekday: 'short' });
  const mo = d.toLocaleDateString('en-US', { month: 'short' });
  const day = d.getDate();
  let time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase().replace(' ', '');
  if (time.endsWith(':00am') || time.endsWith(':00pm')) time = time.replace(':00', '');
  return `${wk} ${mo} ${day} · ${time}`;
}

export const GET: APIRoute = async ({ request }) => {
  const url = new URL(request.url).searchParams.get('url');
  if (!url) return new Response('missing url', { status: 400 });
  if (!/^https?:\/\//i.test(url)) return new Response('http(s) only', { status: 400 });

  let body: string;
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const res = await fetch(url, {
      headers: { 'User-Agent': 'bulletin-bot/0.1 (link-resolver)' },
      signal: controller.signal,
      redirect: 'follow',
    });
    clearTimeout(t);
    if (!res.ok) return new Response(`upstream ${res.status}`, { status: 502 });
    const buf = await res.arrayBuffer();
    body = new TextDecoder('utf-8').decode(buf.slice(0, MAX_BYTES));
  } catch (e: any) {
    return new Response(`fetch failed: ${e?.message || e}`, { status: 502 });
  }

  const ld = parseEventLd(body);
  const ogTitle = metaTag(body, 'og:title');
  const ogDesc = metaTag(body, 'og:description');

  const title = ld?.name || ogTitle || pageTitle(body) || '';
  const description = ld?.description || ogDesc || '';
  const image = extractImageUrl(body);
  const where = locationToString(ld?.location);
  const date = ld?.startDate ? formatDateText(ld.startDate) : undefined;

  return new Response(
    JSON.stringify({
      url,
      title: title.slice(0, 140),
      body: description.slice(0, 500),
      date: date ?? '',
      where: where?.slice(0, 80) ?? '',
      image: image ?? '',
      sourceHint: /partiful\.com/i.test(url) ? 'partiful'
                : /lu\.ma/i.test(url) ? 'luma'
                : /eventbrite\./i.test(url) ? 'eventbrite'
                : undefined,
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
};
