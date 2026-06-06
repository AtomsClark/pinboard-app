import { describe, it, expect } from 'vitest';
import {
  parseMonthKey,
  shiftMonths,
  latestMonthKey,
  isMonthInBounds,
  EARLIEST_MONTH,
  FUTURE_MONTH_HORIZON,
} from '../../src/lib/months.ts';

// Fixed "now" so the horizon math is deterministic.
const NOW = new Date(2026, 4, 29); // 2026-05

describe('parseMonthKey', () => {
  it('parses a valid YYYY-MM key', () => {
    const d = parseMonthKey('2026-05');
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(4);
  });

  it('rejects malformed keys', () => {
    expect(parseMonthKey('2026-5')).toBeNull();
    expect(parseMonthKey('not-a-month')).toBeNull();
    expect(parseMonthKey('2026/05')).toBeNull();
  });

  it('rejects out-of-range months', () => {
    expect(parseMonthKey('2026-00')).toBeNull();
    expect(parseMonthKey('2026-13')).toBeNull();
  });
});

describe('shiftMonths', () => {
  it('shifts forward across a year boundary', () => {
    expect(shiftMonths('2026-11', 3)).toBe('2027-02');
  });

  it('shifts backward across a year boundary', () => {
    expect(shiftMonths('2026-01', -2)).toBe('2025-11');
  });
});

describe('latestMonthKey', () => {
  it('is exactly FUTURE_MONTH_HORIZON months past now', () => {
    expect(FUTURE_MONTH_HORIZON).toBe(12);
    expect(latestMonthKey(NOW)).toBe('2027-05');
  });
});

describe('isMonthInBounds (crawler-flood guard)', () => {
  it('accepts the current month', () => {
    expect(isMonthInBounds('2026-05', NOW)).toBe(true);
  });

  it('accepts the floor and the ceiling exactly', () => {
    expect(isMonthInBounds(EARLIEST_MONTH, NOW)).toBe(true);
    expect(isMonthInBounds(latestMonthKey(NOW), NOW)).toBe(true);
  });

  it('rejects months before the floor', () => {
    expect(isMonthInBounds('2023-12', NOW)).toBe(false);
  });

  it('rejects months past the ceiling', () => {
    expect(isMonthInBounds('2027-06', NOW)).toBe(false);
  });

  it('rejects the runaway-crawler far future that caused the incident', () => {
    expect(isMonthInBounds('3115-01', NOW)).toBe(false);
  });

  it('rejects malformed keys outright', () => {
    expect(isMonthInBounds('not-a-month', NOW)).toBe(false);
  });
});
