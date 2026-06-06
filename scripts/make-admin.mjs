#!/usr/bin/env node
/**
 * Bootstrap admin: ensure a user row exists for <email> and set role='admin'.
 * Run this once after applying 0009_auth.sql so you can log in and start
 * issuing invites to everyone else.
 *
 * Usage:
 *   node scripts/make-admin.mjs you@example.com
 *   node scripts/make-admin.mjs you@example.com --remote
 *
 * Uses `wrangler d1 execute` so it doesn't need INGEST_SECRET.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const exec = promisify(execFile);
const args = process.argv.slice(2);
const remote = args.includes('--remote');
const flag = remote ? '--remote' : '--local';
const email = (args.find((a) => !a.startsWith('--')) || '').trim().toLowerCase();
const DB = 'pinboard';

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('usage: node scripts/make-admin.mjs <email> [--remote]');
  process.exit(1);
}

function rand(bytes) {
  return randomBytes(bytes).toString('hex');
}

async function run(sql) {
  const dir = await mkdtemp(path.join(tmpdir(), 'mkadmin-'));
  const file = path.join(dir, 'q.sql');
  await writeFile(file, sql);
  try {
    const { stdout, stderr } = await exec('npx', ['wrangler', 'd1', 'execute', DB, flag, '--file', file]);
    if (stderr) process.stderr.write(stderr);
    return stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const id = rand(12);
const ics = rand(24);
const now = Date.now();

// SQLite upsert: insert if new, otherwise promote to admin.
const sql = `
INSERT INTO users (id, email, role, ics_token, created_at)
VALUES ('${id}', '${email}', 'admin', '${ics}', ${now})
ON CONFLICT(email) DO UPDATE SET role = 'admin';
SELECT id, email, role, username, ics_token FROM users WHERE email = '${email}';
`;

const out = await run(sql);
console.log(out);
console.log(`✓ ${email} is admin on ${remote ? 'production' : 'local'} D1`);
console.log(`  next: visit /login, enter ${email}, no invite code needed.`);
