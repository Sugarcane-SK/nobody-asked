import { describe, expect, it } from 'vitest';
import {
  EMPTY_STATS,
  formatDuration,
  parseStats,
  recordCleared,
  recordGaveUp,
  recordTimedOut,
} from '../src/core/stats';

describe('recordCleared', () => {
  it('counts a dodge, its refreshes and the ad time', () => {
    const s = recordCleared(EMPTY_STATS, { reloads: 2, adSeconds: 30 }, 1000);
    expect(s).toEqual({ dodged: 1, refreshes: 2, secondsDodged: 30, longestFight: 2, gaveUp: 0, covered: 0, since: 1000 });
  });

  it('accumulates, keeps the longest fight and the first timestamp', () => {
    let s = recordCleared(EMPTY_STATS, { reloads: 3, adSeconds: 15 }, 1000);
    s = recordCleared(s, { reloads: 1, adSeconds: 20 }, 9000);
    expect(s).toMatchObject({ dodged: 2, refreshes: 4, secondsDodged: 35, longestFight: 3, since: 1000 });
  });

  it('adds no time when the ad length was not measured or is absurd', () => {
    expect(recordCleared(EMPTY_STATS, { reloads: 1, adSeconds: null }, 1).secondsDodged).toBe(0);
    expect(recordCleared(EMPTY_STATS, { reloads: 1, adSeconds: 0 }, 1).secondsDodged).toBe(0);
    expect(recordCleared(EMPTY_STATS, { reloads: 1, adSeconds: 7200 }, 1).secondsDodged).toBe(0);
  });

  it('does not mutate its input', () => {
    const before = { ...EMPTY_STATS };
    recordCleared(EMPTY_STATS, { reloads: 1, adSeconds: 10 }, 1);
    expect(EMPTY_STATS).toEqual(before);
  });
});

describe('recordGaveUp', () => {
  it('counts the give-up and the refreshes it cost', () => {
    const s = recordGaveUp(EMPTY_STATS, 40, 500);
    expect(s).toMatchObject({ dodged: 0, gaveUp: 1, refreshes: 40, longestFight: 40, since: 500 });
  });
});

describe('recordTimedOut', () => {
  it('counts the refreshes spent but neither a dodge nor a give-up', () => {
    const s = recordTimedOut({ ...EMPTY_STATS, longestFight: 2 }, 5, 700);
    expect(s).toMatchObject({ dodged: 0, gaveUp: 0, refreshes: 5, longestFight: 5, since: 700 });
  });

  it('ignores an episode that never refreshed', () => {
    expect(recordTimedOut(EMPTY_STATS, 0, 700)).toBe(EMPTY_STATS);
  });
});

describe('parseStats', () => {
  it('falls back to zeros for missing or garbage input', () => {
    expect(parseStats(undefined)).toEqual(EMPTY_STATS);
    expect(parseStats('x')).toEqual(EMPTY_STATS);
    expect(parseStats({ dodged: -3, refreshes: 'many', secondsDodged: Number.NaN })).toEqual(EMPTY_STATS);
  });

  it('keeps valid fields and floors decimals', () => {
    expect(parseStats({ dodged: 5.9, refreshes: 7, secondsDodged: 90, longestFight: 4, gaveUp: 1, since: 123 })).toEqual({
      dodged: 5,
      refreshes: 7,
      secondsDodged: 90,
      longestFight: 4,
      gaveUp: 1,
      covered: 0,
      since: 123,
    });
  });
});

describe('formatDuration', () => {
  it('formats seconds, minutes and hours', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(60)).toBe('1m');
    expect(formatDuration(200)).toBe('3m 20s');
    expect(formatDuration(3600)).toBe('1h');
    expect(formatDuration(3900)).toBe('1h 5m');
    expect(formatDuration(-5)).toBe('0s');
  });
});

describe('covered ads', () => {
  it('get their own count and add nothing to dodges, ad time or refreshes', async () => {
    const { recordCovered, EMPTY_STATS, parseStats } = await import('../src/core/stats');
    const s = recordCovered(recordCovered(EMPTY_STATS, 900), 950);
    expect(s).toEqual({ dodged: 0, refreshes: 0, secondsDodged: 0, longestFight: 0, gaveUp: 0, covered: 2, since: 900 });
    expect(parseStats({ dodged: 3 }).covered).toBe(0); // stats saved by an older version
    expect(parseStats({ covered: 4.7 }).covered).toBe(4);
  });
});

describe('taking a dodge back', () => {
  it('when the same ad comes back and plays, the dodge and its ad time are taken back, never below zero', async () => {
    const { recordUndodged, EMPTY_STATS } = await import('../src/core/stats');
    const s = recordUndodged({ ...EMPTY_STATS, dodged: 3, secondsDodged: 40 }, 15);
    expect(s).toMatchObject({ dodged: 2, secondsDodged: 25 });
    expect(recordUndodged(EMPTY_STATS, 15)).toMatchObject({ dodged: 0, secondsDodged: 0 });
    expect(recordUndodged({ ...EMPTY_STATS, dodged: 1, secondsDodged: 40 }, null)).toMatchObject({ dodged: 0, secondsDodged: 40 });
  });
});

describe('taking a dodge back, rounded as it was added', () => {
  it('takes back the whole seconds that were added', async () => {
    const { recordCleared, recordUndodged, EMPTY_STATS } = await import('../src/core/stats');
    const added = recordCleared(EMPTY_STATS, { reloads: 1, adSeconds: 14.6 }, 1_700_000_000_000);
    expect(recordUndodged(added, 14.6)).toMatchObject({ dodged: 0, secondsDodged: 0 });
  });
});
