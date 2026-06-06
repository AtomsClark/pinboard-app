/**
 * Tag extraction.
 *
 * Given the free-text of a post (title + body + where), emit a set of
 * lowercase hyphenated tags. Two flavors:
 *
 *   - Neighborhoods: derived from venue/where text. The Mission, the Castro,
 *     SoMa, etc. Matched case-insensitively against venue keywords.
 *   - Topics: derived from the title + body. Lowriders, drag, parade, etc.
 *
 * Tags are additive: an event can land under "mission" and "lowrider" and
 * "cruise" all at once. The /t/<tag> route shows everything carrying that
 * tag; /t/<a>+<b> is a future intersection.
 */

interface TagRule { tag: string; test: RegExp; }

const NEIGHBORHOOD_RULES: TagRule[] = [
  { tag: 'mission',       test: /\b(mission(?:\s*district)?|dolores\s*park|valencia\s*st|24th\s*street|balmy\s*alley|clarion\s*alley|the\s*chapel\b)\b/i },
  { tag: 'castro',        test: /\b(castro|harvey\s*milk|noe\s*valley)\b/i },
  { tag: 'soma',          test: /\b(soma\b|south\s*of\s*market|folsom\s*st|dore\s*alley|public\s*works|the\s*midway)\b/i },
  { tag: 'chinatown',     test: /\bchinatown\b/i },
  { tag: 'north-beach',   test: /\b(north\s*beach|columbus\s*ave|grant\s*ave)\b/i },
  { tag: 'haight',        test: /\b(haight|upper\s*haight|lower\s*haight)\b/i },
  { tag: 'richmond',      test: /\b(richmond\s*district|inner\s*richmond|outer\s*richmond|clement\s*st)\b/i },
  { tag: 'sunset',        test: /\b(sunset\s*district|inner\s*sunset|outer\s*sunset|judah\s*st|irving\s*st|stern\s*grove)\b/i },
  { tag: 'bayview',       test: /\b(bayview|hunters\s*point|third\s*street)\b/i },
  // Mission Street deliberately excluded — it runs the full length of the
  // city (SoMa, Mission, Bernal, Excelsior). Stick to Excelsior-only signals.
  { tag: 'excelsior',     test: /\b(excelsior(?:\s*district)?|crocker[\s-]?amazon|persia\s*triangle)\b/i },
  { tag: 'tenderloin',    test: /\b(tenderloin|tendernob|the\s*loin)\b/i },
  { tag: 'fillmore',      test: /\b(fillmore(?:\s*street)?|the\s*fillmore|japantown)\b/i },
  { tag: 'japantown',     test: /\bjapantown\b/i },
  { tag: 'marina',        test: /\b(marina(?:\s*district)?|cow\s*hollow|chestnut\s*st\b)\b/i },
  { tag: 'presidio',      test: /\b(presidio|crissy\s*field|main\s*post)\b/i },
  { tag: 'dogpatch',      test: /\b(dogpatch|pier\s*70|the\s*ramp)\b/i },
  { tag: 'potrero',       test: /\b(potrero(?:\s*hill)?|bottom\s*of\s*the\s*hill)\b/i },
  { tag: 'union-square',  test: /\bunion\s*square\b/i },
  { tag: 'civic-center',  test: /\b(civic\s*center|davies\s*symphony|war\s*memorial)\b/i },
  { tag: 'golden-gate-park', test: /\b(golden\s*gate\s*park|gg\s*park|robin\s*williams\s*meadow|polo\s*field)\b/i },
  { tag: 'embarcadero',   test: /\b(embarcadero|ferry\s*building)\b/i },
];

const TOPIC_RULES: TagRule[] = [
  { tag: 'lowrider',  test: /\blow[\s-]?rider/i },
  { tag: 'cruise',    test: /\bcruise(?:\s*night)?\b/i },
  { tag: 'drag',      test: /\b(drag\s*show|drag\s*queen|drag\s*king|hunky\s*jesus|foxy\s*mary)\b/i },
  { tag: 'pride',     test: /\b(pride|dyke\s*march|trans\s*march|lgbtq)\b/i },
  { tag: 'parade',    test: /\bparade\b/i },
  { tag: 'street-fair', test: /\b(street\s*fair|block\s*party)\b/i },
  { tag: 'festival',  test: /\bfestival\b/i },
  { tag: 'concert',   test: /\b(concert|live\s*music|gig|warehouse\s*party)\b/i },
  { tag: 'dj',        test: /\b(dj\s+[a-z]|techno|house\s*night)\b/i },
  { tag: 'comedy',    test: /\b(comedy|stand[\s-]?up|open\s*mic)\b/i },
  { tag: 'film',      test: /\b(film|screening|cinema|movie\s*night|matinee|35mm)\b/i },
  { tag: 'theater',   test: /\b(theater|theatre|shakespeare|play\b|musical)\b/i },
  { tag: 'art',       test: /\b(art\s*opening|gallery|exhibit(?:ion)?|first\s*friday|second\s*friday)\b/i },
  { tag: 'market',    test: /\b(farmers?\s*market|night\s*market|flea\s*market|makers?\s*market)\b/i },
  { tag: 'food',      test: /\b(pop[\s-]?up|tasting|brewery|wine\s*night|cocktail|restaurant\s*week)\b/i },
  { tag: 'literature', test: /\b(book\s*reading|book\s*signing|author\s*talk|poetry\s*reading|litquake)\b/i },
  { tag: 'race',      test: /\b(5k|10k|marathon|fun\s*run|trail\s*run|bay\s*to\s*breakers)\b/i },
  { tag: 'family',    test: /\b(kids|youth|teen|family|story\s*time|toddler)\b/i },
  { tag: 'fitness',   test: /\b(yoga|pilates|tai\s*chi|qigong|zumba|aerobics)\b/i },
  { tag: 'leather',   test: /\b(folsom|dore\s*alley|leather|kink)\b/i },
  { tag: 'easter',    test: /\b(easter|hunky\s*jesus)\b/i },
  { tag: 'holiday',   test: /\b(new\s*year|christmas|hanukkah|halloween|thanksgiving|tree\s*lighting)\b/i },
  { tag: 'sports',    test: /\b(giants|warriors|49ers|niners|valkyries|sharks|baseball|basketball)\b/i },
];

const ALL_RULES = [...NEIGHBORHOOD_RULES, ...TOPIC_RULES];

/** Slugify a tag passed by a user: lowercase, hyphenated, [a-z0-9-]. */
export function normalizeTag(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
  if (!s || s.length > 32) return null;
  return s;
}

/** Extract tags from a chunk of post text. Stable order, deduped. */
export function extractTags(text: string): string[] {
  const out = new Set<string>();
  for (const rule of ALL_RULES) {
    if (rule.test.test(text)) out.add(rule.tag);
  }
  return [...out];
}

export function isNeighborhoodTag(tag: string): boolean {
  return NEIGHBORHOOD_RULES.some((r) => r.tag === tag);
}

export const ALL_NEIGHBORHOOD_TAGS = NEIGHBORHOOD_RULES.map((r) => r.tag);
export const ALL_TOPIC_TAGS = TOPIC_RULES.map((r) => r.tag);

/** Serializable view of every rule so the composer can preview matches on the
 *  client. Reconstruct regex via `new RegExp(source, flags)`. */
export const ALL_RULES_JSON: { tag: string; source: string; flags: string }[] =
  ALL_RULES.map((r) => ({ tag: r.tag, source: r.test.source, flags: r.test.flags }));
