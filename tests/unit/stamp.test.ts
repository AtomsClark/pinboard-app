import { describe, it, expect } from 'vitest';
import { initialsFor, fallbackStampDataUri, stampUrlFor } from '../../src/lib/stamp.ts';

describe('initialsFor', () => {
  it('returns first letters of first two words', () => {
    expect(initialsFor(null, 'Adams Clark')).toBe('AC');
    expect(initialsFor(null, 'jane smith-doe')).toBe('JS');
  });

  it('falls back to first two chars of single-word names', () => {
    expect(initialsFor('claude', null)).toBe('CL');
    expect(initialsFor(null, 'Mona')).toBe('MO');
  });

  it('prefers display name over username', () => {
    expect(initialsFor('jdoe', 'Jane Doe')).toBe('JD');
  });

  it('handles empty input gracefully', () => {
    expect(initialsFor(null, null)).toBe('?');
    expect(initialsFor('', '')).toBe('?');
  });
});

describe('fallbackStampDataUri', () => {
  it('returns an SVG data URI', () => {
    const uri = fallbackStampDataUri('adams', 'Adams');
    expect(uri.startsWith('data:image/svg+xml;utf8,')).toBe(true);
    const decoded = decodeURIComponent(uri.slice('data:image/svg+xml;utf8,'.length));
    expect(decoded).toContain('<svg');
    expect(decoded).toContain('viewBox="0 0 64 64"');
  });

  it('is deterministic for the same input', () => {
    const a = fallbackStampDataUri('alice', null);
    const b = fallbackStampDataUri('alice', null);
    expect(a).toBe(b);
  });

  it('produces different output for different usernames', () => {
    const a = fallbackStampDataUri('alice', null);
    const b = fallbackStampDataUri('bob', null);
    expect(a).not.toBe(b);
  });
});

describe('stampUrlFor', () => {
  it('uses avatar_url when set', () => {
    const url = stampUrlFor({ username: 'a', display_name: null, avatar_url: '/i/abc.jpg' });
    expect(url).toBe('/i/abc.jpg');
  });

  it('falls back to identicon when avatar_url is null', () => {
    const url = stampUrlFor({ username: 'a', display_name: null, avatar_url: null });
    expect(url.startsWith('data:image/svg+xml')).toBe(true);
  });

  it('falls back when avatar_url is empty string', () => {
    const url = stampUrlFor({ username: 'a', display_name: null, avatar_url: '' });
    expect(url.startsWith('data:image/svg+xml')).toBe(true);
  });
});
