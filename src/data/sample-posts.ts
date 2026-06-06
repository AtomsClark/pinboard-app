export type Paper =
  | 'a4'
  | 'postit'
  | 'index'
  | 'polaroid'
  | 'halfsheet'
  | 'receipt'
  | 'business'
  | 'concert'
  | 'matchbook'
  | 'ticket'
  | 'ribbon';

export type PinColor = 'red' | 'blue' | 'yellow' | 'green' | 'silver' | 'black';

// Per-paper color variants. Each paper type defines what 'color' means.
//   postit:   yellow | pink | blue | green | orange
//   a4:       cream  | white | manila | blue
//   halfsheet:orange | pink  | yellow | green
//   index:    white  | blue
//   business: black  | cream | navy
//   concert:  neon-pink | neon-yellow | neon-green | black
export type PaperColor = string;

export interface Post {
  id: string;
  paper: Paper;
  color?: PaperColor;
  span?: 1 | 2;          // how many grid columns to occupy on desktop
  title: string;
  body?: string;
  date?: string;
  where?: string;
  url?: string;
  image?: string;
  /** CSS background-position / object-position override for the polaroid
   *  photo. Lets users frame off-center subjects against the square crop. */
  imagePosition?: string;
  caption?: string;
  pin: PinColor;
  postedAt: string;
  source?: string;
  featured?: boolean;
  /** When true, the bot's auto-feature heuristic won't touch this post. Set
   *  by every manual pin/unpin; cleared by the "let bots decide" release. */
  featureLocked?: boolean;
  tags?: string[];
  /** user id of the manual post's author (Phase 6). null/undefined for bot
   *  posts and pre-Phase-6 manual posts (which still use edit_token). */
  createdBy?: string;
  /** username of the manual post's author, joined from users.username. */
  authorUsername?: string;
  authorDisplay?: string;
  /** structured event timing. For manual posts these come from posts.*; for
   *  bot posts they're coalesced from the linked events row. all_day = 1
   *  means "date only, no clock". */
  startAt?: number;
  endAt?: number;
  allDay?: boolean;
  /** Phase 10 recurrence rule (RRULE-ish). 'PERMANENT' = always-shown wall pin;
   *  'FREQ=DAILY|WEEKLY|MONTHLY|YEARLY' with optional `;INTERVAL=N`. */
  recurrence?: string;
  /** Optional series end (unix ms). */
  recurrenceUntil?: number;
  // receipt-only
  receiptItems?: { name: string; price: string }[];
  receiptTotal?: string;
  receiptVendor?: string;
}

// NOTE: every post below is ILLUSTRATIVE / FABRICATED for layout iteration.
// Replace with real bot-ingested + manually-posted content once the data layer lands.

export const samplePosts: Post[] = [
  {
    id: 'concert-public-works',
    paper: 'concert',
    color: 'neon-pink',
    span: 2,
    title: 'HONEY SOUNDSYSTEM',
    body: 'all night long · public works · sat may 17 · $20 door',
    date: 'Sat May 17 · 10pm',
    where: 'Public Works, 161 Erie',
    url: 'https://19hz.info',
    pin: 'black',
    postedAt: '2026-05-09T18:00:00Z',
    source: '19hz',
  },
  {
    id: 'lowriders-mission',
    paper: 'halfsheet',
    color: 'orange',
    span: 2,
    title: 'Lowrider Cruise — Mission St',
    body: 'Sunday cruise meet-up. Bring your ride or just come hang. Starts at 24th & Mission, rolls north toward the freeway.',
    date: 'Sun May 11 · 3pm',
    where: '24th & Mission BART plaza',
    pin: 'red',
    postedAt: '2026-05-08T18:00:00Z',
    source: 'datasf-permits',
  },
  {
    id: 'movie-roxie',
    paper: 'a4',
    color: 'cream',
    title: 'PARIS, TEXAS — 35mm at the Roxie',
    body: 'Wim Wenders. New restoration. Single screening, gets popular fast.',
    date: 'Fri May 16 · 7:30pm',
    where: 'Roxie Theater',
    url: 'https://roxie.com',
    pin: 'blue',
    postedAt: '2026-05-07T12:00:00Z',
    source: 'manual',
  },
  {
    id: 'reminder-trash',
    paper: 'postit',
    color: 'yellow',
    title: 'recology bins out THURS night',
    pin: 'yellow',
    postedAt: '2026-05-09T09:00:00Z',
    source: 'manual',
  },
  {
    id: 'sean-cooking',
    paper: 'postit',
    color: 'pink',
    title: "sean's making ramen tues — text him",
    pin: 'red',
    postedAt: '2026-05-09T08:30:00Z',
    source: 'manual',
  },
  {
    id: 'index-bookclub',
    paper: 'index',
    color: 'white',
    title: 'Book Club — Trust by Diaz',
    body: 'Chapters 1–4 by next time. Bring a snack.',
    date: 'Wed May 14 · 7pm',
    where: 'Indu’s place',
    pin: 'green',
    postedAt: '2026-05-06T22:00:00Z',
    source: 'manual',
  },
  {
    id: 'polaroid-dolores',
    paper: 'polaroid',
    title: 'dolores park, last sunday',
    image: '/sample/dolores.jpg',
    caption: 'first really warm day. brought the speaker, met sean and mai for tacos after.',
    date: 'May 4, 2026',
    pin: 'silver',
    postedAt: '2026-05-05T10:00:00Z',
    source: 'manual',
  },
  {
    id: 'bay-to-breakers',
    paper: 'a4',
    color: 'manila',
    span: 2,
    title: 'BAY TO BREAKERS',
    body: 'The big one. Costumes, floats, 7am start at the Embarcadero, finish line at Ocean Beach. Govind & Brennan running it.',
    date: 'Sun May 18 · 7am',
    where: 'Embarcadero → Ocean Beach',
    url: 'https://baytobreakers.com',
    pin: 'red',
    postedAt: '2026-05-04T15:00:00Z',
    source: 'manual',
  },
  {
    id: 'transit-24',
    paper: 'postit',
    color: 'blue',
    title: '24-Divisadero reroute thru Sat',
    pin: 'yellow',
    postedAt: '2026-05-09T07:00:00Z',
    source: 'sfmta',
  },
  {
    id: 'receipt-tartine',
    paper: 'receipt',
    title: 'Tartine — last week',
    receiptVendor: 'TARTINE BAKERY',
    receiptItems: [
      { name: 'morning bun', price: '5.50' },
      { name: 'cortado', price: '4.75' },
      { name: 'country loaf 1/2', price: '7.00' },
    ],
    receiptTotal: '17.25',
    date: 'May 6 · 9:42am',
    pin: 'silver',
    postedAt: '2026-05-06T17:00:00Z',
    source: 'manual',
  },
  {
    id: 'biz-mai',
    paper: 'business',
    color: 'cream',
    title: 'Mai Tran',
    body: 'ceramics · kiln rentals\n@maipots · maipots.com',
    pin: 'black',
    postedAt: '2026-05-03T10:00:00Z',
    source: 'manual',
  },
  {
    id: 'biz-shop',
    paper: 'business',
    color: 'navy',
    title: 'Mission Cycles',
    body: 'tune-ups · fixies · used parts\n3098 22nd · (415) 555-1212',
    pin: 'silver',
    postedAt: '2026-05-02T10:00:00Z',
    source: 'manual',
  },
  {
    id: 'concert-knockout',
    paper: 'concert',
    color: 'neon-yellow',
    title: 'PUNK NIGHT',
    body: 'four bands · the knockout · fri · $10',
    date: 'Fri May 16 · 9pm',
    where: 'The Knockout, Mission',
    pin: 'red',
    postedAt: '2026-05-08T22:00:00Z',
    source: '19hz',
  },
  {
    id: 'postit-gym',
    paper: 'postit',
    color: 'green',
    title: 'lift w/ Max — Wed 6pm',
    pin: 'green',
    postedAt: '2026-05-09T11:00:00Z',
    source: 'manual',
  },
  {
    id: 'index-paddle',
    paper: 'index',
    color: 'blue',
    title: 'Paddleboard w/ Mai & Sean',
    body: 'Tomales Bay. Bring snacks + warm layer. Caravan from 24th & Bryant.',
    date: 'Sat May 24 · 8am',
    pin: 'blue',
    postedAt: '2026-05-07T20:00:00Z',
    source: 'manual',
  },
  {
    id: 'postit-finasteride',
    paper: 'postit',
    color: 'orange',
    title: 'ask wilson re: fin',
    pin: 'red',
    postedAt: '2026-05-09T12:00:00Z',
    source: 'manual',
  },
  {
    id: 'matchbook-tonga',
    paper: 'matchbook',
    title: 'Tonga Room',
    body: 'tiki cocktails · indoor rainstorms · since 1945',
    where: 'Fairmont Hotel, Nob Hill',
    pin: 'red',
    postedAt: '2026-05-08T20:00:00Z',
    source: 'manual',
  },
  {
    id: 'ticket-giants',
    paper: 'ticket',
    title: 'GIANTS vs DODGERS',
    body: 'Sec 122 · Row 14 · Seat 8',
    date: 'Sat May 31 · 1:05pm',
    where: 'Oracle Park',
    pin: 'silver',
    postedAt: '2026-05-08T14:00:00Z',
    source: 'manual',
  },
  {
    id: 'ticket-symphony',
    paper: 'ticket',
    color: 'blue',
    title: 'SF SYMPHONY — Mahler 5',
    body: 'Orchestra · Row K',
    date: 'Thu May 22 · 7:30pm',
    where: 'Davies Symphony Hall',
    pin: 'blue',
    postedAt: '2026-05-07T09:00:00Z',
    source: 'manual',
  },
  {
    id: 'ribbon-welcome',
    paper: 'ribbon',
    title: 'welcome back indu',
    pin: 'red',
    postedAt: '2026-05-09T15:00:00Z',
    source: 'manual',
  },
  {
    id: 'ribbon-bay',
    paper: 'ribbon',
    color: 'blue',
    title: 'go govind & brennan — b2b',
    body: '7am · embarcadero',
    pin: 'blue',
    postedAt: '2026-05-08T10:00:00Z',
    source: 'manual',
  },
];
