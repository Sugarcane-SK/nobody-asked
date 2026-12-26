import { describe, expect, it } from 'vitest';
import {
  exportHistory,
  MAX_EPISODES,
  OUTCOME_LABELS,
  parseHistory,
  recordEpisode,
  summarize,
  summaryText,
  type EpisodeRecord,
} from '../src/core/history';

const rec = (over: Partial<EpisodeRecord> = {}): EpisodeRecord => ({
  at: 1_700_000_000_000,
  kind: 'pre',
  outcome: 'cleared',
  reloads: 1,
  durationMs: 12_000,
  adSeconds: 15,
  resumeDeltaSec: null,
  ...over,
});

describe('recordEpisode', () => {
  it('appends without touching the input', () => {
    const before = [rec({ at: 1 })];
    const after = recordEpisode(before, rec({ at: 2 }));
    expect(after.map((e) => e.at)).toEqual([1, 2]);
    expect(before).toHaveLength(1);
  });

  it(`keeps only the newest ${MAX_EPISODES}`, () => {
    let h: EpisodeRecord[] = [];
    for (let i = 1; i <= MAX_EPISODES + 25; i++) h = recordEpisode(h, rec({ at: i }));
    expect(h).toHaveLength(MAX_EPISODES);
    expect(h[0]?.at).toBe(26);
    expect(h.at(-1)?.at).toBe(MAX_EPISODES + 25);
  });
});

describe('parseHistory', () => {
  it('accepts valid records and returns nothing for non-arrays', () => {
    expect(parseHistory([rec()])).toEqual([rec()]);
    expect(parseHistory(undefined)).toEqual([]);
    expect(parseHistory('x')).toEqual([]);
    expect(parseHistory({ 0: rec() })).toEqual([]);
  });

  it('drops bad entries instead of failing, and keeps the good ones', () => {
    const out = parseHistory([
      rec({ at: 1 }),
      null,
      'text',
      { ...rec(), outcome: 'exploded' },
      { ...rec(), kind: 'sideways' },
      { ...rec(), at: -5 },
      { ...rec(), at: Number.NaN },
      { ...rec(), reloads: 'many' },
      { ...rec(), reloads: -1 },
      rec({ at: 2 }),
    ]);
    expect(out.map((e) => e.at)).toEqual([1, 2]);
  });

  it('cleans odd numbers rather than trusting them', () => {
    const [e] = parseHistory([
      { ...rec(), reloads: 2.9, durationMs: -4, adSeconds: 99_999, resumeDeltaSec: 'x' },
    ]);
    expect(e).toMatchObject({ reloads: 2, durationMs: null, adSeconds: null, resumeDeltaSec: null });
  });

  it('never keeps anything that could identify what was watched', () => {
    const [e] = parseHistory([
      { ...rec(), videoId: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=x', title: 'secret', account: 'me@example.com' },
    ]);
    expect(Object.keys(e ?? {}).sort()).toEqual(
      ['adSeconds', 'at', 'durationMs', 'kind', 'outcome', 'reloads', 'resumeDeltaSec'].sort(),
    );
  });

  it('caps what it reads from storage', () => {
    const many = Array.from({ length: MAX_EPISODES + 50 }, (_, i) => rec({ at: i + 1 }));
    const out = parseHistory(many);
    expect(out).toHaveLength(MAX_EPISODES);
    expect(out[0]?.at).toBe(51);
  });
});

describe('summarize', () => {
  it('is all zeros and nulls for an empty history', () => {
    expect(summarize([])).toMatchObject({
      episodes: 0,
      attempts: 0,
      dodgeRate: null,
      firstTryRate: null,
      avgRefreshes: null,
      medianSeconds: null,
    });
  });

  it('counts tries, dodges and the other outcomes', () => {
    const s = summarize([
      rec({ reloads: 1, durationMs: 10_000 }),
      rec({ reloads: 3, durationMs: 20_000 }),
      rec({ outcome: 'timed-out', reloads: 2 }),
      rec({ outcome: 'gave-up', reloads: 6 }),
      rec({ outcome: 'let-it-play', reloads: 0 }), // chosen before any refresh: not a try
      rec({ outcome: 'post-roll', kind: 'mid', reloads: 0 }),
      rec({ outcome: 'ad-ended', reloads: 0 }),
    ]);
    expect(s).toMatchObject({
      episodes: 7,
      attempts: 4, // post-roll and ad-ended were not tries, and an ad the viewer chose to watch was not a failed one
      cleared: 2,
      timedOut: 1,
      gaveUp: 1,
      letItPlay: 1,
      postRoll: 1,
      adEnded: 1,
    });
    expect(s.dodgeRate).toBeCloseTo(0.5, 5);
    expect(s.firstTryRate).toBeCloseTo(0.5, 5);
    expect(s.avgRefreshes).toBe(2);
    expect(s.medianSeconds).toBe(15); // median of 10s and 20s
  });

  it('counts a covered ad as covered: not a dodge, not a try, and no part of the dodge rate', () => {
    const s = summarize([
      rec({ reloads: 1, durationMs: 10_000 }),
      rec({ outcome: 'covered', kind: 'mid', reloads: 0, durationMs: 15_000 }),
      rec({ outcome: 'covered', kind: 'pre', reloads: 0, durationMs: 6000 }),
      rec({ outcome: 'uncovered', reloads: 0 }),
    ]);
    expect(s).toMatchObject({ episodes: 4, attempts: 1, cleared: 1, covered: 2, dodgeRate: 1, medianSeconds: 10 });
    expect(s.byKind).toEqual({ pre: { attempts: 1, cleared: 1 }, mid: { attempts: 0, cleared: 0 }, post: { attempts: 0, cleared: 0 } });
    const text = summaryText(s, '1.0.0');
    expect(text).toContain('It tried to dodge one and got rid of it.');
    expect(text).toMatch(/two were covered/i);
    expect(summaryText(summarize([rec()]), '1.0.0')).not.toContain('covered');
    expect(parseHistory([rec({ outcome: 'covered' }), rec({ outcome: 'uncovered' })])).toHaveLength(2);
  });

  // Found in the owner's own log, 2026-12-26: "Every one it tried to dodge is gone", with one refreshed, back and covered.
  it.each(['covered', 'uncovered', 'ad-ended'] as const)('counts an ad that was refreshed and still there as a try that failed (%s)', (outcome) => {
    const s = summarize([rec({ reloads: 1 }), rec({ outcome, kind: 'post', reloads: 1 })]);
    expect(s).toMatchObject({ episodes: 2, attempts: 2, cleared: 1, dodgeRate: 0.5 });
    expect(s.byKind.post).toEqual({ attempts: 1, cleared: 0 });
    expect(summaryText(s, '1.0.0')).toContain('It tried to dodge two and got rid of one, which is 50%.');
  });
  it('makes no try of an ad that was never refreshed', () => {
    const none = (['covered', 'uncovered', 'ad-ended', 'let-it-play', 'skipped', 'post-roll', 'left'] as const).map((outcome) => rec({ outcome, reloads: 0 }));
    expect(summarize(none)).toMatchObject({ episodes: 7, attempts: 0, cleared: 0, dodgeRate: null, cutShort: 0 });
  });
  // The ad may have been back on screen when the viewer moved on: it was tried, and nobody can say it went.
  it('counts an ad cut short after a refresh as tried, and never as gone', () => {
    const s = summarize([rec({ reloads: 1 }), rec({ outcome: 'left', reloads: 1 }), rec({ outcome: 'left', reloads: 0 })]);
    expect(s).toMatchObject({ attempts: 2, cleared: 1, left: 2, cutShort: 1, dodgeRate: 0.5 });
    const text = summaryText(s, '1.0.0');
    expect(text).toContain('It tried to dodge two and got rid of one, which is 50%.');
    expect(text).toMatch(/two were cut short/i);
    expect(text).not.toContain('(100%)');
  });
  it('counts a dodged ad that came back and was then covered as one try, and not a dodge', () => {
    const s = summarize([rec({ at: 1_000_000, reloads: 2 }), rec({ at: 1_060_000, again: true, outcome: 'covered', reloads: 0 })]);
    expect(s).toMatchObject({ episodes: 1, attempts: 1, cleared: 0, covered: 1 });
  });

  it('splits ads by where they came: before, during and after the video', () => {
    const s = summarize([
      rec({ kind: 'pre' }),
      rec({ kind: 'pre', outcome: 'timed-out' }),
      rec({ kind: 'mid' }),
      rec({ kind: 'post', outcome: 'gave-up' }),
      rec({ kind: 'post' }),
    ]);
    expect(s.byKind).toEqual({ pre: { attempts: 2, cleared: 1 }, mid: { attempts: 1, cleared: 1 }, post: { attempts: 2, cleared: 1 } });
    expect(summaryText(s, '1.0.0')).toContain('Before the video it got rid of one out of two, during it one out of one, and at the end one out of two.');
  });

  it('takes the median of an odd count and ignores unknown durations', () => {
    const s = summarize([
      rec({ durationMs: 30_000 }),
      rec({ durationMs: 10_000 }),
      rec({ durationMs: 20_000 }),
      rec({ durationMs: null }),
    ]);
    expect(s.medianSeconds).toBe(20);
  });
});

describe('summaryText', () => {
  it('is one readable paragraph with the numbers in it', () => {
    const text = summaryText(summarize([rec(), rec({ outcome: 'timed-out' })]), '0.4.0');
    expect(text).toContain('Nobody Asked 0.4.0');
    expect(text).toContain('It tried to dodge two and got rid of one, which is 50%.');
    expect(text).toContain("The video didn't come back after one of them.");
    expect(text).not.toContain('\n');
  });

  it('says so when there is nothing yet', () => {
    expect(summaryText(summarize([]), '0.4.0')).toBe("There's nothing in the history of Nobody Asked 0.4.0.");
  });
});

describe('exportHistory', () => {
  it('produces a file with the summary, every episode, and a privacy note', () => {
    const history = [rec({ at: 1 }), rec({ at: 2, outcome: 'gave-up' })];
    const parsed = JSON.parse(exportHistory(history, { version: '0.4.0', now: Date.UTC(2026, 11, 12) })) as Record<string, unknown>;
    expect(parsed['app']).toBe('Nobody Asked');
    expect(parsed['version']).toBe('0.4.0');
    expect(parsed['exportedAt']).toBe('2026-12-12T00:00:00.000Z');
    expect(String(parsed['note'])).toContain('no video titles');
    expect((parsed['episodes'] as unknown[]).length).toBe(2);
    expect((parsed['summary'] as { episodes: number }).episodes).toBe(2);
  });

  it('can be read back by the same parser', () => {
    const history = [rec({ at: 5 }), rec({ at: 6, kind: 'mid', resumeDeltaSec: 0.2 })];
    const parsed = JSON.parse(exportHistory(history, { version: '1', now: 1 })) as { episodes: unknown };
    expect(parseHistory(parsed.episodes)).toEqual(history);
  });
});

describe('labels', () => {
  it('has a plain-language label for every outcome', () => {
    for (const outcome of ['cleared', 'timed-out', 'gave-up', 'let-it-play', 'skipped', 'post-roll', 'ad-ended'] as const) {
      expect(OUTCOME_LABELS[outcome].length).toBeGreaterThan(0);
    }
  });
});

describe('letting an ad play after refreshes have already failed', () => {
  it('still counts as a try the reload did not win', () => {
    const s = summarize([rec({ reloads: 1 }), rec({ outcome: 'let-it-play', reloads: 4 }), rec({ outcome: 'let-it-play', reloads: 0 })]);
    expect(s).toMatchObject({ attempts: 2, cleared: 1, dodgeRate: 0.5, letItPlay: 2 });
  });
});
