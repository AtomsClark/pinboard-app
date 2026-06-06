import { describe, it, expect } from 'vitest';
import { normalizeRecurrence, parseRecurrenceUntil } from '../../src/pages/api/posts.ts';

describe('normalizeRecurrence', () => {
  it('accepts PERMANENT', () => {
    expect(normalizeRecurrence('PERMANENT')).toBe('PERMANENT');
    expect(normalizeRecurrence('permanent')).toBe('PERMANENT');
  });

  it('accepts the canonical FREQ values', () => {
    expect(normalizeRecurrence('FREQ=DAILY')).toBe('FREQ=DAILY');
    expect(normalizeRecurrence('FREQ=WEEKLY')).toBe('FREQ=WEEKLY');
    expect(normalizeRecurrence('FREQ=MONTHLY')).toBe('FREQ=MONTHLY');
    expect(normalizeRecurrence('FREQ=YEARLY')).toBe('FREQ=YEARLY');
  });

  it('accepts FREQ with INTERVAL', () => {
    expect(normalizeRecurrence('FREQ=WEEKLY;INTERVAL=2')).toBe('FREQ=WEEKLY;INTERVAL=2');
    expect(normalizeRecurrence('FREQ=WEEKLY;INTERVAL=4')).toBe('FREQ=WEEKLY;INTERVAL=4');
  });

  it('accepts monthly nth-weekday (BYDAY)', () => {
    expect(normalizeRecurrence('FREQ=MONTHLY;BYDAY=2TH')).toBe('FREQ=MONTHLY;BYDAY=2TH');
    expect(normalizeRecurrence('freq=monthly;byday=1su')).toBe('FREQ=MONTHLY;BYDAY=1SU');
    expect(normalizeRecurrence('FREQ=MONTHLY;BYDAY=5FR')).toBe('FREQ=MONTHLY;BYDAY=5FR');
  });

  it('rejects malformed values', () => {
    expect(normalizeRecurrence('FREQ=NEVER')).toBeNull();
    expect(normalizeRecurrence('FREQ=WEEKLY;BYDAY=2MO')).toBeNull(); // BYDAY only valid for MONTHLY
    expect(normalizeRecurrence('FREQ=MONTHLY;BYDAY=TH')).toBeNull();  // needs an ordinal
    expect(normalizeRecurrence('FREQ=MONTHLY;BYDAY=6TH')).toBeNull(); // ordinal out of range
    expect(normalizeRecurrence('FREQ=MONTHLY;BYDAY=2XX')).toBeNull(); // bad weekday
    expect(normalizeRecurrence('random garbage')).toBeNull();
    expect(normalizeRecurrence('FREQ=DAILY;INTERVAL=')).toBeNull();
    expect(normalizeRecurrence('INTERVAL=1')).toBeNull();
  });

  it('returns null for empty/nullish input', () => {
    expect(normalizeRecurrence(null)).toBeNull();
    expect(normalizeRecurrence(undefined)).toBeNull();
    expect(normalizeRecurrence('')).toBeNull();
  });
});

describe('parseRecurrenceUntil', () => {
  it('parses a date string into ms', () => {
    const ms = parseRecurrenceUntil('2026-12-31');
    expect(ms).not.toBeNull();
    expect(typeof ms).toBe('number');
  });

  it('returns null for invalid input', () => {
    expect(parseRecurrenceUntil('not-a-date')).toBeNull();
    expect(parseRecurrenceUntil(null)).toBeNull();
    expect(parseRecurrenceUntil(undefined)).toBeNull();
    expect(parseRecurrenceUntil('')).toBeNull();
  });
});
