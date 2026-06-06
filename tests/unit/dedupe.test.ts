import { describe, it, expect } from 'vitest';
import { dupeSearchTerm } from '../../src/lib/dedupe.ts';

describe('dupeSearchTerm — significant prefix used to find near-duplicate cards', () => {
  it('lowercases and keeps the first few significant words', () => {
    expect(dupeSearchTerm('Bay to Breakers 2026 Footrace')).toBe('bay to breakers');
  });

  it('uses a needle that stays a substring when the imported title is longer', () => {
    // The common dupe shape: existing "Test Duplicate Show", import adds a
    // trailing word. The 3-word needle must still match the shorter existing title.
    const needle = dupeSearchTerm('Test Duplicate Show tonight')!;
    expect('test duplicate show'.includes(needle)).toBe(true);
  });

  it('strips punctuation and collapses whitespace', () => {
    expect(dupeSearchTerm('  Pride!!  Parade   &  Festival ')).toBe('pride parade festival');
  });

  it('returns null for titles too short to be a useful needle', () => {
    expect(dupeSearchTerm('Hi')).toBeNull();
    expect(dupeSearchTerm('   ')).toBeNull();
    expect(dupeSearchTerm('')).toBeNull();
  });

  it('handles a single long word', () => {
    expect(dupeSearchTerm('Carnaval')).toBe('carnaval');
  });
});
