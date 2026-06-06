import { describe, it, expect } from 'vitest';
import { createUser, MEMBER_INVITE_BUDGET, inviteConsumesBudget, remainingInviteBudget, inviteStatus, listInvitesByIssuer } from '../../src/lib/auth.ts';
import type { Invite } from '../../src/lib/auth.ts';

// Minimal D1 stub: capture the users INSERT bind args.
function stubDb() {
  const users: any[] = [];
  const db: any = {
    prepare(sql: string) {
      return {
        bind: (...a: any[]) => ({
          run: async () => {
            if (sql.includes('INSERT INTO users')) {
              users.push({ id: a[0], email: a[1], role: a[2], ics_token: a[3], created_at: a[4], invited_via: a[5] });
            }
          },
        }),
      };
    },
  };
  return { db, users };
}

describe('createUser invited_via', () => {
  it('records the redeemed invite code on the create path', async () => {
    const { db, users } = stubDb();
    const u = await createUser(db, 'New@Example.com', { invitedVia: 'abc123' });
    expect(users[0].invited_via).toBe('abc123');
    expect(users[0].email).toBe('new@example.com');
    expect(u.invited_via).toBe('abc123');
  });

  it('defaults invited_via to null', async () => {
    const { db, users } = stubDb();
    const u = await createUser(db, 'x@y.com');
    expect(users[0].invited_via).toBeNull();
    expect(u.invited_via).toBeNull();
  });
});

function invite(over: Partial<Invite> = {}): Invite {
  return { code: 'c', kind: 'single', issued_by: 'u1', label: null, created_at: 0, expires_at: null, max_uses: 1, used_count: 0, ...over };
}

describe('inviteConsumesBudget', () => {
  it('pending invite holds a slot', () => expect(inviteConsumesBudget(invite())).toBe(true));
  it('redeemed invite holds a slot', () => expect(inviteConsumesBudget(invite({ used_count: 1, max_uses: 1 }))).toBe(true));
  it('revoked-while-unused frees its slot', () => expect(inviteConsumesBudget(invite({ used_count: 0, max_uses: 0 }))).toBe(false));
});

describe('remainingInviteBudget', () => {
  it('is the full budget when none issued', () => expect(remainingInviteBudget([])).toBe(MEMBER_INVITE_BUDGET));
  it('subtracts only consuming invites', () => {
    const list = [invite(), invite({ used_count: 1, max_uses: 1 }), invite({ used_count: 0, max_uses: 0 })];
    expect(remainingInviteBudget(list)).toBe(MEMBER_INVITE_BUDGET - 2);
  });
  it('never goes below zero', () => {
    const list = Array.from({ length: MEMBER_INVITE_BUDGET + 2 }, () => invite());
    expect(remainingInviteBudget(list)).toBe(0);
  });
});

describe('inviteStatus', () => {
  it('redeemed when used', () => expect(inviteStatus(invite({ used_count: 1 }))).toBe('redeemed'));
  it('revoked when unused and zeroed', () => expect(inviteStatus(invite({ used_count: 0, max_uses: 0 }))).toBe('revoked'));
  it('unused otherwise', () => expect(inviteStatus(invite())).toBe('unused'));
});

describe('listInvitesByIssuer', () => {
  it('queries by issuer and returns the joined rows', async () => {
    const rows = [{ code: 'a', issued_by: 'u1', redeemed_username: 'jess', redeemed_display_name: 'Jess' }];
    let sawIssuer: string | null = null;
    const db: any = {
      prepare: (sql: string) => ({
        bind: (...a: any[]) => ({
          all: async () => {
            sawIssuer = a[0];
            return { results: sql.includes('LEFT JOIN users') ? rows : [] };
          },
        }),
      }),
    };
    const res = await listInvitesByIssuer(db, 'u1');
    expect(sawIssuer).toBe('u1');
    expect(res).toEqual(rows);
  });
});
