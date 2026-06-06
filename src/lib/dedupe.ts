/**
 * Helpers for the composer's "looks like a duplicate" hint. When a user
 * imports an event from a URL we check whether a similar card already exists
 * so two people don't pin the same show twice.
 */

// Three significant words is a forgiving prefix: long enough to avoid matching
// every "San Francisco …" title, short enough that a slightly-longer imported
// title still shares the needle with an existing shorter one.
const STOP_AFTER_WORDS = 3;
const MIN_LEN = 3;

/**
 * Reduce a title to a significant prefix usable as a LIKE needle: lowercase,
 * punctuation stripped, whitespace collapsed, first few words only. Returns
 * null when the result is too short to be a meaningful match.
 */
export function dupeSearchTerm(title: string): string | null {
  const normalized = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalized.length < MIN_LEN) return null;
  return normalized.split(' ').slice(0, STOP_AFTER_WORDS).join(' ');
}
