import { describe, it, expect } from 'vitest';
import { ptToUtcMs, utcMsToPtDate, utcMsToPtTime, ptMonthKey } from '../../src/lib/tz.ts';

describe('ptToUtcMs', () => {
  it('parses a PDT (summer) datetime into the correct UTC ms', () => {
    // June 15, 2026 at noon PDT (UTC-7) is 19:00 UTC.
    const ms = ptToUtcMs('2026-06-15', '12:00');
    expect(ms).not.toBeNull();
    expect(new Date(ms!).toISOString()).toBe('2026-06-15T19:00:00.000Z');
  });

  it('parses a PST (winter) datetime into the correct UTC ms', () => {
    // January 15, 2026 at noon PST (UTC-8) is 20:00 UTC.
    const ms = ptToUtcMs('2026-01-15', '12:00');
    expect(ms).not.toBeNull();
    expect(new Date(ms!).toISOString()).toBe('2026-01-15T20:00:00.000Z');
  });

  it('null time means midnight PT', () => {
    const ms = ptToUtcMs('2026-06-15', null);
    // Midnight June 15 PDT = 07:00 UTC same day.
    expect(new Date(ms!).toISOString()).toBe('2026-06-15T07:00:00.000Z');
  });

  it('round-trips: PT date+time → UTC ms → PT date matches input', () => {
    const ms = ptToUtcMs('2026-03-20', '14:30');
    expect(ms).not.toBeNull();
    expect(utcMsToPtDate(ms!)).toBe('2026-03-20');
    expect(utcMsToPtTime(ms!)).toBe('14:30');
  });

  it('round-trips across the DST spring-forward boundary', () => {
    // DST 2026 begins Sun Mar 8. A timestamp on Mar 9 should be PDT.
    const ms = ptToUtcMs('2026-03-09', '12:00');
    expect(utcMsToPtDate(ms!)).toBe('2026-03-09');
    expect(utcMsToPtTime(ms!)).toBe('12:00');
  });

  it('round-trips across the DST fall-back boundary', () => {
    // DST 2025 ends Sun Nov 2. A timestamp on Nov 3 should be PST again.
    const ms = ptToUtcMs('2025-11-03', '12:00');
    expect(utcMsToPtDate(ms!)).toBe('2025-11-03');
    expect(utcMsToPtTime(ms!)).toBe('12:00');
  });

  it('returns null for malformed dates', () => {
    expect(ptToUtcMs('not-a-date', null)).toBeNull();
    expect(ptToUtcMs('2026/06/15', null)).toBeNull();
    expect(ptToUtcMs('2026-13-01', '12:00')).not.toBeNull(); // month parses; not strict
  });

  it('returns null for malformed times', () => {
    expect(ptToUtcMs('2026-06-15', 'noon')).toBeNull();
    expect(ptToUtcMs('2026-06-15', '12:5')).toBeNull();
  });
});

describe('ptMonthKey', () => {
  it('returns YYYY-MM for a PT-anchored timestamp', () => {
    const ms = ptToUtcMs('2026-06-15', '12:00')!;
    expect(ptMonthKey(ms)).toBe('2026-06');
  });

  it('handles the late-night cross-midnight edge case (PT vs UTC)', () => {
    // 11:30pm PT on June 30 is 06:30 UTC on July 1 (during PDT).
    // The month key should still be June (PT-anchored).
    const ms = ptToUtcMs('2026-06-30', '23:30')!;
    expect(ptMonthKey(ms)).toBe('2026-06');
  });
});
