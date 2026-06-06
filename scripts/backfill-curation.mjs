#!/usr/bin/env node
/**
 * Two-in-one backfill:
 *   (1) Prune the curated wall down to the new auto-feature shape:
 *         - one featured post per (source, paper, month_key) bucket
 *         - at most 3 featured posts per (source, month_key) total
 *         - SF tentpoles untouched (every annual event stays pinned)
 *         - feature_locked = 1 untouched (explicit human pins survive)
 *   (2) Set events.all_day = 1 for sources that only know dates:
 *         - bot:funcheap (title-derived dates)
 *         - bot:our415 where the underlying row had no start_time
 *         - bot:sf-tentpole (synthetic noon placeholder)
 *
 * Usage:
 *   node scripts/backfill-curation.mjs                  # local D1
 *   node scripts/backfill-curation.mjs --remote         # production D1
 *   node scripts/backfill-curation.mjs --dry-run        # show counts, don't write
 *
 * Idempotent. Re-running is safe.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const exec = promisify(execFile);
const args = process.argv.slice(2);
const remote = args.includes('--remote');
const dryRun = args.includes('--dry-run');
const flag = remote ? '--remote' : '--local';
const DB = 'pinboard';

const FEATURE_CAP_PER_MONTH = 3;

async function runSql(sql) {
  // --command streams via the D1 API (returns real result rows, including
  // SELECTs). --file uses bulk import mode (loses SELECT output) — so we use
  // --command exclusively.
  const { stdout, stderr } = await exec('npx',
    ['wrangler', 'd1', 'execute', DB, flag, '--command', sql, '--json'],
    { maxBuffer: 50 * 1024 * 1024 });
  if (stderr) process.stderr.write(stderr);
  const start = stdout.indexOf('[');
  if (start < 0) throw new Error('no JSON output from wrangler:\n' + stdout);
  return JSON.parse(stdout.slice(start));
}

async function query(sql) {
  const out = await runSql(sql);
  return out[0]?.results ?? [];
}

async function execNoQuery(sql) {
  if (dryRun) {
    console.log('[DRY-RUN] would execute:\n' + sql + '\n');
    return { changes: 0 };
  }
  const out = await runSql(sql);
  return { changes: out[0]?.meta?.changes ?? 0 };
}

// ---------- step 1: curation ----------

console.log(`\n# step 1: prune curated wall (cap = ${FEATURE_CAP_PER_MONTH} per source/month)\n`);

const before = await query(`
  SELECT source, COUNT(*) AS n
    FROM posts
   WHERE featured = 1 AND hidden_at IS NULL
   GROUP BY source ORDER BY n DESC
`);
console.log('featured before:');
for (const r of before) console.log(`  ${r.source.padEnd(20)} ${r.n}`);

// For each (source, paper, month) bucket, keep the single highest-scoring
// post. Then per (source, month), keep at most FEATURE_CAP_PER_MONTH. Anything
// not in the keep set gets unfeatured. SF tentpole is excluded (every annual
// tentpole stays pinned). feature_locked = 1 is also excluded everywhere.
//
// Score matches the bot's autoFeatureHeuristic: url+where+date+body>60.
// Same logic as src/bot/index.ts::autoFeatureHeuristic: bucket-winner by score,
// per-(source,month) cap also by score. Operates over ALL bot posts (featured
// or not) since we may want to swap in better unfeatured candidates.
const pruneSql = `
  WITH scored AS (
    SELECT id, source, paper, month_key, posted_at,
           featured, feature_locked,
           (CASE WHEN url IS NOT NULL AND url != '' THEN 1 ELSE 0 END
          + CASE WHEN where_text IS NOT NULL AND where_text != '' THEN 1 ELSE 0 END
          + CASE WHEN date_text IS NOT NULL AND date_text != '' THEN 1 ELSE 0 END
          + CASE WHEN LENGTH(COALESCE(body, '')) > 60 THEN 1 ELSE 0 END) AS score
      FROM posts
     WHERE hidden_at IS NULL
       AND source LIKE 'bot:%'
       AND source != 'bot:sf-tentpole'
  ),
  locked_buckets AS (
    SELECT DISTINCT source, paper, month_key
      FROM scored
     WHERE feature_locked = 1 AND featured = 1
  ),
  bucket_best AS (
    SELECT s.id, s.source, s.paper, s.month_key, s.score,
           ROW_NUMBER() OVER (PARTITION BY s.source, s.paper, s.month_key
                              ORDER BY s.score DESC, s.posted_at DESC, s.id ASC) AS rn
      FROM scored s
      LEFT JOIN locked_buckets lb
        ON lb.source = s.source AND lb.paper = s.paper AND lb.month_key = s.month_key
     WHERE s.feature_locked = 0 AND s.score >= 3 AND lb.source IS NULL
  ),
  bucket_winners AS (
    SELECT id, source, month_key, score FROM bucket_best WHERE rn = 1
  ),
  desired AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY source, month_key
                              ORDER BY score DESC, id ASC) AS rn_month
      FROM bucket_winners
  )
  UPDATE posts SET featured = 0
   WHERE source LIKE 'bot:%'
     AND source != 'bot:sf-tentpole'
     AND hidden_at IS NULL
     AND featured = 1
     AND feature_locked = 0
     AND id NOT IN (
       SELECT id FROM desired WHERE rn_month <= ${FEATURE_CAP_PER_MONTH}
     )
`;
const prune = await execNoQuery(pruneSql);
console.log(`\n→ unfeatured ${prune.changes} posts`);

// Upgrade pass: promote any current-unfeatured posts that the new shape
// expects to be featured (e.g. a higher-scoring 19hz post that lost out to a
// lower-scoring one in the old ID-ordered cap).
const upgradeSql = `
  WITH scored AS (
    SELECT id, source, paper, month_key, posted_at, featured, feature_locked,
           (CASE WHEN url IS NOT NULL AND url != '' THEN 1 ELSE 0 END
          + CASE WHEN where_text IS NOT NULL AND where_text != '' THEN 1 ELSE 0 END
          + CASE WHEN date_text IS NOT NULL AND date_text != '' THEN 1 ELSE 0 END
          + CASE WHEN LENGTH(COALESCE(body, '')) > 60 THEN 1 ELSE 0 END) AS score
      FROM posts
     WHERE hidden_at IS NULL
       AND source LIKE 'bot:%'
       AND source != 'bot:sf-tentpole'
  ),
  locked_buckets AS (
    SELECT DISTINCT source, paper, month_key FROM scored
     WHERE feature_locked = 1 AND featured = 1
  ),
  bucket_best AS (
    SELECT s.id, s.source, s.paper, s.month_key, s.score,
           ROW_NUMBER() OVER (PARTITION BY s.source, s.paper, s.month_key
                              ORDER BY s.score DESC, s.posted_at DESC, s.id ASC) AS rn
      FROM scored s
      LEFT JOIN locked_buckets lb
        ON lb.source = s.source AND lb.paper = s.paper AND lb.month_key = s.month_key
     WHERE s.feature_locked = 0 AND s.score >= 3 AND lb.source IS NULL
  ),
  bucket_winners AS (
    SELECT id, source, month_key, score FROM bucket_best WHERE rn = 1
  ),
  desired AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY source, month_key
                              ORDER BY score DESC, id ASC) AS rn_month
      FROM bucket_winners
  )
  UPDATE posts SET featured = 1
   WHERE featured = 0
     AND feature_locked = 0
     AND id IN (SELECT id FROM desired WHERE rn_month <= ${FEATURE_CAP_PER_MONTH})
`;
const upgrade = await execNoQuery(upgradeSql);
console.log(`→ featured ${upgrade.changes} better candidates`);

const after = await query(`
  SELECT source, COUNT(*) AS n
    FROM posts
   WHERE featured = 1 AND hidden_at IS NULL
   GROUP BY source ORDER BY n DESC
`);
console.log('\nfeatured after:');
for (const r of after) console.log(`  ${r.source.padEnd(20)} ${r.n}`);

// ---------- step 2: all_day backfill ----------

console.log(`\n# step 2: set events.all_day on date-only sources\n`);

// funcheap: every title-derived date is noon-local with no time info.
const f = await execNoQuery(`UPDATE events SET all_day = 1 WHERE source = 'funcheap' AND all_day = 0`);
console.log(`funcheap        → ${f.changes} marked all-day`);

// sf-tentpole: synthetic noon placeholder.
const t = await execNoQuery(`UPDATE events SET all_day = 1 WHERE source = 'sf-tentpole' AND all_day = 0`);
console.log(`sf-tentpole     → ${t.changes} marked all-day`);

// our415: only when raw_json had no start_time. Extract via JSON1.
// our415 sometimes stores start_time as null, empty, or missing entirely.
// Treat any of those as "no time known".
const o = await execNoQuery(`
  UPDATE events SET all_day = 1
   WHERE source = 'our415'
     AND all_day = 0
     AND COALESCE(NULLIF(TRIM(json_extract(raw_json, '$.start_time')), ''), '') = ''
`);
console.log(`our415          → ${o.changes} marked all-day (rows without start_time)`);

console.log(`\n✓ done (${remote ? 'production' : 'local'}${dryRun ? ', dry-run' : ''})`);
