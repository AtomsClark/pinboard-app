import { describe, it, expect } from 'vitest';
import { crossPinsForBoards } from '../../src/lib/boards.ts';

function stubDb(rows: { board_slug: string; post_id: string }[]) {
  return {
    prepare(_sql: string) {
      return {
        bind(..._args: any[]) {
          return { async all() { return { results: rows }; } };
        },
      };
    },
  } as any;
}

describe('crossPinsForBoards', () => {
  it('returns a set of "postId:boardSlug" keys', async () => {
    const db = stubDb([
      { board_slug: 'adamsclark', post_id: 'p1' },
      { board_slug: 'leggo', post_id: 'p2' },
    ]);
    const set = await crossPinsForBoards(db, ['adamsclark', 'leggo']);
    expect(set.has('p1:adamsclark')).toBe(true);
    expect(set.has('p2:leggo')).toBe(true);
    expect(set.has('p1:leggo')).toBe(false);
  });
  it('returns an empty set for no slugs (no query)', async () => {
    const db = stubDb([]);
    const set = await crossPinsForBoards(db, []);
    expect(set.size).toBe(0);
  });
});
