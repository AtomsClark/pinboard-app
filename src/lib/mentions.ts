/**
 * @mention parsing + escape-safe linkification, shared by the server
 * (persistence) and the client (display + autocomplete).
 */

// A mention is @username where username is the lowercase board-handle charset
// [a-z0-9_-], 2..30 chars, not preceded by a word char or @ (so emails like
// a@b.com don't match). The leading boundary is captured so linkify can keep it.
const MENTION_RE = /(^|[^\w@])@([a-z0-9_-]{2,30})\b/gi;

/** Unique, lowercased usernames (without the @) mentioned in `text`. */
export function extractMentions(text: string): string[] {
  if (!text) return [];
  const out = new Set<string>();
  for (const m of text.matchAll(MENTION_RE)) out.add(m[2].toLowerCase());
  return [...out];
}

/** Replace @username in ALREADY-ESCAPED text with a board link. Safe because
 *  usernames contain no HTML metacharacters and the input is pre-escaped. */
export function linkifyMentions(escaped: string): string {
  return escaped.replace(MENTION_RE, (_full, pre: string, name: string) =>
    `${pre}<a href="/b/${name.toLowerCase()}" class="mention">@${name}</a>`);
}

/** If the caret sits at the end of an @token being typed, return the partial
 *  query (after @) and the index of the @. Used by the autocomplete widget. */
export function activeMentionToken(text: string, caret: number): { q: string; start: number } | null {
  const upto = text.slice(0, caret);
  const m = /(^|[^\w@])@([a-z0-9_-]{0,30})$/i.exec(upto);
  if (!m) return null;
  const q = m[2];
  return { q, start: caret - q.length - 1 };
}

/** True when an autocomplete menu placed directly below an input would be
 *  occluded by the bottom of the (keyboard-adjusted) viewport — i.e. the input
 *  should be scrolled into view first. All values are CSS px in the visual
 *  viewport's coordinate space. */
export function mentionMenuOccluded(
  inputBottom: number,
  menuHeight: number,
  viewportHeight: number,
  margin = 8,
): boolean {
  return inputBottom + menuHeight + margin > viewportHeight;
}
