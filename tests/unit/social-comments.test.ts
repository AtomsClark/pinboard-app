import { describe, it, expect } from 'vitest';
import { editComment } from '../../src/lib/social.ts';

// Minimal D1 stub modelling the two statements editComment uses:
//   SELECT user_id FROM comments WHERE id = ?
//   UPDATE comments SET body = ?, edited_at = ? WHERE id = ?
function stubDb(seed: { id: string; user_id: string; body: string } | null) {
  const row = seed ? { ...seed, edited_at: null as number | null } : null;
  const db: any = {
    prepare(sql: string) {
      return {
        bind(...args: any[]) {
          return {
            async first() {
              if (sql.startsWith('SELECT user_id FROM comments')) {
                return row ? { user_id: row.user_id } : null;
              }
              return null;
            },
            async run() {
              if (sql.startsWith('UPDATE comments SET body')) {
                if (row) { row.body = args[0]; row.edited_at = args[1]; }
              }
            },
          };
        },
      };
    },
  };
  return { db, row };
}

describe('editComment', () => {
  it('lets the author edit and stamps edited_at', async () => {
    const { db, row } = stubDb({ id: 'c1', user_id: 'u1', body: 'old' });
    const res = await editComment(db, 'c1', 'u1', 'new body');
    expect(res).toEqual({ ok: true });
    expect(row!.body).toBe('new body');
    expect(typeof row!.edited_at).toBe('number');
  });

  it('refuses a non-author with 403 and does not change the row', async () => {
    const { db, row } = stubDb({ id: 'c1', user_id: 'u1', body: 'old' });
    const res = await editComment(db, 'c1', 'someone-else', 'hax');
    expect(res).toEqual({ ok: false, status: 403 });
    expect(row!.body).toBe('old');
    expect(row!.edited_at).toBeNull();
  });

  it('returns 404 when the comment does not exist', async () => {
    const { db } = stubDb(null);
    const res = await editComment(db, 'missing', 'u1', 'x');
    expect(res).toEqual({ ok: false, status: 404 });
  });
});
