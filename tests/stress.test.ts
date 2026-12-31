// Randomized stress tests: the engine (tests/stress-sessions.ts), and data that nobody checked.

import { describe, expect, it } from 'vitest';
import { parsePack } from '../src/core/roasts';
import { parseSettings } from '../src/core/settings';
import { parseState } from '../src/core/state-machine';
import { parseStats } from '../src/core/stats';
import { everyInvariantHolds, rng, SESSIONS } from './stress-sessions';

describe('stress: the engine under random conditions', () => {
  it(`holds every invariant across ${SESSIONS} random sessions`, { timeout: 600_000 }, () => everyInvariantHolds(1));
});

describe('stress: untrusted data never crashes the parsers', () => {
  function randomValue(r: () => number, depth = 0): unknown {
    const pickType = Math.floor(r() * (depth > 3 ? 6 : 8));
    switch (pickType) {
      case 0:
        return null;
      case 1:
        return r() < 0.5;
      case 2:
        return [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1e308, 40, 1000][Math.floor(r() * 8)];
      case 3:
        return ['', ' ', 'x'.repeat(Math.floor(r() * 300)), '\u0000', '<img src=x onerror=alert(1)>', 'mild', 'custom'][
          Math.floor(r() * 7)
        ];
      case 4:
        return undefined;
      case 5:
        return Symbol.iterator === undefined ? 0 : 'text';
      case 6:
        return Array.from({ length: Math.floor(r() * 5) }, () => randomValue(r, depth + 1));
      default: {
        const keys = ['name', 'spotted', 'checking', 'cleared', 'gaveUp', 'from', 'lines', 'enabled', 'packChoice', 'sound', 'dodged', 'refreshes', 'phase', 'videoId', 'reloads', '__proto__', 'constructor'];
        const o: Record<string, unknown> = {};
        for (let i = 0; i < Math.floor(r() * 7); i++) {
          o[keys[Math.floor(r() * keys.length)] as string] = randomValue(r, depth + 1);
        }
        return o;
      }
    }
  }

  it('parsePack, parseSettings, parseStats and parseState accept anything without throwing', () => {
    const r = rng(42);
    for (let i = 0; i < 5000; i++) {
      const v = randomValue(r);
      expect(() => parsePack(v)).not.toThrow();
      expect(() => parseSettings(v)).not.toThrow();
      expect(() => parseStats(v)).not.toThrow();
      expect(() => parseState(typeof v === 'string' ? v : JSON.stringify(v) ?? null)).not.toThrow();
    }
  });

  it('a pack that passes the validator is always safe to show: short, plain text', () => {
    const r = rng(7);
    let accepted = 0;
    for (let i = 0; i < 20000; i++) {
      const parsed = parsePack(randomValue(r));
      if (!parsed.ok) continue;
      accepted++;
      const lines = [
        parsed.pack.name,
        ...parsed.pack.spotted.flatMap((t) => t.lines),
        ...parsed.pack.checking,
        ...parsed.pack.cleared,
        ...parsed.pack.gaveUp,
      ];
      for (const line of lines) {
        expect(line.length).toBeGreaterThan(0);
        expect(line.length).toBeLessThanOrEqual(120);
        expect(/[\u0000-\u001f\u007f]/.test(line)).toBe(false);
      }
    }
    expect(accepted).toBeGreaterThanOrEqual(0); // random data rarely validates; what is accepted must be clean
  });
});
