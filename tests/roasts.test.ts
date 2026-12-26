import { describe, expect, it } from 'vitest';
import { DEFAULT_PACK, EDGY_PACK, LIMITS, parsePack, pickLine, spottedLines, type RoastPack, BUILT_IN_PACKS } from '../src/core/roasts';

const minimal = (): RoastPack => ({
  name: 'Mine',
  spotted: [{ from: 0, lines: ['a'] }],
  checking: ['b'],
  cleared: ['c'],
  gaveUp: ['d'],
});

describe('built-in packs', () => {
  it('pass their own validator', () => {
    for (const pack of [DEFAULT_PACK, EDGY_PACK]) {
      const r = parsePack(JSON.parse(JSON.stringify(pack)));
      expect(r.ok, r.ok ? '' : r.error).toBe(true);
    }
  });

  it('keep every line within the length limit', () => {
    for (const pack of [DEFAULT_PACK, EDGY_PACK]) {
      const all = [...pack.spotted.flatMap((t) => t.lines), ...pack.checking, ...pack.cleared, ...pack.gaveUp];
      for (const line of all) expect(line.length).toBeLessThanOrEqual(LIMITS.line);
    }
  });
});

describe('parsePack', () => {
  it('accepts a minimal pack and trims text', () => {
    const r = parsePack({ ...minimal(), name: '  Mine  ', cleared: ['  yay  '] });
    expect(r).toEqual({ ok: true, pack: { ...minimal(), cleared: ['yay'] } });
  });

  it('rejects non-objects and missing parts', () => {
    expect(parsePack(null).ok).toBe(false);
    expect(parsePack('pack').ok).toBe(false);
    expect(parsePack({}).ok).toBe(false);
    expect(parsePack({ ...minimal(), cleared: [] }).ok).toBe(false);
    expect(parsePack({ ...minimal(), gaveUp: undefined }).ok).toBe(false);
  });

  it('rejects bad names', () => {
    expect(parsePack({ ...minimal(), name: '   ' }).ok).toBe(false);
    expect(parsePack({ ...minimal(), name: 'x'.repeat(LIMITS.name + 1) }).ok).toBe(false);
  });

  it('rejects bad lines: empty, non-text, too long, control characters', () => {
    expect(parsePack({ ...minimal(), checking: ['   '] }).ok).toBe(false);
    expect(parsePack({ ...minimal(), checking: [42] }).ok).toBe(false);
    expect(parsePack({ ...minimal(), checking: ['x'.repeat(LIMITS.line + 1)] }).ok).toBe(false);
    expect(parsePack({ ...minimal(), checking: ['bad\u0007bell'] }).ok).toBe(false);
  });

  it('rejects too many lines or tiers', () => {
    const many = Array.from({ length: LIMITS.linesPerList + 1 }, (_, i) => `line ${i}`);
    expect(parsePack({ ...minimal(), cleared: many }).ok).toBe(false);
    const tiers = Array.from({ length: LIMITS.tiers + 1 }, (_, i) => ({ from: i, lines: ['x'] }));
    expect(parsePack({ ...minimal(), spotted: tiers }).ok).toBe(false);
  });

  it('requires tiers to start at 0 and strictly increase', () => {
    expect(parsePack({ ...minimal(), spotted: [{ from: 1, lines: ['x'] }] }).ok).toBe(false);
    expect(
      parsePack({ ...minimal(), spotted: [{ from: 0, lines: ['x'] }, { from: 0, lines: ['y'] }] }).ok,
    ).toBe(false);
    expect(
      parsePack({ ...minimal(), spotted: [{ from: 0, lines: ['x'] }, { from: 3, lines: ['y'] }, { from: 2, lines: ['z'] }] }).ok,
    ).toBe(false);
    expect(parsePack({ ...minimal(), spotted: [{ from: 0.5, lines: ['x'] }] }).ok).toBe(false);
  });

  it('keeps markup as inert text (it is the overlay that must never render it)', () => {
    const r = parsePack({ ...minimal(), cleared: ['<img src=x onerror=alert(1)>'] });
    expect(r.ok && r.pack.cleared[0]).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('picking lines', () => {
  const pack: RoastPack = {
    ...minimal(),
    spotted: [
      { from: 0, lines: ['first'] },
      { from: 1, lines: ['second'] },
      { from: 5, lines: ['fifth'] },
    ],
  };

  it('uses the highest tier that applies', () => {
    expect(spottedLines(pack, 0)).toEqual(['first']);
    expect(spottedLines(pack, 1)).toEqual(['second']);
    expect(spottedLines(pack, 4)).toEqual(['second']);
    expect(spottedLines(pack, 5)).toEqual(['fifth']);
    expect(spottedLines(pack, 999)).toEqual(['fifth']);
  });

  it('picks by the random value, safe even when rand() returns 1', () => {
    expect(pickLine(['a', 'b', 'c'], () => 0)).toBe('a');
    expect(pickLine(['a', 'b', 'c'], () => 0.99)).toBe('c');
    expect(pickLine(['a', 'b', 'c'], () => 1)).toBe('a');
  });

  it('avoids repeating the previous line when there is a choice', () => {
    expect(pickLine(['a', 'b'], () => 0, 'a')).toBe('b');
    expect(pickLine(['only'], () => 0, 'only')).toBe('only');
  });

  it('returns an empty string for an empty list', () => {
    expect(pickLine([], () => 0)).toBe('');
  });
});

describe('every built-in pack', () => {
  it('passes the same validator a user\'s pack must pass', () => {
    for (const { id, pack } of BUILT_IN_PACKS) {
      const result = parsePack(pack);
      expect(result.ok, `${id}: ${result.ok ? '' : result.error}`).toBe(true);
    }
  });

  it('has a distinct id and name', () => {
    expect(new Set(BUILT_IN_PACKS.map((p) => p.id)).size).toBe(BUILT_IN_PACKS.length);
    expect(new Set(BUILT_IN_PACKS.map((p) => p.pack.name)).size).toBe(BUILT_IN_PACKS.length);
  });
});
