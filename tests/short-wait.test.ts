// A short wait before refreshing (owner, 2026-12-18): one of a few lengths per ad, kept for all its tries
// and logged, so real ads show which needs the fewest refreshes.

import { describe, expect, it } from 'vitest';
import { exportHistory, parseHistory, summarize, summaryText, type EpisodeRecord } from '../src/core/history';
import { DEFAULT_SETTINGS, parseSettings } from '../src/core/settings';
import { DEFAULT_CONFIG, freshState, parseState, serializeState, step, type Effect, type Sample } from '../src/core/state-machine';

const ID = 'dQw4w9WgXcQ';
const cfg = { ...DEFAULT_CONFIG, waitChoicesMs: [500, 1000, 2000] };
const sample = (over: Partial<Sample>): Sample => ({
  now: 0, videoId: ID, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ...over,
});
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);
const watched = step(freshState(ID), sample({ now: 1000, time: 120, playing: true }), cfg, () => 0).state;

describe('the wait before a refresh', () => {
  it('mutes and covers at once, and refreshes only when the chosen wait has passed', () => {
    const spotted = step(watched, sample({ now: 2000, adShowing: true, time: 0.1 }), cfg, () => 0.5); // the middle choice
    expect(types(spotted)).toEqual(['mute', 'announce']);
    expect(spotted.state).toMatchObject({ phase: 'dodging', waitMs: 1000 });
    const early = step(spotted.state, sample({ now: 2900, adShowing: true, time: 1 }), cfg, () => 0.5);
    expect(types(early)).toEqual([]);
    const due = step(early.state, sample({ now: 3000, adShowing: true, time: 1.1 }), cfg, () => 0.5);
    expect(types(due)).toEqual(['refresh']);
  });

  it('takes the wait set for each try (the page sets it to the reading time of that try\'s roast)', () => {
    const spotted = step(watched, sample({ now: 2000, adShowing: true }), cfg, () => 0.9);
    expect(spotted.state.waitMs).toBe(2000);
    const sent = step(spotted.state, sample({ now: 4000, adShowing: true }), cfg, () => 0);
    const again = step(sent.state, sample({ now: 6000, adShowing: true }), { ...cfg, waitChoicesMs: [2750] }, () => 0);
    expect(again.state).toMatchObject({ phase: 'dodging', waitMs: 2750, refreshAt: 8750 });
  });

  it('survives the reload, and a made-up stored value is not trusted', () => {
    const spotted = step(watched, sample({ now: 2000, adShowing: true }), cfg, () => 0.9).state;
    expect(parseState(serializeState(spotted))?.waitMs).toBe(2000);
    const tampered = serializeState({ ...spotted, waitMs: 9e9 });
    expect(parseState(tampered)?.waitMs).toBe(0);
  });

  it('notes how long it took for the video to be back, apart from the checking afterwards', () => {
    const spotted = step(watched, sample({ now: 2000, adShowing: true, time: 0.1 }), cfg, () => 0);
    const sent = step(spotted.state, sample({ now: 2500, adShowing: true }), cfg, () => 0);
    const back = step(sent.state, sample({ now: 5000, time: 121, playing: true }), cfg, () => 0);
    const done = step(back.state, sample({ now: 13000, time: 129, playing: true }), cfg, () => 0);
    expect(done.effects[0]).toMatchObject({ type: 'cleared', backMs: 3000, durationMs: 11000 });
  });

  it('times the video being back from the first moment it played, not from after a later stall', () => {
    const spotted = step(watched, sample({ now: 2000, adShowing: true, time: 0.1 }), cfg, () => 0);
    let r = step(spotted.state, sample({ now: 2500, adShowing: true }), cfg, () => 0);
    r = step(r.state, sample({ now: 5000, time: 121, playing: true }), cfg, () => 0);
    r = step(r.state, sample({ now: 6000, time: 122, playing: false }), cfg, () => 0);
    r = step(r.state, sample({ now: 9000, time: 122, playing: true }), cfg, () => 0);
    expect(parseState(serializeState(r.state))?.backAt).toBe(5000);
    r = step(r.state, sample({ now: 17000, time: 130, playing: true }), cfg, () => 0);
    expect(r.effects[0]).toMatchObject({ type: 'cleared', backMs: 3000 });
  });

  it('still knows how long the video took when the viewer paused it before the check ended', () => {
    const spotted = step(watched, sample({ now: 2000, adShowing: true, time: 0.1 }), cfg, () => 0);
    let r = step(spotted.state, sample({ now: 2500, adShowing: true }), cfg, () => 0);
    r = step(r.state, sample({ now: 5000, time: 121, playing: true }), cfg, () => 0);
    r = step(r.state, sample({ now: 40000, time: 125, playing: false }), cfg, () => 0);
    expect(r.effects[0]).toMatchObject({ type: 'cleared', backMs: 3000, durationMs: 38000 });
  });

  it('adds nothing where no wait is configured', () => {
    const r = step(watched, sample({ now: 2000, adShowing: true }), DEFAULT_CONFIG, () => 0);
    expect(types(r)).toEqual(['mute', 'announce', 'refresh']);
  });
});

describe('the "Wait before refreshing" setting', () => {
  it('waits long enough to read the roast unless a fixed wait is chosen (the random comparison was retired on 2026-12-18)', () => {
    expect(DEFAULT_SETTINGS.refreshWait).toBe('read');
    expect(parseSettings({}).refreshWait).toBe('read');
    expect(parseSettings({ refreshWait: 1000 }).refreshWait).toBe(1000);
    expect(parseSettings({ refreshWait: 0 }).refreshWait).toBe(0);
    expect(parseSettings({ refreshWait: 123 }).refreshWait).toBe('read');
    expect(parseSettings({ refreshWait: 'test' }).refreshWait).toBe('read');
  });
});

describe('what real ads tell us', () => {
  // The random comparison of waits was retired on 2026-12-18 (the wait now fits the roast); its tests went with it.
  const rec = (waitMs: number | undefined, reloads: number, outcome: EpisodeRecord['outcome'] = 'cleared', over: Partial<EpisodeRecord> = {}): EpisodeRecord => ({
    at: 1_700_000_000_000, kind: 'pre', outcome, reloads, durationMs: 9000, adSeconds: 15, resumeDeltaSec: null,
    ...(waitMs === undefined ? {} : { waitMs }),
    ...(outcome === 'cleared' ? { backMs: 1000 } : {}),
    ...over,
  });
  const text = (records: EpisodeRecord[]): string => summaryText(summarize(records), '1');

  it('keeps the wait with each logged ad, and drops a nonsense one or an old "drawn" mark', () => {
    expect(parseHistory([rec(500, 2, 'cleared', { again: true })])[0]).toMatchObject({ waitMs: 500, again: true, backMs: 1000 });
    expect(parseHistory([{ ...rec(500, 2), waitMs: -1 }])[0]).not.toHaveProperty('waitMs');
    expect(parseHistory([{ ...rec(500, 2), drawn: true }])[0]).not.toHaveProperty('drawn');
    expect(exportHistory(parseHistory([rec(2000, 1)]), { version: '1', now: 0 })).toContain('"waitMs": 2000');
  });

  it('says "to clear" from when the video was back, as the box does, not with the check after it', () => {
    expect(text([rec(500, 2, 'cleared', { durationMs: 14000, backMs: 6000 })])).toContain('took two refreshes and 6 seconds');
  });
});

describe('the summary counts ads, not returns', () => {
  it('folds a row marked as the same ad into the row before it', () => {
    const at = 1_700_000_000_000;
    const rows = parseHistory([
      { at, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 5000, adSeconds: 15, resumeDeltaSec: null },
      { at: at + 9000, kind: 'pre', outcome: 'cleared', reloads: 2, durationMs: 6000, adSeconds: 15, resumeDeltaSec: null, again: true },
    ]);
    const s = summarize(rows);
    expect(s.episodes).toBe(1);
    expect(s.cleared).toBe(1);
    expect(s.avgRefreshes).toBe(3);
  });

  it('no longer prints the retired comparison', () => {
    const at = 1_700_000_000_000;
    const text = summaryText(summarize(parseHistory([{ at, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 5000, adSeconds: 15, resumeDeltaSec: null, waitMs: 500, drawn: true }])), '1');
    expect(text).not.toContain('By wait before refreshing');
  });
});

describe('folding a returning ad into the right row', () => {
  const at = 1_700_000_000_000;
  const row = (outcome: string, reloads: number, extra: Record<string, unknown> = {}, t = 0) => ({ at: at + t, kind: 'pre', outcome, reloads, durationMs: 5000, adSeconds: 15, resumeDeltaSec: null, ...extra });

  it('looks past another tab\'s row to the ad it belongs to', () => {
    const s = summarize(parseHistory([row('cleared', 1), row('let-it-play', 0, {}, 2000), row('cleared', 2, { again: true }, 9000)]));
    expect(s.episodes).toBe(2);
    expect(s.cleared).toBe(1);
    expect(s.letItPlay).toBe(1);
  });

  it('leaves out a return whose first part is no longer in the history', () => {
    const s = summarize(parseHistory([row('cleared', 2, { again: true }), row('cleared', 1, {}, 60_000)]));
    expect(s.episodes).toBe(1);
    expect(s.cleared).toBe(1);
  });

  it('takes the later outcome when the ad was dodged and then played', () => {
    const s = summarize(parseHistory([row('cleared', 1), row('gave-up', 3, { again: true }, 9000)]));
    expect(s.episodes).toBe(1);
    expect(s.cleared).toBe(0);
    expect(s.gaveUp).toBe(1);
  });
});

describe('a returning ad that only timed out', () => {
  it('keeps the earlier result in the summary, as the stats do (a timeout is not a final result)', () => {
    const at = 1_700_000_000_000;
    const s = summarize(parseHistory([
      { at, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 5000, adSeconds: 15, resumeDeltaSec: null },
      { at: at + 40_000, kind: 'pre', outcome: 'timed-out', reloads: 1, durationMs: 31_000, adSeconds: 15, resumeDeltaSec: null, again: true },
    ]));
    expect(s.episodes).toBe(1);
    expect(s.cleared).toBe(1);
    expect(s.timedOut).toBe(0);
  });
});
