#!/usr/bin/env node
/**
 * One-shot backfill: re-extract tags from every existing post and write them
 * to post_tags. Also locks feature_locked=1 on currently-featured posts.
 *
 * Usage:
 *   node scripts/backfill-tags.mjs            # local D1
 *   node scripts/backfill-tags.mjs --remote   # production D1
 *
 * Goes through `wrangler d1 execute` so it doesn't need INGEST_SECRET.
 *
 * Tag rules are inlined below — kept in sync with src/lib/tags.ts.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const exec = promisify(execFile);
const remote = process.argv.includes('--remote');
const flag = remote ? '--remote' : '--local';
const DB = 'pinboard';
const CHUNK_INSERTS = 400;

const NEIGHBORHOOD_RULES = [
  ['mission',          /\b(mission(?:\s*district)?|dolores\s*park|valencia\s*st|24th\s*street|balmy\s*alley|clarion\s*alley|the\s*chapel\b)\b/i],
  ['castro',           /\b(castro|harvey\s*milk|noe\s*valley)\b/i],
  ['soma',             /\b(soma\b|south\s*of\s*market|folsom\s*st|dore\s*alley|public\s*works|the\s*midway)\b/i],
  ['chinatown',        /\bchinatown\b/i],
  ['north-beach',      /\b(north\s*beach|columbus\s*ave|grant\s*ave)\b/i],
  ['haight',           /\b(haight|upper\s*haight|lower\s*haight)\b/i],
  ['richmond',         /\b(richmond\s*district|inner\s*richmond|outer\s*richmond|clement\s*st)\b/i],
  ['sunset',           /\b(sunset\s*district|inner\s*sunset|outer\s*sunset|judah\s*st|irving\s*st|stern\s*grove)\b/i],
  ['bayview',          /\b(bayview|hunters\s*point|third\s*street)\b/i],
  ['excelsior',        /\b(excelsior(?:\s*district)?|crocker[\s-]?amazon|persia\s*triangle)\b/i],
  ['tenderloin',       /\b(tenderloin|tendernob|the\s*loin)\b/i],
  ['fillmore',         /\b(fillmore(?:\s*street)?|the\s*fillmore|japantown)\b/i],
  ['japantown',        /\bjapantown\b/i],
  ['marina',           /\b(marina(?:\s*district)?|cow\s*hollow|chestnut\s*st\b)\b/i],
  ['presidio',         /\b(presidio|crissy\s*field|main\s*post)\b/i],
  ['dogpatch',         /\b(dogpatch|pier\s*70|the\s*ramp)\b/i],
  ['potrero',          /\b(potrero(?:\s*hill)?|bottom\s*of\s*the\s*hill)\b/i],
  ['union-square',     /\bunion\s*square\b/i],
  ['civic-center',     /\b(civic\s*center|davies\s*symphony|war\s*memorial)\b/i],
  ['golden-gate-park', /\b(golden\s*gate\s*park|gg\s*park|robin\s*williams\s*meadow|polo\s*field)\b/i],
  ['embarcadero',      /\b(embarcadero|ferry\s*building)\b/i],
];

const TOPIC_RULES = [
  ['lowrider',    /\blow[\s-]?rider/i],
  ['cruise',      /\bcruise(?:\s*night)?\b/i],
  ['drag',        /\b(drag\s*show|drag\s*queen|drag\s*king|hunky\s*jesus|foxy\s*mary)\b/i],
  ['pride',       /\b(pride|dyke\s*march|trans\s*march|lgbtq)\b/i],
  ['parade',      /\bparade\b/i],
  ['street-fair', /\b(street\s*fair|block\s*party)\b/i],
  ['festival',    /\bfestival\b/i],
  ['concert',     /\b(concert|live\s*music|gig|warehouse\s*party)\b/i],
  ['dj',          /\b(dj\s+[a-z]|techno|house\s*night)\b/i],
  ['comedy',      /\b(comedy|stand[\s-]?up|open\s*mic)\b/i],
  ['film',        /\b(film|screening|cinema|movie\s*night|matinee|35mm)\b/i],
  ['theater',     /\b(theater|theatre|shakespeare|play\b|musical)\b/i],
  ['art',         /\b(art\s*opening|gallery|exhibit(?:ion)?|first\s*friday|second\s*friday)\b/i],
  ['market',      /\b(farmers?\s*market|night\s*market|flea\s*market|makers?\s*market)\b/i],
  ['food',        /\b(pop[\s-]?up|tasting|brewery|wine\s*night|cocktail|restaurant\s*week)\b/i],
  ['literature',  /\b(book\s*reading|book\s*signing|author\s*talk|poetry\s*reading|litquake)\b/i],
  ['race',        /\b(5k|10k|marathon|fun\s*run|trail\s*run|bay\s*to\s*breakers)\b/i],
  ['family',      /\b(kids|youth|teen|family|story\s*time|toddler)\b/i],
  ['fitness',     /\b(yoga|pilates|tai\s*chi|qigong|zumba|aerobics)\b/i],
  ['leather',     /\b(folsom|dore\s*alley|leather|kink)\b/i],
  ['easter',      /\b(easter|hunky\s*jesus)\b/i],
  ['holiday',     /\b(new\s*year|christmas|hanukkah|halloween|thanksgiving|tree\s*lighting)\b/i],
  ['sports',      /\b(giants|warriors|49ers|niners|valkyries|sharks|baseball|basketball)\b/i],
];

const ALL_RULES = [...NEIGHBORHOOD_RULES, ...TOPIC_RULES];

function extractTags(text) {
  const out = new Set();
  for (const [tag, re] of ALL_RULES) {
    if (re.test(text)) out.add(tag);
  }
  return [...out];
}

function sqlEscape(s) {
  return String(s).replace(/'/g, "''");
}

async function d1Json(sql) {
  const { stdout } = await exec(
    'npx',
    ['wrangler', 'd1', 'execute', DB, flag, '--json', '--command', sql],
    { maxBuffer: 200 * 1024 * 1024 },
  );
  const parsed = JSON.parse(stdout);
  return parsed[0]?.results ?? [];
}

async function d1Exec(sql) {
  const dir = await mkdtemp(path.join(tmpdir(), 'd1-'));
  const file = path.join(dir, 'q.sql');
  await writeFile(file, sql);
  try {
    await exec('npx', ['wrangler', 'd1', 'execute', DB, flag, '--file', file], {
      maxBuffer: 200 * 1024 * 1024,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function main() {
  console.log(`backfill against ${remote ? 'REMOTE' : 'local'} D1 "${DB}"`);

  const posts = await d1Json(
    "SELECT id, title, COALESCE(body, '') AS body, COALESCE(where_text, '') AS where_text FROM posts",
  );
  console.log(`fetched ${posts.length} posts`);

  const inserts = [];
  for (const p of posts) {
    const text = `${p.title} ${p.body} ${p.where_text}`;
    for (const tag of extractTags(text)) {
      inserts.push(`('${sqlEscape(p.id)}', '${sqlEscape(tag)}')`);
    }
  }
  console.log(`extracted ${inserts.length} (post, tag) pairs`);

  let written = 0;
  for (let i = 0; i < inserts.length; i += CHUNK_INSERTS) {
    const slice = inserts.slice(i, i + CHUNK_INSERTS);
    const sql = `INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES\n${slice.join(',\n')};`;
    await d1Exec(sql);
    written += slice.length;
    process.stdout.write(`  wrote ${written}/${inserts.length}\r`);
  }
  console.log(`\n  done writing ${written} tag rows (duplicates ignored)`);

  await d1Exec('UPDATE posts SET feature_locked = 1 WHERE featured = 1 AND feature_locked = 0;');
  console.log('feature_locked=1 set on every currently-featured post');

  const counts = await d1Json(
    'SELECT tag, COUNT(*) AS n FROM post_tags GROUP BY tag ORDER BY n DESC LIMIT 20',
  );
  console.log('\ntop tags by post count:');
  for (const r of counts) console.log(`  ${String(r.n).padStart(5)}  ${r.tag}`);

  const totals = await d1Json(
    'SELECT COUNT(*) AS posts_with_tags, COUNT(DISTINCT tag) AS distinct_tags FROM post_tags',
  );
  console.log(`\ntotal: ${totals[0].posts_with_tags} (post, tag) rows · ${totals[0].distinct_tags} distinct tags`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
