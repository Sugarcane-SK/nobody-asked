// A dry line in the popup, once, when the count of dodged ads passes a round number.

import { describe, expect, it } from 'vitest';
import { decideMilestone, highestMilestone, MILESTONE_LINES, milestoneLine, parseMilestone } from '../src/core/milestones';

describe('highestMilestone', () => {
  it('is nothing below 10, then the round number most recently passed', () => {
    const cases: [number, number | null][] = [
      [0, null], [9, null], [10, 10], [24, 10], [25, 25], [49, 25], [50, 50], [99, 50], [100, 100], [249, 100],
      [250, 250], [499, 250], [500, 500], [999, 500], [1000, 1000], [1999, 1000], [2000, 2000], [12_345, 12_000],
    ];
    for (const [count, expected] of cases) expect(highestMilestone(count), `at ${count}`).toBe(expected);
  });

  it('is nothing for a count that makes no sense', () => {
    for (const bad of [Number.NaN, -5, Number.POSITIVE_INFINITY]) expect(highestMilestone(bad)).toBeNull();
  });
});

describe('decideMilestone', () => {
  it('shows a milestone once and remembers it', () => {
    expect(decideMilestone(3, 0)).toEqual({ show: null, keep: 0 });
    expect(decideMilestone(10, 0)).toEqual({ show: 10, keep: 10 });
    expect(decideMilestone(10, 10)).toEqual({ show: null, keep: 10 });
    expect(decideMilestone(24, 10)).toEqual({ show: null, keep: 10 });
    expect(decideMilestone(25, 10)).toEqual({ show: 25, keep: 25 });
  });

  it('shows only the higher one when two were passed between opens', () => {
    expect(decideMilestone(60, 10)).toEqual({ show: 50, keep: 50 });
    expect(decideMilestone(2300, 0)).toEqual({ show: 2000, keep: 2000 });
  });

  it('shows nothing and forgets nothing for a count below the remembered milestone', () => {
    // the Reset stats button clears the memory itself; a lower count any other way is damage, not a reset
    expect(decideMilestone(12, 100)).toEqual({ show: null, keep: 100 });
    expect(decideMilestone(0, 100)).toEqual({ show: null, keep: 100 });
  });
});

describe('parseMilestone', () => {
  it('trusts only a whole number that is not negative', () => {
    expect(parseMilestone(50)).toBe(50);
    for (const bad of [undefined, null, 'x', '50', -1, 2.5, Number.NaN, 1e12, {}, []]) expect(parseMilestone(bad)).toBe(0);
  });
});

describe('the lines', () => {
  it('each carry the number, and none is left with a gap in it', () => {
    expect(MILESTONE_LINES.length).toBeGreaterThanOrEqual(5);
    for (const line of MILESTONE_LINES) expect(line).toContain('{n}');
    for (let i = 0; i < MILESTONE_LINES.length; i++) {
      const out = milestoneLine(50, () => i / MILESTONE_LINES.length);
      expect(out).toContain('50');
      expect(out).not.toMatch(/[{}]/);
    }
  });

  it('write the number as the count row does, and never fall off the end of the list', () => {
    expect(milestoneLine(1000, () => 0)).toContain('1,000');
    expect(milestoneLine(50, () => 1)).toContain('50');
    expect(milestoneLine(50, () => 0.999999)).toContain('50');
  });

  it('are short sentences', () => {
    for (const line of MILESTONE_LINES) expect(line.length).toBeLessThanOrEqual(60);
  });
});
