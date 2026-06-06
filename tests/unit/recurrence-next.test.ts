import { describe, it, expect } from 'vitest';
import { nextOccurrenceMs } from '../../src/lib/recurrence.ts';
import { ptToUtcMs } from '../../src/lib/tz.ts';

const pt = (date: string, time = '00:00') => ptToUtcMs(date, time)!;

describe('nextOccurrenceMs', () => {
  const from = pt('2026-06-01');

  it('returns the anchor unchanged when there is no recurrence', () => {
    const anchor = pt('2026-05-15');
    expect(nextOccurrenceMs(anchor, null, from)).toBe(anchor);
  });

  it('returns the anchor when it is already in the future', () => {
    const anchor = pt('2026-06-10');
    expect(nextOccurrenceMs(anchor, 'FREQ=WEEKLY', from)).toBe(anchor);
  });

  it('rolls a weekly event forward to the next matching weekday', () => {
    // 2026-05-15 is a Friday; next Friday on/after 2026-06-01 is 2026-06-05.
    expect(nextOccurrenceMs(pt('2026-05-15'), 'FREQ=WEEKLY', from)).toBe(pt('2026-06-05'));
    // 2026-05-21 is a Thursday; next Thursday is 2026-06-04.
    expect(nextOccurrenceMs(pt('2026-05-21'), 'FREQ=WEEKLY', from)).toBe(pt('2026-06-04'));
  });

  it('honours a weekly INTERVAL', () => {
    // Fri 05-15 + every 2 weeks -> 05-15, 05-29, 06-12; first >= 06-01 is 06-12.
    expect(nextOccurrenceMs(pt('2026-05-15'), 'FREQ=WEEKLY;INTERVAL=2', from)).toBe(pt('2026-06-12'));
  });

  it('rolls a daily event to today', () => {
    expect(nextOccurrenceMs(pt('2026-05-01'), 'FREQ=DAILY', from)).toBe(pt('2026-06-01'));
  });

  it('rolls a monthly event preserving day-of-month', () => {
    expect(nextOccurrenceMs(pt('2026-05-21'), 'FREQ=MONTHLY', from)).toBe(pt('2026-06-21'));
  });

  it('clamps the day when the target month is shorter', () => {
    // 31st monthly, asked from mid-Feb -> Feb has 28 days in 2026.
    expect(nextOccurrenceMs(pt('2026-01-31'), 'FREQ=MONTHLY', pt('2026-02-15'))).toBe(pt('2026-02-28'));
  });

  it('rolls a yearly event preserving month/day', () => {
    expect(nextOccurrenceMs(pt('2025-07-04'), 'FREQ=YEARLY', from)).toBe(pt('2026-07-04'));
  });

  it('preserves the anchor time-of-day across the roll', () => {
    // Exploratorium: Thursday 2026-05-28 18:00 PT, weekly -> next Thursday 06-04 18:00.
    expect(nextOccurrenceMs(pt('2026-05-28', '18:00'), 'FREQ=WEEKLY', from)).toBe(pt('2026-06-04', '18:00'));
  });

  it('sorts a PERMANENT card at the from-date', () => {
    expect(nextOccurrenceMs(pt('2024-01-01'), 'PERMANENT', from)).toBe(from);
  });

  it('rolls a monthly nth-weekday (2nd Thursday) to the right date', () => {
    // Valencia Live: 2nd Thursday each month. From 2026-06-01, the 2nd
    // Thursday of June 2026 is June 11. Anchor day-of-month is irrelevant.
    expect(nextOccurrenceMs(pt('2026-05-21'), 'FREQ=MONTHLY;BYDAY=2TH', from)).toBe(pt('2026-06-11'));
  });

  it('advances nth-weekday to next month once this month has passed', () => {
    // Asked from 2026-06-12 (after June 11) -> 2nd Thursday of July is July 9.
    expect(nextOccurrenceMs(pt('2026-05-21'), 'FREQ=MONTHLY;BYDAY=2TH', pt('2026-06-12'))).toBe(pt('2026-07-09'));
  });

  it('returns this-month nth-weekday when from is on the occurrence day', () => {
    // 2nd Thursday of June is June 11; asking from June 11 returns June 11.
    expect(nextOccurrenceMs(pt('2026-05-21'), 'FREQ=MONTHLY;BYDAY=2TH', pt('2026-06-11'))).toBe(pt('2026-06-11'));
  });
});
