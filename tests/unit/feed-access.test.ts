import { describe, it, expect } from 'vitest';
import { anonFeedOpts, stripAuthor } from '../../src/lib/feed.ts';
import type { FeedOpts } from '../../src/lib/feed.ts';
import type { Post } from '../../src/data/sample-posts.ts';

describe('anonFeedOpts — clamp the feed to the public wall for anonymous callers', () => {
  it('forces upcoming + featuredOnly and drops every search/discover param', () => {
    const requested: FeedOpts = {
      direction: 'past',
      featuredOnly: false,
      before: 123,
      after: 456,
      source: 'bot',
      q: 'secret',
      qTitle: 'secret',
      qWhere: 'secret',
      paper: 'a4',
      tagsAll: ['mission'],
      limit: 80,
    };
    const safe = anonFeedOpts(requested);
    expect(safe.direction).toBe('upcoming');
    expect(safe.featuredOnly).toBe(true);
    expect(safe.before).toBeUndefined();
    expect(safe.source).toBeUndefined();
    expect(safe.q).toBeUndefined();
    expect(safe.qTitle).toBeUndefined();
    expect(safe.qWhere).toBeUndefined();
    expect(safe.paper).toBeUndefined();
    expect(safe.tagsAll).toBeUndefined();
  });

  it('preserves the upcoming pagination cursor + limit so the public wall can still page', () => {
    const safe = anonFeedOpts({ direction: 'upcoming', after: 999, limit: 50 });
    expect(safe.after).toBe(999);
    expect(safe.limit).toBe(50);
  });
});

describe('stripAuthor — anonymous callers never see who posted', () => {
  it('removes authorUsername + authorDisplay, keeps everything else', () => {
    const p = {
      id: 'x', paper: 'a4', pin: 'red', title: 'T',
      postedAt: new Date().toISOString(), source: 'manual',
      authorUsername: 'alice', authorDisplay: 'Alice',
    } as unknown as Post;
    const out = stripAuthor(p);
    expect(out.authorUsername).toBeUndefined();
    expect(out.authorDisplay).toBeUndefined();
    expect(out.id).toBe('x');
    expect(out.title).toBe('T');
  });
});
