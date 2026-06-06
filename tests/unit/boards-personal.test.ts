import { describe, it, expect } from 'vitest';
import { ensurePersonalBoard } from '../../src/lib/boards.ts';

// Minimal D1 stub modelling the prepared statements ensurePersonalBoard/createBoard
// touch: a SELECT-by-slug and the two INSERTs (boards + board_members). createBoard
// builds the inserts via db.batch([prepare().bind(), ...]) — the bind() calls run
// synchronously while the array is built, so rows land before batch() is invoked.
function stubDb() {
  const boards: any[] = [];
  const members: any[] = [];
  const db: any = {
    prepare(sql: string) {
      if (sql.includes('INSERT INTO boards')) {
        return {
          bind: (...a: any[]) => {
            boards.push({ slug: a[0], name: a[1], description: a[2], kind: a[3], owner_id: a[4], created_at: a[5] });
            return { run: async () => {} };
          },
        };
      }
      if (sql.includes('INSERT INTO board_members')) {
        return {
          bind: (...a: any[]) => {
            members.push({ board_slug: a[0], user_id: a[1], role: a[2] });
            return { run: async () => {} };
          },
        };
      }
      // SELECT * FROM boards WHERE slug = ?
      return {
        bind: (...a: any[]) => ({
          first: async () => boards.find((b) => b.slug === a[0]) ?? null,
          run: async () => {},
        }),
      };
    },
    batch: async (stmts: any[]) => stmts.map(() => ({})),
  };
  return { db, boards, members };
}

describe('ensurePersonalBoard', () => {
  it('creates a personal board on first call and is idempotent', async () => {
    const { db, boards } = stubDb();
    const a = await ensurePersonalBoard(db, { id: 'u1', username: 'smolbean' });
    expect(a).not.toBeNull();
    expect(boards.filter((b) => b.slug === 'smolbean')).toHaveLength(1);
    const again = await ensurePersonalBoard(db, { id: 'u1', username: 'smolbean' });
    expect(again).not.toBeNull();
    expect(boards.filter((b) => b.slug === 'smolbean')).toHaveLength(1); // no duplicate
  });

  it('refuses a reserved-word username without throwing', async () => {
    const { db, boards } = stubDb();
    const r = await ensurePersonalBoard(db, { id: 'u2', username: 'admin' });
    expect(r).toBeNull();
    expect(boards).toHaveLength(0);
  });
});
