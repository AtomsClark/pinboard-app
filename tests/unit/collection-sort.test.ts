import { describe, it, expect } from 'vitest';
import { compareCollection } from '../../src/lib/posts.ts';

const NOW = 1_000_000;
// Posts carry `startAt` (ms) and `postedAt` (ISO string); the comparator keys on
// startAt, falling back to postedAt when there's no event time.
const p = (startAt: number | undefined, postedAt = '2020-01-01T00:00:00.000Z') => ({ startAt, postedAt });

describe('compareCollection', () => {
  it('puts upcoming events before past events', () => {
    const upcoming = p(NOW + 5000);
    const past = p(NOW - 5000);
    expect(compareCollection(upcoming, past, NOW)).toBeLessThan(0);
    expect(compareCollection(past, upcoming, NOW)).toBeGreaterThan(0);
  });
  it('orders upcoming soonest-first', () => {
    expect(compareCollection(p(NOW + 1000), p(NOW + 9000), NOW)).toBeLessThan(0);
  });
  it('orders past most-recent-first', () => {
    expect(compareCollection(p(NOW - 1000), p(NOW - 9000), NOW)).toBeLessThan(0);
  });
  it('falls back to postedAt when startAt is missing', () => {
    const a = p(undefined, new Date(NOW + 2000).toISOString());
    const b = p(undefined, new Date(NOW - 2000).toISOString());
    expect(compareCollection(a, b, NOW)).toBeLessThan(0); // a upcoming, b past
  });
});
