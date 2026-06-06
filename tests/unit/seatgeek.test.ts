import { describe, it, expect, vi, afterEach } from 'vitest';
import { seatgeekFactory } from '../../src/bot/sources/seatgeek.ts';

afterEach(() => { vi.restoreAllMocks(); });

const OFFSETS_LENGTH = 5; // must match OFFSETS array in seatgeek.ts

/** Build a mock SeatGeek events page with `n` events starting at id `base`. */
function mockPage(ids: number[], datetimeLocal = '2026-08-15T20:00:00') {
  return {
    events: ids.map((id) => ({
      id,
      title: `Show ${id}`,
      datetime_local: datetimeLocal,
      type: 'concert',
      performers: [],
      venue: { name: 'Venue', city: 'San Francisco' },
      url: 'https://seatgeek.com/x',
    })),
  };
}

function jsonResponse(body: object) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('seatgeekFactory', () => {
  it('disabled gate: enabled === false when SEATGEEK_CLIENT_ID absent', () => {
    expect(seatgeekFactory({}).enabled).toBe(false);
    expect(seatgeekFactory().enabled).toBe(false);
  });

  it('enabled when SEATGEEK_CLIENT_ID is present', () => {
    expect(seatgeekFactory({ SEATGEEK_CLIENT_ID: 'test' }).enabled).toBe(true);
  });

  it('issues exactly OFFSETS.length (5) requests', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(jsonResponse(mockPage([1, 2, 3])))
    );
    vi.stubGlobal('fetch', fetchMock);

    const src = seatgeekFactory({ SEATGEEK_CLIENT_ID: 'test' });
    await src.fetch();

    expect(fetchMock).toHaveBeenCalledTimes(OFFSETS_LENGTH);
  });

  it('staggered gte dates increase across windows; last ~110 days after first', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(jsonResponse(mockPage([])))
    );
    vi.stubGlobal('fetch', fetchMock);

    const before = new Date();
    const src = seatgeekFactory({ SEATGEEK_CLIENT_ID: 'test' });
    await src.fetch();
    const after = new Date();

    const gtes = fetchMock.mock.calls.map((call) => {
      const u = new URL(call[0] as string);
      return u.searchParams.get('datetime_local.gte')!;
    });

    // Each gte must be strictly after the previous one.
    for (let i = 1; i < gtes.length; i++) {
      expect(new Date(gtes[i]).getTime()).toBeGreaterThan(new Date(gtes[i - 1]).getTime());
    }

    // First gte ≈ today (within the 1-second window of the test run).
    const firstGte = new Date(gtes[0]).getTime();
    // gte is a UTC date string (toISOString), so compare against UTC midnight —
    // the runner's LOCAL midnight diverges from it in non-UTC zones and flakes.
    const beforeUtcMidnight = Date.UTC(before.getUTCFullYear(), before.getUTCMonth(), before.getUTCDate());
    expect(firstGte).toBeGreaterThanOrEqual(beforeUtcMidnight);
    expect(firstGte).toBeLessThanOrEqual(after.getTime() + 24 * 60 * 60 * 1000);

    // Last gte should be ~110 days after the first (within a ±1-day tolerance).
    const dayDiff =
      (new Date(gtes[gtes.length - 1]).getTime() - new Date(gtes[0]).getTime()) /
      (24 * 60 * 60 * 1000);
    expect(dayDiff).toBeGreaterThanOrEqual(109);
    expect(dayDiff).toBeLessThanOrEqual(111);
  });

  it('dedupes overlapping events across windows', async () => {
    // Window k returns ids [k*10+1 .. k*10+16] (overlaps with adjacent windows).
    let callCount = 0;
    const fetchMock = vi.fn().mockImplementation(() => {
      const base = callCount * 10 + 1;
      const ids = Array.from({ length: 16 }, (_, i) => base + i);
      callCount++;
      return Promise.resolve(jsonResponse(mockPage(ids)));
    });
    vi.stubGlobal('fetch', fetchMock);

    const src = seatgeekFactory({ SEATGEEK_CLIENT_ID: 'test' });
    const events = await src.fetch();

    // Compute expected unique id set across all 5 windows.
    const allIds = new Set<number>();
    for (let k = 0; k < OFFSETS_LENGTH; k++) {
      for (let i = 0; i < 16; i++) allIds.add(k * 10 + 1 + i);
    }

    const externalIds = events.map((e) => e.externalId);
    // No duplicates.
    expect(new Set(externalIds).size).toBe(externalIds.length);
    // Count equals unique id set size.
    expect(externalIds.length).toBe(allIds.size);
  });

  it('future events survive mapping (datetime_local months out)', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(jsonResponse(mockPage([42], '2026-09-20T20:00:00')))
    );
    vi.stubGlobal('fetch', fetchMock);

    const src = seatgeekFactory({ SEATGEEK_CLIENT_ID: 'test' });
    const events = await src.fetch();

    expect(events.some((e) => e.externalId === '42')).toBe(true);
    // startAt should correspond to 2026-09-20.
    const ev = events.find((e) => e.externalId === '42')!;
    expect(new Date(ev.startAt).getFullYear()).toBe(2026);
    expect(new Date(ev.startAt).getMonth()).toBe(8); // September = 8
  });

  it('throws on non-OK HTTP response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);

    const src = seatgeekFactory({ SEATGEEK_CLIENT_ID: 'test' });
    await expect(src.fetch()).rejects.toThrow('seatgeek HTTP 429');
  });
});
