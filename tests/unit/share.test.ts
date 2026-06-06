import { describe, it, expect } from 'vitest';
import { shareView, shareOgDescription } from '../../src/lib/share.ts';
import type { Post } from '../../src/lib/posts.ts';

const base = (over: Partial<Post> = {}): Post => ({
  id: 'p1', source: 'manual', paper: 'a4', color: null, pin: 'red',
  title: 'Bonfire', body: 'come thru', date: 'Sat · 8pm', where: 'Ocean Beach',
  url: null, image: null, featured: true, postedAt: '2026-06-02',
  ...(over as any),
});

describe('shareView', () => {
  it('not found when no post', () => {
    expect(shareView(null, false)).toEqual({ kind: 'notfound' });
    expect(shareView(null, true)).toEqual({ kind: 'notfound' });
  });
  it('member sees full experience on any card', () => {
    expect(shareView(base({ featured: false }), true)).toEqual({ kind: 'member' });
    expect(shareView(base({ featured: true }), true)).toEqual({ kind: 'member' });
  });
  it('anon sees public preview only for featured cards', () => {
    expect(shareView(base({ featured: true }), false)).toEqual({ kind: 'public' });
  });
  it('anon is sent to login for unfeatured cards', () => {
    expect(shareView(base({ featured: false }), false)).toEqual({ kind: 'login' });
  });
});

describe('shareOgDescription', () => {
  it('joins date/where then body, clamped', () => {
    expect(shareOgDescription(base())).toBe('Sat · 8pm · Ocean Beach — come thru');
  });
  it('falls back when empty', () => {
    expect(shareOgDescription(base({ date: null, where: null, body: null }))).toBe('A card on pinboard.');
  });
});
