/**
 * Open Graph / schema.org metadata extraction from a page's HTML.
 *
 * Shared by the composer's link resolver (api/resolve-url.ts) and the bot's
 * poster-image enrichment (bot/index.ts) — both need to pull an image (and
 * sometimes title/description) out of an arbitrary event page.
 */

export function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

/** Read a <meta property|name="prop" content="…"> tag (either attribute order). */
export function metaTag(html: string, prop: string): string | undefined {
  const esc = prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `<meta\\s+[^>]*?(?:property|name)\\s*=\\s*["']${esc}["'][^>]*?content\\s*=\\s*["']([^"']+)["']`,
    'i',
  );
  const m = re.exec(html);
  if (m) return decodeEntities(m[1]);
  const re2 = new RegExp(
    `<meta\\s+[^>]*?content\\s*=\\s*["']([^"']+)["'][^>]*?(?:property|name)\\s*=\\s*["']${esc}["']`,
    'i',
  );
  const m2 = re2.exec(html);
  return m2 ? decodeEntities(m2[1]) : undefined;
}

export interface EventLd {
  name?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  location?: unknown;
  url?: string;
  image?: unknown;
}

/** First JSON-LD block of @type Event (or an array containing Event). */
export function parseEventLd(html: string): EventLd | undefined {
  const blocks = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  if (!blocks) return undefined;
  for (const block of blocks) {
    const json = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    try {
      const parsed = JSON.parse(json);
      const candidates = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of candidates) {
        const t = item['@type'];
        if (t === 'Event' || (Array.isArray(t) && t.includes('Event'))) return item as EventLd;
      }
    } catch { /* skip malformed JSON-LD */ }
  }
  return undefined;
}

function firstImageUrl(image: unknown): string | undefined {
  if (typeof image === 'string') return image;
  if (Array.isArray(image)) return firstImageUrl(image[0]);
  if (image && typeof image === 'object' && 'url' in image) return firstImageUrl((image as { url: unknown }).url);
  return undefined;
}

/**
 * Best poster image for a page: og:image → twitter:image → JSON-LD Event image.
 * Only absolute http(s) URLs are returned (relative paths / data URIs dropped).
 */
export function extractImageUrl(html: string): string | undefined {
  const candidate =
    metaTag(html, 'og:image') ??
    metaTag(html, 'twitter:image') ??
    firstImageUrl(parseEventLd(html)?.image);
  if (candidate && /^https?:\/\//i.test(candidate)) return candidate;
  return undefined;
}

const OG_MAX_BYTES = 256_000;
const OG_TIMEOUT_MS = 5000;

/** Fetch a page and return its poster image URL. Best-effort: undefined on any
 *  network/parse failure so callers can treat it as "no image". */
export async function fetchOgImage(url: string): Promise<string | undefined> {
  if (!/^https?:\/\//i.test(url)) return undefined;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OG_TIMEOUT_MS);
    const res = await fetch(url, {
      headers: { 'User-Agent': 'bulletin-bot/0.1 (poster)' },
      signal: controller.signal,
      redirect: 'follow',
    });
    clearTimeout(timer);
    if (!res.ok) return undefined;
    const buf = await res.arrayBuffer();
    return extractImageUrl(new TextDecoder('utf-8').decode(buf.slice(0, OG_MAX_BYTES)));
  } catch {
    return undefined;
  }
}
