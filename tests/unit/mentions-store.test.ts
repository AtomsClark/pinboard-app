import { describe, it, expect } from 'vitest';
import { recordMentions, clearPostBodyMentions } from '../../src/lib/social.ts';

// Recording D1 stub: resolves usernames from `users`, captures batched inserts
// and run() calls.
function stubDb(users: Record<string, string>) {
  const inserts: any[][] = [];
  const runs: { sql: string; args: any[] }[] = [];
  const db: any = {
    prepare(sql: string) {
      return {
        bind(...args: any[]) {
          return {
            async all() {
              const hits = args
                .filter((a) => a in users)
                .map((u) => ({ id: users[u], username: u }));
              return { results: hits };
            },
            async run() { runs.push({ sql, args }); },
            __sql: sql, __args: args,
          };
        },
      };
    },
    async batch(stmts: any[]) { for (const s of stmts) inserts.push(s.__args); },
  };
  return { db, inserts, runs };
}

describe('recordMentions', () => {
  it('inserts one row per resolved username, skipping unknown + self', async () => {
    const { db, inserts } = stubDb({ alice: 'u-alice', bob: 'u-bob' });
    await recordMentions(db, {
      postId: 'p1', commentId: 'c1', byUserId: 'u-bob',
      usernames: ['alice', 'bob', 'ghost'],
    });
    expect(inserts).toHaveLength(1);
    const row = inserts[0]; // id, post_id, comment_id, mentioned_user_id, mentioned_by, created_at
    expect(row[1]).toBe('p1');
    expect(row[2]).toBe('c1');
    expect(row[3]).toBe('u-alice');
    expect(row[4]).toBe('u-bob');
  });

  it('no-ops when there are no usernames', async () => {
    const { db, inserts } = stubDb({ alice: 'u-alice' });
    await recordMentions(db, { postId: 'p1', commentId: null, byUserId: 'u-x', usernames: [] });
    expect(inserts).toHaveLength(0);
  });
});

describe('clearPostBodyMentions', () => {
  it('deletes only the post-body mentions for a post', async () => {
    const { db, runs } = stubDb({});
    await clearPostBodyMentions(db, 'p1');
    expect(runs).toHaveLength(1);
    expect(runs[0].sql).toContain('DELETE FROM mentions');
    expect(runs[0].sql).toContain('comment_id IS NULL');
    expect(runs[0].args).toEqual(['p1']);
  });
});
