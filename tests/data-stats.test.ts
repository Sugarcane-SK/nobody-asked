import { describe, expect, it } from 'vitest';
import { EMPTY_STATS, MAX_COUNT, MAX_SECONDS, parseStats, recordCleared, recordCovered, recordGaveUp, recordTimedOut } from '../src/core/stats';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

// Mirrors src/content/index.ts updateKey: parse(stored) -> update -> store, once per dodge.
const cycle = (adSeconds: number, times: number): unknown => {
  let stored: unknown = EMPTY_STATS;
  for (let i = 0; i < times; i++) {
    stored = JSON.parse(JSON.stringify(recordCleared(parseStats(stored), { reloads: 1, adSeconds }, NOW)));
  }
  return stored;
};

describe('data, stats: ad time not watched across read, update, store cycles (P3-01)', () => {
  it('ten dodged 15.9 s ads add up to about 159 s, not 150', () => {
    const total = parseStats(cycle(15.9, 10)).secondsDodged;
    expect(total).toBeGreaterThanOrEqual(158);
    expect(total).toBeLessThanOrEqual(160);
  });

  it('does not drift upwards either: ten 15.1 s ads stay near 151 s', () => {
    const total = parseStats(cycle(15.1, 10)).secondsDodged;
    expect(total).toBeGreaterThanOrEqual(150);
    expect(total).toBeLessThanOrEqual(152);
  });

  it('rounds once when adding, so what is stored is already a whole number', () => {
    expect(recordCleared(EMPTY_STATS, { reloads: 1, adSeconds: 15.9 }, NOW).secondsDodged).toBe(16);
    expect(recordCleared(EMPTY_STATS, { reloads: 1, adSeconds: 15.4 }, NOW).secondsDodged).toBe(15);
  });

  it('reading is stable: parsing a parsed value changes nothing', () => {
    const once = parseStats({ ...EMPTY_STATS, secondsDodged: 30.9 });
    expect(once.secondsDodged).toBe(31); // a total stored by an older version is rounded, not floored
    expect(parseStats(once)).toEqual(once);
  });

  it('covered ads still never count as dodged', () => {
    const s = recordCovered(parseStats(cycle(15.9, 2)), NOW);
    expect(s).toMatchObject({ dodged: 2, secondsDodged: 32, covered: 1 });
  });
});

describe('data, stats: stored figures are bounded (P4-6)', () => {
  it('clamps a huge stored count so it can never print in exponent form', () => {
    const s = parseStats({ dodged: 1e21, refreshes: 1e308, secondsDodged: 1e30, longestFight: 1e21, gaveUp: 1e21, covered: 1e21 });
    expect(s).toMatchObject({ dodged: MAX_COUNT, refreshes: MAX_COUNT, longestFight: MAX_COUNT, gaveUp: MAX_COUNT, covered: MAX_COUNT });
    expect(s.secondsDodged).toBe(MAX_SECONDS);
    for (const v of [s.dodged, s.refreshes, s.secondsDodged, s.longestFight, s.gaveUp, s.covered]) {
      expect(String(v)).toMatch(/^\d+$/);
    }
  });

  it('leaves figures at or under the maximum alone', () => {
    expect(parseStats({ dodged: MAX_COUNT, secondsDodged: MAX_SECONDS })).toMatchObject({ dodged: MAX_COUNT, secondsDodged: MAX_SECONDS });
    expect(parseStats({ dodged: 12, secondsDodged: 345 })).toMatchObject({ dodged: 12, secondsDodged: 345 });
  });

  it('adding to a clamped figure stays clamped after the next read', () => {
    const full = parseStats({ dodged: 1e21, refreshes: 1e21, secondsDodged: 1e21 });
    const next = parseStats(recordCleared(full, { reloads: 5, adSeconds: 30 }, NOW));
    expect(next).toMatchObject({ dodged: MAX_COUNT, refreshes: MAX_COUNT, secondsDodged: MAX_SECONDS });
  });

  // Changed after review: a "since" more than a day ahead used to be forgotten. A wrong clock
  // must not lose it, so any time a Date can hold is kept.
  it('drops a "since" that is not a time a date can hold, keeps one dated ahead', () => {
    for (const since of [NOW + 2 * DAY, Date.now() + 3650 * DAY, 8.64e15]) {
      expect(parseStats({ dodged: 1, since }).since).toBe(since);
    }
    for (const since of [9e15, 8.64e15 + 1, Number.POSITIVE_INFINITY, -1, 0, 1.5, '5']) {
      expect(parseStats({ dodged: 1, since }).since).toBe(null);
    }
    expect(parseStats({ dodged: 1, since: NOW }).since).toBe(NOW);
    expect(parseStats({ dodged: 1, since: NOW + DAY }).since).toBe(NOW + DAY);
    expect(parseStats({ dodged: 1, since: 5 }).since).toBe(5);
  });

  it('whatever is stored, every figure can be shown as a date or a plain number', () => {
    const odd = [0, -1, 1.5, 1e9, 1e9 + 1, 1e21, 1e308, 8.64e15, 9e15, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER, '7', null];
    for (const v of odd) {
      const s = parseStats({ dodged: v, refreshes: v, secondsDodged: v, longestFight: v, gaveUp: v, covered: v, since: v });
      for (const n of [s.dodged, s.refreshes, s.secondsDodged, s.longestFight, s.gaveUp, s.covered]) {
        expect(Number.isInteger(n) && n >= 0 && n <= MAX_COUNT).toBe(true);
      }
      if (s.since !== null) expect(() => new Date(s.since as number).toISOString()).not.toThrow();
    }
  });
});

describe('data, stats: the refresh count handed in is not trusted (review B)', () => {
  const full = { ...EMPTY_STATS, dodged: 40, refreshes: 90, longestFight: 6, gaveUp: 2, since: 5 };

  it('a negative or broken count adds nothing and wipes nothing', () => {
    for (const reloads of [-1e9, -1, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]) {
      expect(recordCleared(full, { reloads, adSeconds: null }, NOW)).toMatchObject({ dodged: 41, refreshes: 90, longestFight: 6 });
      expect(recordGaveUp(full, reloads, NOW)).toMatchObject({ refreshes: 90, longestFight: 6, gaveUp: 3 });
      expect(recordTimedOut(full, reloads, NOW)).toEqual(full);
      expect(parseStats(recordCleared(full, { reloads, adSeconds: null }, NOW)).refreshes).toBe(90);
    }
  });

  it('a huge count is capped at 1000, so one bad value cannot pin the totals', () => {
    for (const reloads of [1e300, 1e9, 1001]) {
      expect(recordCleared(full, { reloads, adSeconds: null }, NOW)).toMatchObject({ refreshes: 1090, longestFight: 1000 });
      expect(recordGaveUp(full, reloads, NOW)).toMatchObject({ refreshes: 1090, longestFight: 1000 });
      expect(recordTimedOut(full, reloads, NOW)).toMatchObject({ refreshes: 1090, longestFight: 1000 });
    }
  });

  it('a fraction is cut to a whole number, and ordinary counts pass as before', () => {
    expect(recordGaveUp(full, 2.9, NOW)).toMatchObject({ refreshes: 92, longestFight: 6 });
    expect(recordTimedOut(full, 0.5, NOW)).toEqual(full);
    expect(recordCleared(full, { reloads: 7, adSeconds: 30 }, NOW)).toMatchObject({ refreshes: 97, longestFight: 7, secondsDodged: 30 });
    expect(recordGaveUp(full, 1000, NOW)).toMatchObject({ refreshes: 1090, longestFight: 1000 });
    expect(recordTimedOut(full, 3, NOW)).toMatchObject({ refreshes: 93, longestFight: 6 });
  });
});
