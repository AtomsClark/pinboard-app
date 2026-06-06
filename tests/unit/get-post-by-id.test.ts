import { describe, it, expect } from 'vitest';
import { getPostById } from '../../src/lib/feed.ts';

// Stub D1: the main post SELECT returns one row; the tag SELECT returns tags.
function stubLocals(postRow: any, tagRows: { post_id: string; tag: string }[]) {
  const db: any = {
    prepare(sql: string) {
      return {
        bind() {
          return {
            async all() {
              if (sql.includes('FROM posts p')) return { results: postRow ? [postRow] : [] };
              if (sql.includes('FROM post_tags')) return { results: tagRows };
              return { results: [] };
            },
          };
        },
      };
    },
  };
  return { runtime: { env: { DB: db } } } as any;
}

const row = {
  id: 'p1', source: 'manual', paper: 'a4', color: null, pin: 'red',
  title: 'Bonfire', body: 'come thru', date_text: 'Sat', where_text: 'OB',
  url: null, image: null, caption: null, receipt_vendor: null, receipt_total: null,
  receipt_items_json: null, posted_at: 0, hidden_at: null, month_key: '2026-06',
  featured: 1, feature_locked: 0, created_by: null, image_position: null,
  start_at: null, end_at: null, all_day: null, effective_at: 0,
  author_username: null, author_display_name: null, recurrence: null,
  recurrence_until: null, next_occurrence_at: null, sort_at: 0,
};

describe('getPostById', () => {
  it('returns the hydrated post with tags in insertion order', async () => {
    const locals = stubLocals(row, [
      { post_id: 'p1', tag: 'mission' },
      { post_id: 'p1', tag: 'bonfire' },
    ]);
    const post = await getPostById(locals, 'p1');
    expect(post?.id).toBe('p1');
    expect(post?.title).toBe('Bonfire');
    expect(post?.featured).toBe(true);
    expect(post?.tags).toEqual(['mission', 'bonfire']);
  });
  it('returns null when not found', async () => {
    const locals = stubLocals(null, []);
    expect(await getPostById(locals, 'nope')).toBeNull();
  });
  it('rolls a recurring card\'s displayed dates forward to the next occurrence', async () => {
    const start = 1_000_000;
    const end = start + 3_600_000; // 1h duration
    const next = 5_000_000;
    const recurringRow = {
      ...row, recurrence: 'FREQ=WEEKLY', start_at: start, end_at: end, next_occurrence_at: next,
    };
    const post = await getPostById(stubLocals(recurringRow, []), 'p1');
    expect(post?.startAt).toBe(next);
    expect(post?.endAt).toBe(next + 3_600_000);
  });
});
