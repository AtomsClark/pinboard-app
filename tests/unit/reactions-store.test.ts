import { describe, it, expect } from 'vitest';
import { REACTION_EMOJI, isAllowedReaction } from '../../src/lib/social.ts';

describe('reaction allowlist', () => {
  it('exposes the fixed six-emoji set', () => {
    expect(REACTION_EMOJI).toEqual(['🔥', '❤️', '😂', '👀', '🎉', '👍']);
  });
  it('accepts allowed emoji', () => {
    expect(isAllowedReaction('🔥')).toBe(true);
    expect(isAllowedReaction('👍')).toBe(true);
  });
  it('rejects anything else', () => {
    expect(isAllowedReaction('💩')).toBe(false);
    expect(isAllowedReaction('')).toBe(false);
    expect(isAllowedReaction('not-an-emoji')).toBe(false);
  });
});

import { toggleReaction, reactionCounts, reactionsByUser } from '../../src/lib/social.ts';

// Minimal D1 stub: an in-memory rows array the prepared statements act on.
function stubDb(initial: { post_id: string; user_id: string; emoji: string }[] = []) {
  const rows = [...initial];
  const db: any = {
    prepare(sql: string) {
      return {
        bind(...args: any[]) {
          return {
            async first() {
              if (sql.startsWith('SELECT 1 FROM reactions')) {
                const [post_id, user_id, emoji] = args;
                return rows.find((r) => r.post_id === post_id && r.user_id === user_id && r.emoji === emoji) ? { 1: 1 } : null;
              }
              return null;
            },
            async run() {
              if (sql.startsWith('DELETE FROM reactions')) {
                const [post_id, user_id, emoji] = args;
                const i = rows.findIndex((r) => r.post_id === post_id && r.user_id === user_id && r.emoji === emoji);
                if (i >= 0) rows.splice(i, 1);
              } else if (sql.startsWith('INSERT INTO reactions')) {
                const [post_id, user_id, emoji] = args;
                rows.push({ post_id, user_id, emoji });
              }
            },
            async all() {
              if (sql.includes('GROUP BY post_id, emoji')) {
                const ids = new Set(args);
                const tally = new Map<string, number>();
                for (const r of rows) if (ids.has(r.post_id)) {
                  const k = `${r.post_id} ${r.emoji}`;
                  tally.set(k, (tally.get(k) ?? 0) + 1);
                }
                const results = [...tally.entries()]
                  .map(([k, n]) => ({ post_id: k.split(' ')[0], emoji: k.split(' ')[1], n }))
                  .sort((a, b) => b.n - a.n);
                return { results };
              }
              if (sql.startsWith('SELECT post_id, emoji FROM reactions WHERE user_id')) {
                const [user_id] = args;
                return { results: rows.filter((r) => r.user_id === user_id).map((r) => ({ post_id: r.post_id, emoji: r.emoji })) };
              }
              return { results: [] };
            },
          };
        },
      };
    },
  };
  return { db, rows };
}

describe('toggleReaction', () => {
  it('adds then removes a reaction', async () => {
    const { db, rows } = stubDb();
    expect(await toggleReaction(db, 'p1', 'u1', '🔥')).toEqual({ reacted: true });
    expect(rows).toHaveLength(1);
    expect(await toggleReaction(db, 'p1', 'u1', '🔥')).toEqual({ reacted: false });
    expect(rows).toHaveLength(0);
  });
});

describe('reactionCounts', () => {
  it('tallies per emoji, sorted by count desc', async () => {
    const { db } = stubDb([
      { post_id: 'p1', user_id: 'a', emoji: '🔥' },
      { post_id: 'p1', user_id: 'b', emoji: '🔥' },
      { post_id: 'p1', user_id: 'c', emoji: '❤️' },
    ]);
    const map = await reactionCounts(db, ['p1']);
    expect(map.get('p1')).toEqual([{ emoji: '🔥', count: 2 }, { emoji: '❤️', count: 1 }]);
  });
  it('returns empty map for no ids', async () => {
    const { db } = stubDb();
    expect((await reactionCounts(db, [])).size).toBe(0);
  });
});

describe('reactionsByUser', () => {
  it('returns a set of "postId:emoji" keys', async () => {
    const { db } = stubDb([
      { post_id: 'p1', user_id: 'u1', emoji: '🔥' },
      { post_id: 'p2', user_id: 'u1', emoji: '👀' },
      { post_id: 'p1', user_id: 'other', emoji: '❤️' },
    ]);
    const set = await reactionsByUser(db, 'u1');
    expect(set).toEqual(new Set(['p1:🔥', 'p2:👀']));
  });
});
