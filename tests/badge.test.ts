import { describe, expect, it } from 'vitest';
import { BADGE_COLORS, badgeFor, formatCount } from '../src/core/badge';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { EMPTY_STATS } from '../src/core/stats';

describe('formatCount', () => {
  it('keeps small numbers whole', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(7)).toBe('7');
    expect(formatCount(999)).toBe('999');
  });

  it('shortens thousands to fit four characters', () => {
    expect(formatCount(1000)).toBe('1k');
    expect(formatCount(1500)).toBe('1.5k');
    expect(formatCount(9999)).toBe('9.9k');
    expect(formatCount(12_345)).toBe('12k');
    expect(formatCount(999_999)).toBe('999k');
    expect(formatCount(2_000_000)).toBe('1M+');
  });

  it('never returns anything odd for bad input', () => {
    expect(formatCount(-5)).toBe('0');
    expect(formatCount(3.9)).toBe('3');
  });
});

describe('badgeFor', () => {
  it('says OFF, in grey, when switched off (whatever the stats are)', () => {
    const b = badgeFor({ ...DEFAULT_SETTINGS, enabled: false }, { ...EMPTY_STATS, dodged: 40 });
    expect(b).toEqual({ text: 'OFF', color: BADGE_COLORS.off });
  });

  it('says ON, in green, until the first ad has been dodged', () => {
    expect(badgeFor(DEFAULT_SETTINGS, EMPTY_STATS)).toEqual({ text: 'ON', color: BADGE_COLORS.on });
  });

  it('shows the running total once there is one', () => {
    expect(badgeFor(DEFAULT_SETTINGS, { ...EMPTY_STATS, dodged: 12 })).toEqual({
      text: '12',
      color: BADGE_COLORS.count,
    });
  });

  it('always fits a badge (at most four characters)', () => {
    for (const n of [0, 1, 99, 100, 999, 1000, 1234, 9999, 10_000, 99_999, 1_234_567]) {
      expect(badgeFor(DEFAULT_SETTINGS, { ...EMPTY_STATS, dodged: n }).text.length).toBeLessThanOrEqual(4);
    }
  });
});
