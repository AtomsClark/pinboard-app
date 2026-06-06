/**
 * SF Tentpole Events — hand-maintained registry of the city's biggest annual
 * happenings. The other bot sources (Funcheap, 19hz, DataSF) skew toward
 * routine programming and may miss or under-feature city-defining events.
 * This source guarantees they land on the wall.
 *
 * Behavior:
 *   - `fetch()` resolves each entry to the next 12 months of occurrences using
 *     month/day (or rule). One RawEvent per upcoming instance.
 *   - `autoFeature()` always returns true → the promoter writes featured=1.
 *     A human can still un-pin and the /api/feature toggle records
 *     feature_locked=1 so we won't re-pin on the next ingest.
 *
 * Date rules supported:
 *   - { month: 6, day: 15 }                    → fixed calendar day
 *   - { month: 6, weekday: 0, nth: 4 }         → 4th Sunday in June (Pride)
 *   - { easter: { offset: 0 } }                → Easter Sunday
 *
 * Resolution window: today → today + 365d. Entries that already passed roll
 * forward to next year automatically.
 */

import type { Source, RawEvent } from '../types.ts';

interface FixedDate { month: number; day: number; }            // month is 1-12
interface NthWeekday { month: number; weekday: number; nth: number; } // weekday 0=Sun
interface EasterOffset { easter: { offset: number } }
type DateRule = FixedDate | NthWeekday | EasterOffset;

interface Tentpole {
  id: string;
  title: string;
  description: string;
  where: string;
  url?: string;
  rule: DateRule;
  /** Days the event spans, for the date text. Defaults to 1. */
  durationDays?: number;
  topics?: string[];
}

const TENTPOLES: Tentpole[] = [
  // Spring
  { id: 'lunar-new-year-parade', title: 'SF Lunar New Year Parade',
    description: 'The largest Lunar New Year parade outside Asia. Chinatown / Union Square route.',
    where: 'Chinatown → Union Square',
    url: 'https://chineseparade.com',
    rule: { month: 2, weekday: 6, nth: 2 },
    topics: ['parade', 'chinatown'] },
  { id: 'st-patricks-parade', title: "St. Patrick's Day Parade",
    description: 'Annual parade down Market Street.',
    where: 'Market Street',
    url: 'https://uissf.org',
    rule: { month: 3, weekday: 6, nth: 2 },
    topics: ['parade'] },
  { id: 'hunky-jesus', title: 'Hunky Jesus & Foxy Mary Contest',
    description: 'Easter Sunday in Dolores Park. Sisters of Perpetual Indulgence host.',
    where: 'Mission Dolores Park',
    url: 'https://www.thesisters.org',
    rule: { easter: { offset: 0 } },
    topics: ['mission', 'easter', 'drag'] },
  { id: 'cherry-blossom-festival', title: 'Northern California Cherry Blossom Festival',
    description: 'Japantown’s two-weekend celebration with parade, taiko, food.',
    where: 'Japantown',
    url: 'https://www.sfcherryblossom.org',
    rule: { month: 4, weekday: 0, nth: 3 },
    durationDays: 2,
    topics: ['japantown', 'festival'] },
  { id: 'how-weird', title: 'How Weird Street Faire',
    description: 'Costumed street party celebrating creativity and weirdness.',
    where: 'Howard & 2nd, SoMa',
    url: 'https://howweird.org',
    rule: { month: 5, weekday: 0, nth: 1 },
    topics: ['soma', 'street-fair'] },
  { id: 'bay-to-breakers', title: 'Bay to Breakers',
    description: '12K footrace from the Embarcadero to Ocean Beach. Costumes mandatory.',
    where: 'Embarcadero → Ocean Beach',
    url: 'https://www.baytobreakers.com',
    rule: { month: 5, weekday: 0, nth: 3 },
    topics: ['race', 'citywide'] },
  { id: 'carnaval-sf', title: 'Carnaval San Francisco',
    description: 'Mission District’s Latin/Caribbean parade and festival on Memorial Day weekend.',
    where: 'Mission District',
    url: 'https://carnavalsanfrancisco.org',
    rule: { month: 5, weekday: 0, nth: 4 },
    durationDays: 2,
    topics: ['mission', 'parade', 'festival'] },
  { id: 'union-street-fest', title: 'Union Street Festival',
    description: 'Cow Hollow’s arts & food street fair.',
    where: 'Union Street, Cow Hollow',
    url: 'https://unionstreetsf.com/festivals/',
    rule: { month: 6, weekday: 6, nth: 1 },
    durationDays: 2,
    topics: ['cow-hollow', 'street-fair'] },
  { id: 'haight-ashbury-fair', title: 'Haight-Ashbury Street Fair',
    description: 'Free music, vendors, and tie-dye on Haight Street.',
    where: 'Haight Street',
    url: 'https://www.haightashburystreetfair.org',
    rule: { month: 6, weekday: 0, nth: 2 },
    topics: ['haight', 'street-fair'] },
  { id: 'north-beach-fest', title: 'North Beach Festival',
    description: 'Italian-flavored street fair in North Beach.',
    where: 'Grant Ave, North Beach',
    url: 'https://www.northbeachfestival.org',
    rule: { month: 6, weekday: 6, nth: 3 },
    durationDays: 2,
    topics: ['north-beach', 'street-fair'] },
  { id: 'pride-parade', title: 'SF Pride Parade',
    description: 'The country’s biggest LGBTQ+ pride parade and festival.',
    where: 'Market Street → Civic Center',
    url: 'https://sfpride.org',
    rule: { month: 6, weekday: 0, nth: 4 },
    durationDays: 2,
    topics: ['castro', 'pride', 'parade'] },
  { id: 'dyke-march', title: 'SF Dyke March',
    description: 'Annual march from Dolores Park through the Mission. Saturday of Pride weekend.',
    where: 'Mission Dolores Park',
    url: 'https://www.thedykemarch.org',
    rule: { month: 6, weekday: 6, nth: 4 },
    topics: ['mission', 'pride'] },
  { id: 'trans-march', title: 'SF Trans March',
    description: 'Friday of Pride weekend. Dolores Park rally + march.',
    where: 'Mission Dolores Park',
    url: 'https://www.transmarch.org',
    rule: { month: 6, weekday: 5, nth: 4 },
    topics: ['mission', 'pride'] },
  // Summer
  { id: 'fillmore-jazz', title: 'Fillmore Jazz Festival',
    description: 'Free outdoor jazz on Fillmore Street, July 4 weekend.',
    where: 'Fillmore Street',
    url: 'https://www.fillmorejazzfest.com',
    rule: { month: 7, day: 4 },
    durationDays: 2,
    topics: ['fillmore', 'jazz', 'festival'] },
  { id: 'stern-grove', title: 'Stern Grove Festival (season)',
    description: 'Free Sunday afternoon concerts in the eucalyptus grove. Season opens late June.',
    where: 'Stern Grove, 19th Ave',
    url: 'https://sterngrove.org',
    rule: { month: 6, weekday: 0, nth: 3 },
    topics: ['sunset', 'music', 'festival'] },
  { id: 'up-your-alley', title: 'Up Your Alley Fair (Dore Alley)',
    description: 'Leather/kink street fair. Folsom’s smaller July counterpart.',
    where: 'Dore Alley, SoMa',
    url: 'https://folsomstreetfair.org/events/up-your-alley',
    rule: { month: 7, weekday: 0, nth: 4 },
    topics: ['soma', 'leather'] },
  { id: 'outside-lands', title: 'Outside Lands',
    description: 'Three-day music + food festival in Golden Gate Park.',
    where: 'Golden Gate Park',
    url: 'https://sfoutsidelands.com',
    rule: { month: 8, weekday: 5, nth: 2 },
    durationDays: 3,
    topics: ['golden-gate-park', 'music', 'festival'] },
  { id: 'nihonmachi-street-fair', title: 'Nihonmachi Street Fair',
    description: 'Asian-Pacific American cultural street fair in Japantown.',
    where: 'Japantown',
    url: 'https://www.nihonmachistreetfair.org',
    rule: { month: 8, weekday: 6, nth: 1 },
    durationDays: 2,
    topics: ['japantown', 'street-fair'] },
  // Fall
  { id: 'sf-shakespeare', title: 'Free Shakespeare in the Park',
    description: 'SF Shakespeare Festival in the Presidio. Free weekend matinees.',
    where: 'Presidio Main Post',
    url: 'https://www.sfshakes.org',
    rule: { month: 9, weekday: 6, nth: 1 },
    topics: ['presidio', 'theater'] },
  { id: 'opera-in-the-park', title: 'Opera in the Park',
    description: 'Free SF Opera concert in Golden Gate Park, season opener.',
    where: 'Robin Williams Meadow, GGP',
    url: 'https://www.sfopera.com',
    rule: { month: 9, weekday: 0, nth: 2 },
    topics: ['golden-gate-park', 'opera'] },
  { id: 'folsom-street-fair', title: 'Folsom Street Fair',
    description: 'World’s largest leather/kink street fair. Last Sunday in September.',
    where: 'Folsom & 8th, SoMa',
    url: 'https://folsomstreetfair.com',
    rule: { month: 9, weekday: 0, nth: 4 },
    topics: ['soma', 'leather'] },
  { id: 'hardly-strictly', title: 'Hardly Strictly Bluegrass',
    description: 'Three-day free music festival in Golden Gate Park.',
    where: 'Golden Gate Park',
    url: 'https://hardlystrictlybluegrass.com',
    rule: { month: 10, weekday: 5, nth: 1 },
    durationDays: 3,
    topics: ['golden-gate-park', 'music', 'festival'] },
  { id: 'fleet-week', title: 'SF Fleet Week (Blue Angels)',
    description: 'Blue Angels air show, ship tours, parade of ships. Columbus Day weekend.',
    where: 'Marina & SF Bay',
    url: 'https://fleetweeksf.org',
    rule: { month: 10, weekday: 1, nth: 2 },
    durationDays: 5,
    topics: ['marina', 'air-show'] },
  { id: 'castro-street-fair', title: 'Castro Street Fair',
    description: 'Founded by Harvey Milk. Music, vendors, drag.',
    where: 'Castro Street',
    url: 'https://www.castrostreetfair.org',
    rule: { month: 10, weekday: 0, nth: 1 },
    topics: ['castro', 'street-fair'] },
  { id: 'litquake', title: 'Litquake',
    description: 'Citywide literary festival.',
    where: 'Various',
    url: 'https://www.litquake.org',
    rule: { month: 10, weekday: 4, nth: 2 },
    durationDays: 10,
    topics: ['literature', 'festival'] },
  { id: 'sf-marathon', title: 'SF Marathon',
    description: '26.2 mile loop including the Golden Gate Bridge.',
    where: 'Embarcadero → GG Bridge → Ocean Beach',
    url: 'https://thesfmarathon.com',
    rule: { month: 7, weekday: 0, nth: 4 },
    topics: ['race', 'citywide'] },
  { id: 'dia-de-los-muertos', title: 'Día de los Muertos Procession',
    description: 'Candlelit procession through the Mission. Garfield Park altars.',
    where: '24th & Bryant, Mission',
    url: 'https://www.dayofthedeadsf.org',
    rule: { month: 11, day: 2 },
    topics: ['mission', 'procession'] },
  { id: 'lighting-of-tree', title: 'Union Square Tree Lighting',
    description: 'Macy’s holiday tree lighting in Union Square.',
    where: 'Union Square',
    url: 'https://www.visitunionsquaresf.com/holidays-in-union-square',
    rule: { month: 11, weekday: 5, nth: 4 },
    topics: ['union-square', 'holiday'] },
  { id: 'sf-symphony-nye', title: 'SF Symphony New Year’s Eve',
    description: 'Annual New Year’s Eve gala concerts at Davies Symphony Hall.',
    where: 'Davies Symphony Hall',
    url: 'https://www.sfsymphony.org',
    rule: { month: 12, day: 31 },
    topics: ['civic-center', 'music'] },
];

function easterSunday(year: number): Date {
  // Anonymous Gregorian algorithm. Returns local Date at noon.
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const L = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * L) / 451);
  const month = Math.floor((h + L - 7 * m + 114) / 31);
  const day = ((h + L - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12, 0, 0);
}

function nthWeekdayOf(year: number, month: number, weekday: number, nth: number): Date {
  const first = new Date(year, month - 1, 1, 12, 0, 0);
  const firstWeekday = first.getDay();
  const offset = (weekday - firstWeekday + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return new Date(year, month - 1, day, 12, 0, 0);
}

function resolveRule(rule: DateRule, year: number): Date {
  if ('easter' in rule) {
    const e = easterSunday(year);
    return new Date(e.getTime() + rule.easter.offset * 24 * 60 * 60 * 1000);
  }
  if ('weekday' in rule) {
    return nthWeekdayOf(year, rule.month, rule.weekday, rule.nth);
  }
  return new Date(year, rule.month - 1, rule.day, 12, 0, 0);
}

function nextOccurrence(rule: DateRule, fromMs: number): Date {
  const fromYear = new Date(fromMs).getFullYear();
  for (const year of [fromYear, fromYear + 1, fromYear + 2]) {
    const d = resolveRule(rule, year);
    if (d.getTime() >= fromMs - 24 * 60 * 60 * 1000) return d;
  }
  return resolveRule(rule, fromYear + 1);
}

export const sfTentpole: Source = {
  id: 'sf-tentpole',
  name: 'SF Tentpole Events',
  type: 'static',
  enabled: true,
  topics: ['tentpole', 'sf'],
  defaults: { paper: 'concert', color: 'neon-yellow', pin: 'red' },

  async fetch(): Promise<RawEvent[]> {
    const now = Date.now();
    const horizon = now + 365 * 24 * 60 * 60 * 1000;
    const events: RawEvent[] = [];
    for (const t of TENTPOLES) {
      const d = nextOccurrence(t.rule, now);
      if (d.getTime() > horizon) continue;
      // Per-year externalId so a new year's instance gets re-promoted.
      const externalId = `${t.id}-${d.getFullYear()}`;
      events.push({
        externalId,
        title: t.title,
        description: t.description,
        url: t.url,
        where: t.where,
        startAt: d.getTime(),
        // Tentpole rules synthesize a noon-local time as a placeholder. The
        // real events are all-day (or multi-day weekends like Outside Lands),
        // so render them as all-day blocks in calendar apps.
        allDay: true,
        topics: ['tentpole', ...(t.topics ?? [])],
      });
    }
    return events;
  },

  autoFeature(): boolean {
    return true;
  },
};
