/**
 * Pick a paper style for a bot-ingested event based on keywords in the title
 * and description. The first matching rule wins; if nothing matches, the
 * source's default style is used.
 *
 * Rules are deliberately tuned to feel like real-world flyers — a concert
 * gets a neon poster, a farmers market gets a green half-sheet, a Giants
 * game gets a ticket stub. The fallback handles long-tail events where
 * keyword matching is unreliable.
 */
import type { Paper, PinColor, SourceDefaults } from './types.ts';

interface Rule {
  test: RegExp;
  style: SourceDefaults;
}

const RULES: Rule[] = [
  // Music — concerts, DJ nights, live shows, festivals
  {
    test: /\b(concert|live music|gig|dj\b|techno|house\s*night|punk|metal|hip[\s-]?hop|rock\s*show|live\s*band|warehouse\s*party)\b/i,
    style: { paper: 'concert', color: 'neon-pink', pin: 'black' },
  },

  // Concerts at named SF venues
  {
    test: /\b(public works|knockout|the chapel|bottom of the hill|great american music hall|fillmore|warfield|independent|hardly strictly|outside lands)\b/i,
    style: { paper: 'concert', color: 'neon-yellow', pin: 'black' },
  },

  // Sports — pro games and ticketed athletics
  {
    test: /\b(giants|warriors|49ers|niners|valkyries|sharks|dubs|baseball|basketball|football|soccer|game\s+vs|home\s+game)\b/i,
    style: { paper: 'ticket', pin: 'silver' },
  },

  // Films & screenings
  {
    test: /\b(screening|movie\s*night|cinema|film\s*festival|premiere|35mm|matinee|outdoor\s*movies?)\b/i,
    style: { paper: 'a4', color: 'cream', pin: 'blue' },
  },

  // Comedy
  {
    test: /\b(comedy|stand[\s-]?up|open\s*mic|improv|comedian|comedy\s*jam)\b/i,
    style: { paper: 'index', color: 'white', pin: 'red' },
  },

  // Markets — farmers, makers, flea
  {
    test: /\b(farmers?\s*market|night\s*market|flea\s*market|makers?\s*market|food\s*market)\b/i,
    style: { paper: 'halfsheet', color: 'green', pin: 'green' },
  },

  // Street events — parades, cruises, block parties, street fairs
  {
    test: /\b(parade|cruise(?:\s*night)?|low[\s-]?rider|street\s*fair|block\s*party|festival|carnival|how\s*weird|folsom|pride|sunday\s*streets)\b/i,
    style: { paper: 'halfsheet', color: 'orange', pin: 'red' },
  },

  // Books — readings, signings, author events
  {
    test: /\b(book\s*reading|book\s*signing|author\s*talk|book\s*club|literary|poetry\s*reading|library\s*event)\b/i,
    style: { paper: 'index', color: 'blue', pin: 'green' },
  },

  // Museums & galleries
  {
    test: /\b(museum|exhibit|exhibition|gallery|art\s*opening|first\s*friday|second\s*friday)\b/i,
    style: { paper: 'a4', color: 'manila', pin: 'silver' },
  },

  // Food & drink — tastings, restaurant nights, pop-ups
  {
    test: /\b(pop[\s-]?up|tasting|brewery|wine\s*night|cocktail|restaurant\s*week|prix[\s-]?fixe)\b/i,
    style: { paper: 'business', color: 'cream', pin: 'black' },
  },

  // Civic — town halls, public meetings
  {
    test: /\b(town\s*hall|public\s*meeting|community\s*meeting|hearing|board\s*of|commission)\b/i,
    style: { paper: 'a4', color: 'white', pin: 'blue' },
  },

  // Transit / closure alerts
  {
    test: /\b(reroute|service\s*alert|line\s*closure|bart|muni|delay)\b/i,
    style: { paper: 'postit', color: 'yellow', pin: 'yellow' },
  },

  // Outdoor — runs, hikes, beach, park
  {
    test: /\b(5k|10k|marathon|trail\s*run|fun\s*run|hike|kayak|paddle|beach\s*day)\b/i,
    style: { paper: 'index', color: 'blue', pin: 'green' },
  },

  // Library programming — story time, book groups, library events
  {
    test: /\b(library|story\s*time|read[\-\s]?aloud|book\s*group|maker\s*space|chess\s*club|esl|english\s*conversation)\b/i,
    style: { paper: 'index', color: 'blue', pin: 'green' },
  },

  // Fitness / athletic classes — drop-in, open gym, organized recreation.
  // Halfsheet yellow reads like a community-center class flyer; business
  // cards were too cramped for the typical "Activity: Wild Goose Qigong …"
  // titles + multi-line descriptions.
  {
    test: /\b(swim(?:ming)?|pool|zumba|yoga|pilates|cycling\s*class|fitness|aerobics|tai\s*chi|qigong|line\s*dancing|open\s*gym|drop[\s-]?in)\b/i,
    style: { paper: 'halfsheet', color: 'yellow', pin: 'green' },
  },

  // Kids / youth / family programming
  {
    test: /\b(kids|youth|teen|toddler|preschool|ages?\s*\d+[\s-]+\d+|family\s*time|after[\s-]?school)\b/i,
    style: { paper: 'halfsheet', color: 'pink', pin: 'red' },
  },

  // Workshops / classes / lessons
  {
    test: /\b(workshop|class|lesson|seminar|training|tutorial|demo)\b/i,
    style: { paper: 'a4', color: 'manila', pin: 'silver' },
  },

  // Roadway shared-space (DataSF) — parklets, expanded seating
  {
    test: /\bshared\s*space\b/i,
    style: { paper: 'business', color: 'navy', pin: 'silver' },
  },
];

export function classify(text: string, fallback: SourceDefaults): SourceDefaults {
  for (const r of RULES) {
    if (r.test.test(text)) return r.style;
  }
  return fallback;
}

/** Convenience for the promoter — pick a style from an event-shaped object. */
export function styleFor(
  ev: { title: string; description?: string | null },
  fallback: SourceDefaults,
): SourceDefaults {
  return classify(`${ev.title} ${ev.description ?? ''}`, fallback);
}

export type { Paper, PinColor };
