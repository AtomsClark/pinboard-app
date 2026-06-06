import { describe, it, expect } from 'vitest';
import { findBoardByShareToken, mintBoardShareToken, ensureBoardShareToken } from '../../src/lib/boards.ts';

// Stub: one boards row keyed by slug; supports the SELECT-by-token, SELECT-by-slug
// (findBoard), and UPDATE share_token statements these functions issue.
function stubDb(seed: { slug: string; share_token: string | null }) {
  const row: any = { slug: seed.slug, name: seed.slug, description: null, kind: 'personal', owner_id: 'u1', created_at: 0, share_token: seed.share_token };
  const db: any = {
    prepare(sql: string) {
      return {
        bind(...args: any[]) {
          return {
            async first() {
              if (sql.includes('WHERE share_token')) return row.share_token === args[0] ? row : null;
              if (sql.includes('WHERE slug')) return row.slug === args[0] ? row : null;
              return null;
            },
            async run() {
              if (sql.startsWith('UPDATE boards SET share_token')) row.share_token = args[0];
            },
          };
        },
      };
    },
  };
  return { db, row };
}

describe('board share token', () => {
  it('mintBoardShareToken sets and returns a non-empty token', async () => {
    const { db, row } = stubDb({ slug: 'adamsclark', share_token: null });
    const t = await mintBoardShareToken(db, 'adamsclark');
    expect(t).toBeTruthy();
    expect(row.share_token).toBe(t);
  });
  it('findBoardByShareToken resolves the board for its token', async () => {
    const { db } = stubDb({ slug: 'adamsclark', share_token: 'tok123' });
    const b = await findBoardByShareToken(db, 'tok123');
    expect(b?.slug).toBe('adamsclark');
    expect(await findBoardByShareToken(db, 'nope')).toBeNull();
    expect(await findBoardByShareToken(db, '')).toBeNull();
  });
  it('ensureBoardShareToken reuses an existing token, mints when absent', async () => {
    const existing = stubDb({ slug: 'adamsclark', share_token: 'keep-me' });
    expect(await ensureBoardShareToken(existing.db, 'adamsclark')).toBe('keep-me');
    const fresh = stubDb({ slug: 'adamsclark', share_token: null });
    const t = await ensureBoardShareToken(fresh.db, 'adamsclark');
    expect(t).toBeTruthy();
    expect(fresh.row.share_token).toBe(t);
  });
});
