import { describe, it, expect } from 'vitest';
import { checkOwnership } from '../../src/pages/api/posts/[id].ts';

// Minimal D1 stub: prepare().bind().first() resolves to the given row.
function stubDb(row: unknown) {
  return {
    prepare: () => ({
      bind: () => ({ first: async () => row }),
    }),
  } as any;
}

const manualRow = (createdBy: string | null, editToken: string | null) => ({
  edit_token: editToken, source: 'manual', created_by: createdBy,
});

describe('checkOwnership — who may edit/delete a post', () => {
  it('404s when the post does not exist', async () => {
    const r = await checkOwnership(stubDb(null), 'x', null, null);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
  });

  it('refuses to edit bot posts', async () => {
    const r = await checkOwnership(
      stubDb({ edit_token: null, source: 'bot:funcheap', created_by: null }),
      'x', { id: 'admin1', role: 'admin' }, null,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it('lets an admin edit any manual post', async () => {
    const r = await checkOwnership(stubDb(manualRow('alice', null)), 'x', { id: 'admin1', role: 'admin' }, null);
    expect(r.ok).toBe(true);
  });

  it('lets the owner edit their own post', async () => {
    const r = await checkOwnership(stubDb(manualRow('alice', null)), 'x', { id: 'alice', role: 'user' }, null);
    expect(r.ok).toBe(true);
  });

  it('BLOCKS a different signed-in user from editing someone elses post (IDOR guard)', async () => {
    const r = await checkOwnership(stubDb(manualRow('alice', 'tok-abc')), 'x', { id: 'mallory', role: 'user' }, null);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it('BLOCKS a wrong edit-token', async () => {
    const r = await checkOwnership(stubDb(manualRow(null, 'tok-abc')), 'x', null, 'tok-WRONG');
    expect(r.ok).toBe(false);
  });

  it('accepts the matching legacy edit-token', async () => {
    const r = await checkOwnership(stubDb(manualRow(null, 'tok-abc')), 'x', null, 'tok-abc');
    expect(r.ok).toBe(true);
  });
});
