import { describe, expect, it } from 'vitest';
import { kstIsoDaysAgo, kstMonthPrefix } from '../utils/kstDate';

describe('kstDate', () => {
  it('uses the Korean date even when UTC is still the previous day', () => {
    // 2026-12-01 08:00 KST = 2026-11-30 23:00 UTC
    const now = new Date('2026-11-30T23:00:00Z');
    expect(kstIsoDaysAgo(0, now)).toBe('2026-12-01');
    expect(kstIsoDaysAgo(1, now)).toBe('2026-11-30');
    expect(kstMonthPrefix(0, now)).toBe('2026-12');
    expect(kstMonthPrefix(1, now)).toBe('2026-11');
  });

  it('rolls the previous month back across a year', () => {
    const now = new Date('2027-01-15T03:00:00Z');
    expect(kstMonthPrefix(0, now)).toBe('2027-01');
    expect(kstMonthPrefix(1, now)).toBe('2026-12');
    expect(kstIsoDaysAgo(20, now)).toBe('2026-12-26');
  });
});
