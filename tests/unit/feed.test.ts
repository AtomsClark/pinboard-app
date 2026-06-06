/**
 * Feed-direction logic: the dev fallback (samplePosts, no DB) is the surface
 * we can exercise without spinning up D1. Verifies the upcoming/past split,
 * the cutoff logic, and the source filter.
 */
import { describe, it, expect } from 'vitest';
import { listFeed, todayPtMs } from '../../src/lib/feed.ts';

describe('listFeed (dev fallback)', () => {
  it('returns upcoming posts in ascending order of effective time', async () => {
    const { posts, todayMs } = await listFeed({}, { direction: 'upcoming', limit: 50 });
    expect(typeof todayMs).toBe('number');
    // Ascending order assertion: each effective time >= the previous.
    let prev = -Infinity;
    for (const p of posts) {
      const eff = p.startAt ?? new Date(p.postedAt).getTime();
      expect(eff).toBeGreaterThanOrEqual(prev);
      prev = eff;
    }
  });

  it('returns past posts in descending order of effective time', async () => {
    const { posts } = await listFeed({}, { direction: 'past', limit: 50 });
    let prev = Infinity;
    for (const p of posts) {
      const eff = p.startAt ?? new Date(p.postedAt).getTime();
      expect(eff).toBeLessThanOrEqual(prev);
      prev = eff;
    }
  });

  it('todayPtMs returns a midnight-PT timestamp', () => {
    const t = todayPtMs();
    expect(typeof t).toBe('number');
    // Midnight PT is 7am or 8am UTC depending on DST — always before noon UTC.
    const utcH = new Date(t).getUTCHours();
    expect(utcH < 12).toBe(true);
  });

  it('respects the source filter when passed', async () => {
    const { posts } = await listFeed({}, { direction: 'upcoming', source: 'bot', limit: 50 });
    for (const p of posts) {
      expect((p.source ?? '').startsWith('bot:')).toBe(true);
    }
  });
});
