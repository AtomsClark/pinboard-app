import { describe, it, expect } from 'vitest';
import { inviteIsUsable, normalizeEmail, randomToken } from '../../src/lib/auth.ts';
import type { Invite } from '../../src/lib/auth.ts';

function invite(over: Partial<Invite> = {}): Invite {
  return {
    code: 'abc123',
    kind: 'single',
    issued_by: 'admin',
    label: null,
    created_at: Date.now(),
    expires_at: null,
    max_uses: 1,
    used_count: 0,
    ...over,
  };
}

describe('inviteIsUsable', () => {
  it('rejects a null invite', () => {
    expect(inviteIsUsable(null)).toBe(false);
  });

  it('accepts a fresh single-use invite', () => {
    expect(inviteIsUsable(invite())).toBe(true);
  });

  it('rejects a fully-consumed invite', () => {
    expect(inviteIsUsable(invite({ used_count: 1, max_uses: 1 }))).toBe(false);
  });

  it('accepts an open invite with uses remaining', () => {
    expect(inviteIsUsable(invite({ kind: 'open', max_uses: 50, used_count: 49 }))).toBe(true);
  });

  it('rejects an expired invite even with uses remaining', () => {
    expect(inviteIsUsable(invite({ expires_at: Date.now() - 1000 }))).toBe(false);
  });

  it('accepts a never-expiring invite (expires_at null)', () => {
    expect(inviteIsUsable(invite({ expires_at: null }))).toBe(true);
  });
});

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Foo@Bar.COM ')).toBe('foo@bar.com');
  });

  it('coerces nullish input to empty string', () => {
    expect(normalizeEmail(undefined as unknown as string)).toBe('');
  });
});

describe('randomToken', () => {
  it('produces hex of the requested byte length', () => {
    expect(randomToken(8)).toMatch(/^[0-9a-f]{16}$/);
  });

  it('does not collide across calls', () => {
    expect(randomToken()).not.toBe(randomToken());
  });
});
