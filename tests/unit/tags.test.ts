import { describe, it, expect } from 'vitest';
import { extractTags, normalizeTag, isNeighborhoodTag } from '../../src/lib/tags.ts';

describe('extractTags', () => {
  it('extracts a neighborhood tag from venue text', () => {
    const tags = extractTags('Concert at The Chapel · Mission District');
    expect(tags).toContain('mission');
  });

  it('extracts multiple neighborhood tags when text spans more than one', () => {
    const tags = extractTags('Drag brunch in the Castro then afterparty in SoMa');
    expect(tags).toContain('castro');
    expect(tags).toContain('soma');
  });

  it('extracts topic tags from title body', () => {
    const tags = extractTags('Pride parade through downtown SF — drag show after');
    expect(tags).toContain('pride');
    expect(tags).toContain('parade');
    expect(tags).toContain('drag');
  });

  it('returns no tags for plain text with no matches', () => {
    const tags = extractTags('A quiet meeting about nothing in particular');
    expect(tags).toEqual([]);
  });

  it('de-duplicates tags', () => {
    const tags = extractTags('Mission Mission Mission lowriders cruising the Mission');
    expect(tags.filter((t) => t === 'mission')).toHaveLength(1);
  });
});

describe('normalizeTag', () => {
  it('lowercases input', () => {
    expect(normalizeTag('CASTRO')).toBe('castro');
  });

  it('replaces whitespace with hyphens', () => {
    expect(normalizeTag('Lower Haight')).toBe('lower-haight');
  });

  it('strips disallowed characters (underscores included)', () => {
    expect(normalizeTag('foo!@#$%^&*()bar')).toBe('foobar');
    expect(normalizeTag('Some_Tag')).toBe('sometag');
  });

  it('returns null for empty or whitespace input', () => {
    expect(normalizeTag('')).toBeNull();
    expect(normalizeTag('   ')).toBeNull();
  });

  it('rejects tags longer than the 32-char cap', () => {
    const longTag = 'x'.repeat(60);
    expect(normalizeTag(longTag)).toBeNull();
  });

  it('accepts tags up to the 32-char limit', () => {
    const ok = 'x'.repeat(32);
    expect(normalizeTag(ok)).toBe(ok);
  });
});

describe('isNeighborhoodTag', () => {
  it('identifies known neighborhoods', () => {
    expect(isNeighborhoodTag('mission')).toBe(true);
    expect(isNeighborhoodTag('castro')).toBe(true);
    expect(isNeighborhoodTag('soma')).toBe(true);
  });

  it('rejects topics', () => {
    expect(isNeighborhoodTag('drag')).toBe(false);
    expect(isNeighborhoodTag('lowrider')).toBe(false);
  });

  it('rejects unknown tags', () => {
    expect(isNeighborhoodTag('made-up')).toBe(false);
  });
});
