import { describe, expect, it } from 'vitest';
import { exportHistory, parseHistory, recordEpisode, type EpisodeRecord } from '../src/core/history';
import { problemReport } from '../src/core/report';
import { DEFAULT_SETTINGS } from '../src/core/settings';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

const raw = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  at: NOW - 1000,
  kind: 'pre',
  outcome: 'cleared',
  reloads: 1,
  durationMs: 9000,
  adSeconds: 15,
  resumeDeltaSec: null,
  ...over,
});

const report = (history: readonly EpisodeRecord[]): string =>
  problemReport({ version: '0', browser: 'x', settings: DEFAULT_SETTINGS, history });

describe('data, history: a stored time outside the real range (P3-02, P4-6)', () => {
  it('drops an entry whose time is beyond what a date can hold', () => {
    expect(parseHistory([raw({ at: 9e15 })])).toEqual([]);
    expect(parseHistory([raw({ at: 8.64e15 + 1 })])).toEqual([]);
    expect(parseHistory([raw({ at: 1e21 })])).toEqual([]);
  });

  // Changed after review: this test used to want an entry more than a day ahead of the clock
  // dropped. That lost real history on a computer that started with a wrong clock, so any time a
  // Date can hold is now kept, however far ahead.
  it('keeps an entry dated in the future: a wrong clock must never empty the history', () => {
    for (const at of [1, NOW, NOW + DAY + 1, NOW + 400 * DAY, Date.now() + 3650 * DAY, 8.64e15]) {
      const out = parseHistory([raw({ at })]);
      expect(out.map((e) => e.at)).toEqual([at]);
      expect(() => report(out)).not.toThrow();
      expect(report(out)).not.toContain('unknown time');
      expect(() => exportHistory(out, { version: '0', now: at })).not.toThrow();
      expect(new Date(at).toLocaleString()).not.toContain('Invalid');
    }
  });

  it('a computer whose clock is years behind still reads and keeps everything stored', () => {
    const stored = Array.from({ length: 50 }, (_, i) => raw({ at: Date.now() + 3650 * DAY + i }));
    const next = recordEpisode(parseHistory(stored), parseHistory([raw({ at: 1000 })])[0]!);
    expect(next).toHaveLength(51);
  });

  it('drops a time that is not a whole number', () => {
    expect(parseHistory([raw({ at: 1234.5 })])).toEqual([]);
    expect(parseHistory([raw({ at: Number.POSITIVE_INFINITY })])).toEqual([]);
    expect(parseHistory([raw({ at: '1700000000000' })])).toEqual([]);
  });

  it('keeps the good entries around a bad one', () => {
    const out = parseHistory([raw({ at: 5 }), raw({ at: 9e15 }), raw({ at: 6 })]);
    expect(out.map((e) => e.at)).toEqual([5, 6]);
  });

  it('the problem report builds from whatever was stored', () => {
    const history = parseHistory([raw({ at: 9e15 }), raw({ at: 8.64e15 }), raw()]);
    expect(() => report(history)).not.toThrow();
    expect(report(history)).not.toContain('Invalid');
  });

  it('every time the parser lets through can be printed and exported', () => {
    const odd = [0, -1, 1, 1.5, NOW, NOW + DAY, NOW + DAY + 1, 8.64e15, 8.64e15 + 1, 9e15, 1e21, 1e308, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER];
    const history = parseHistory(odd.map((at) => raw({ at })));
    expect(history.map((e) => e.at)).toEqual([1, NOW, NOW + DAY, NOW + DAY + 1, 8.64e15]);
    for (const e of history) expect(new Date(e.at).toLocaleString()).not.toContain('Invalid');
    expect(() => exportHistory(history, { version: '0', now: NOW })).not.toThrow();
    expect(() => report(history)).not.toThrow();
  });
});

describe('data, report: never throws, even on a record that skipped the parser', () => {
  const bad = (over: Partial<EpisodeRecord>): EpisodeRecord => ({
    at: NOW,
    kind: 'pre',
    outcome: 'cleared',
    reloads: 1,
    durationMs: 9000,
    adSeconds: 15,
    resumeDeltaSec: null,
    ...over,
  });

  it('prints a placeholder for a time that is not a date', () => {
    for (const at of [9e15, Number.NaN, Number.POSITIVE_INFINITY, -9e15]) {
      const history = [bad({ at })];
      expect(() => report(history)).not.toThrow();
      expect(report(history)).toContain('No idea when. Before the video, dodged after one refresh.');
      expect(report(history)).not.toContain('Invalid');
    }
  });

  it('still prints a real time as before', () => {
    expect(report([bad({ at: 0 })])).toContain('1 January 1970, 00:00:00 UTC. Before the video, dodged after one refresh. That took 9 seconds. The ad was 15 seconds long.\n');
  });
});

describe('data, history export: never throws on an odd clock', () => {
  it('writes a placeholder when the export time is not a date', () => {
    for (const now of [9e15, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => exportHistory([], { version: '0', now })).not.toThrow();
      expect(JSON.parse(exportHistory([], { version: '0', now })).exportedAt).toBe('unknown');
    }
    expect(JSON.parse(exportHistory([], { version: '0', now: 0 })).exportedAt).toBe('1970-01-01T00:00:00.000Z');
  });
});
