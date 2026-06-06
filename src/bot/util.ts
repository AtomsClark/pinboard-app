/**
 * Tiny utilities used by source modules.
 * Worker-compatible — no Node imports.
 */

/** Strip HTML tags + decode common entities. Good enough for RSS descriptions. */
export function stripHtml(s: string): string {
  return s
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    // Numeric entities — decimal and hex
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    // Common named entities
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&hellip;/g, '…')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Truncate to ~max chars at the nearest word boundary, append ellipsis. */
export function truncate(s: string, max = 220): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return cut.slice(0, lastSpace > max * 0.6 ? lastSpace : max) + '…';
}

/** Parse a date string; return ms or undefined if unparseable. */
export function parseDate(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : undefined;
}

/** Pull all <tag>…</tag> bodies. Greedy, doesn't handle nested same-tag. */
export function extractAll(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}

/** Pull first <tag>…</tag> body or undefined. */
export function extractOne(xml: string, tag: string): string | undefined {
  const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  return m ? m[1] : undefined;
}

/** Unwrap a CDATA section if present. */
export function unwrapCdata(s: string | undefined): string | undefined {
  if (!s) return s;
  const m = /^\s*<!\[CDATA\[([\s\S]*?)]]>\s*$/.exec(s);
  return m ? m[1] : s;
}

/** Format a unix-ms timestamp as a friendly human string for the date_text field. */
export function formatDate(ms: number): string {
  const d = new Date(ms);
  // e.g. "Sat May 17 · 7:30pm"
  const day = d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const time = d.toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
    .toLowerCase()
    .replace(/\s/g, '');
  // hide time when it's midnight (often a date-only event)
  return d.getHours() === 0 && d.getMinutes() === 0 ? day : `${day} · ${time}`;
}

/** SHA-1 hex; used to mint stable post ids from event ids. */
export async function sha1Hex(s: string): Promise<string> {
  const buf = new TextEncoder().encode(s);
  const digest = await crypto.subtle.digest('SHA-1', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
