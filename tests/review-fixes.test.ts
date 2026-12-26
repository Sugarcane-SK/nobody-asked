// Holes found by the outside reviews of 0.14.2 (2026-12-20), each with the situation that showed it.

import { describe, expect, it } from 'vitest';
import { summarize, summaryText, type EpisodeRecord } from '../src/core/history';
import { NAVIGATION_GRACE_MS, createRunner } from '../src/core/runner';
import { DEFAULT_CONFIG, freshState, parseState, serializeState, step, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';
import { buildResumeUrl } from '../src/core/video-url';

const ID = 'dQw4w9WgXcQ';
const OTHER = 'aqz-KE-bpKQ';
const MINI = 'miniplayer';
const cfg = { ...DEFAULT_CONFIG, clearAfterMs: 3000, waitChoicesMs: [3000] };
const sample = (over: Partial<Sample>): Sample => ({
  now: 0, videoId: ID, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ...over,
});
const go = (s: EpisodeState, over: Partial<Sample>, c = cfg) => step(s, sample(over), c, () => 0);
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);
const watching = (time: number, over: Partial<Sample> = {}): EpisodeState => go(freshState(ID), { now: 1000, time, playing: true, duration: 3600, ...over }).state;

describe('the ad marker dropping out for a moment while the ad plays on', () => {
  it('a pre-roll on a video whose length is not known yet: nothing ends, nothing is learned from the ad', () => {
    let r = go(freshState(ID), { now: 1000, adShowing: true, time: 1, adDuration: 15 });
    r = go(r.state, { now: 2000, time: 2, playing: true, duration: 15 }); // the marker is gone, the ad is not
    expect(types(r)).toEqual([]);
    expect(r.state).toMatchObject({ phase: 'dodging', lastGoodTime: 0, mainDuration: null });
    r = go(r.state, { now: 2060, adShowing: true, time: 2.1, adDuration: 15 });
    r = go(r.state, { now: 4100, adShowing: true, time: 4.1, adDuration: 15 });
    expect(r.effects).toEqual([{ type: 'refresh', resumeSeconds: null, reloads: 1 }]);
  });

  it('the second ad of a break, with a length of its own', () => {
    const cover = { ...cfg, cover: true };
    let r = go(watching(900), { now: 2000, adShowing: true, time: 0.1, adDuration: 15 }, cover);
    r = go(r.state, { now: 20_000, adShowing: true, time: 3, adDuration: 30 }, cover);
    r = go(r.state, { now: 20_100, time: 3.1, playing: true, duration: 30 }, cover);
    expect(types(r)).toEqual([]);
    expect(r.state).toMatchObject({ phase: 'covering', lastGoodTime: 900, mainDuration: 3600 });
  });

  it('but an ad that is really over ends at once where the video is known, and within a second where it is not', () => {
    const cover = { ...cfg, cover: true };
    const known = go(watching(900), { now: 2000, adShowing: true, time: 0.1, adDuration: 15 }, cover).state;
    expect(types(go(known, { now: 17_000, time: 900, playing: true, duration: 3600 }, cover))).toEqual(['covered', 'restore-audio']);
    const first = go(freshState(ID), { now: 1000, adShowing: true, time: 0.1, adDuration: 15 }, cover).state;
    const other = go(first, { now: 16_000, time: 0.1, playing: true, duration: 3600 }, cover); // not the ad's length, but it can be the next one's
    expect(types(other)).toEqual([]);
    expect(types(go(other.state, { now: 16_500, time: 0.6, playing: true, duration: 3600 }, cover))).toEqual(['covered', 'restore-audio']);
    let r = go(freshState(ID), { now: 1000, adShowing: true, time: 0.1 }, cover); // neither length known
    r = go(r.state, { now: 16_000, time: 0.1, playing: true, duration: 3600 }, cover);
    expect(types(r)).toEqual([]);
    expect(types(go(r.state, { now: 16_900, time: 1, playing: true, duration: 3600 }, cover))).toEqual(['covered', 'restore-audio']);
  });
});

describe('the miniplayer is the same video', () => {
  const inMini = (): EpisodeState => {
    let s = watching(1800);
    for (let i = 1; i <= 10; i++) s = go(s, { now: 1000 + i * 1000, videoId: MINI, time: 1800 + i, playing: true, duration: 3600 }).state;
    return s;
  };

  it('an ad on screen when it is opened up again resumes where the video was, not at the start', () => {
    const r = go(inMini(), { now: 11_500, adShowing: true, time: 0.1 });
    expect(r.state).toMatchObject({ kind: 'mid', lastGoodTime: 1810 });
  });

  it('an ad in the first moments after it is opened up does too', () => {
    const s = go(inMini(), { now: 11_500, time: 1810.5, playing: true, duration: 3600 }).state;
    expect(go(s, { now: 12_000, adShowing: true, time: 0.1 }).state).toMatchObject({ kind: 'mid', lastGoodTime: 1810.5 });
  });

  it('the player is gone for a blink while YouTube moves it (36 ms on the real page): that is not leaving', () => {
    let s = watching(1800);
    const look = (now: number, over: Partial<Sample>): void => void (s = go(s, { now, ...over }).state);
    look(1100, { videoId: MINI, time: 1800.1, playing: true, duration: 3600 });
    look(2000, { videoId: null });
    look(2036, { videoId: MINI, time: 1801, playing: true, duration: 3600 });
    look(6000, { videoId: MINI, time: 1805, playing: true, duration: 3600 });
    expect(go(s, { now: 6100, adShowing: true, time: 0.1 }).state).toMatchObject({ kind: 'mid', lastGoodTime: 1805 });
  });

  it('closing it is leaving: an ad on the way back later is taken as it comes', () => {
    let s = inMini();
    for (const now of [11_500, 11_700, 12_100]) s = go(s, { now, videoId: null }).state;
    expect(s.videoId).toBeNull();
    expect(go(s, { now: 20_000, adShowing: true, time: 0.1 }).state).toMatchObject({ kind: 'pre', lastGoodTime: 0 });
  });

  it('...but not when another video was opened from there, or the miniplayer had moved on to one', () => {
    expect(go(inMini(), { now: 11_500, videoId: OTHER, adShowing: true, time: 0.1 }).state).toMatchObject({ kind: 'pre' });
    const moved = go(inMini(), { now: 11_500, videoId: MINI, time: 2, playing: true, duration: 200 }).state;
    expect(go(moved, { now: 12_000, adShowing: true, time: 0.1 }).state).toMatchObject({ kind: 'pre' });
  });

  it('a position carried that way never outlives the page', () => {
    expect(go(parseState(serializeState(inMini())) as EpisodeState, { now: 11_500, adShowing: true, time: 0.1 }).state.kind).toBe('pre');
  });
});

describe('slow connections', () => {
  /** A refresh that lands only after the old page had begun the next try. */
  const late = () => {
    const clock = { now: 1_800_000_000_000 };
    const page = { ad: false };
    const calls: string[] = [];
    const store = { raw: serializeState({ ...freshState(ID), phase: 'dodging', kind: 'mid', reloads: 7, episodeStart: clock.now - 60_000, lastGoodTime: 600, resumeTarget: 600, refreshAt: clock.now + 3000, mainDuration: 3600 }) as string | null };
    const runner = createRunner({
      config: cfg, now: () => clock.now, rand: () => 0,
      store: { load: () => store.raw, save: (raw) => void (store.raw = raw) },
      player: { read: (now) => sample({ now, adShowing: page.ad, time: page.ad ? 1 : 0 }), mute: () => {}, pause: () => {}, restoreAudio: () => {}, play: () => {}, seek: () => {}, refresh: (s) => void calls.push(`refresh:${s}`) },
    });
    return { clock, page, calls, runner };
  };

  it('the count goes on, so a stubborn ad still reaches the limit', () => {
    const w = late();
    w.runner.tick(); // the new page has no ad on it yet
    w.clock.now += 800;
    w.page.ad = true;
    w.runner.tick();
    expect(w.runner.getState()).toMatchObject({ phase: 'dodging', reloads: 7, kind: 'mid' });
    w.clock.now += 3100;
    w.runner.tick();
    expect(w.calls).toEqual(['refresh:600']);
    expect(w.runner.getState().reloads).toBe(8);
  });

  it('a page that takes its time is not cut off by a second refresh', () => expect(NAVIGATION_GRACE_MS).toBeGreaterThanOrEqual(20_000));
});

describe('an address with a # in it', () => {
  it('is refreshed for real every time: the same address with a # would only be a jump within the page', () => {
    expect(buildResumeUrl(`https://www.youtube.com/watch?v=${ID}#t=1m30s`, 90)).toBe(`https://www.youtube.com/watch?v=${ID}&t=90s`);
  });
});

describe('the log', () => {
  const row = (min: number, over: Partial<EpisodeRecord> = {}): EpisodeRecord => ({ at: 1_800_000_000_000 + min * 60_000, kind: 'mid', outcome: 'cleared', reloads: 1, durationMs: 9000, adSeconds: 15, resumeDeltaSec: 0, ...over });

  it('an ad that keeps coming back stays one ad, however long that takes, with its last result', () => {
    const s = summarize([row(0), row(4, { again: true }), row(8, { again: true, outcome: 'gave-up', reloads: 5 })]);
    expect(s).toMatchObject({ episodes: 1, cleared: 0, gaveUp: 1 });
  });

  it('the summary accounts for every ad it says were logged', () => {
    const text = summaryText(summarize([row(0), row(9, { outcome: 'skipped' }), row(20, { outcome: 'uncovered' }), row(30, { outcome: 'let-it-play' })]), 'x');
    expect(text).toContain('met four ads');
    expect(text).toContain('You let three play.');
  });
});

// The second look, at the fixes above.
describe('found in the fixes themselves', () => {
  it('the blink comes before the miniplayer was ever seen: the place is still kept', () => {
    let s = watching(1800);
    for (const [now, over] of [[1400, { videoId: null }], [1500, { videoId: MINI, time: 1800.5, playing: true, duration: 3600 }], [5000, { videoId: MINI, time: 1804, playing: true, duration: 3600 }]] as const) s = go(s, { now, ...over }).state;
    expect(go(s, { now: 5100, adShowing: true, time: 0.1 }).state).toMatchObject({ kind: 'mid', lastGoodTime: 1804 });
  });

  it('an ad covered in the miniplayer, then stopped in the player for a moment, does not cut the tie to the video', () => {
    const cover = { ...cfg, cover: true };
    let s = go(watching(1800), { now: 2000, videoId: MINI, time: 1801, playing: true, duration: 3600 }, cover).state;
    s = go(s, { now: 3000, videoId: MINI, adShowing: true, time: 0.1, adDuration: 15 }, cover).state;
    s = go(s, { now: 18_000, videoId: MINI, time: 15, duration: 15 }, cover).state; // ended, marker gone, still in the player
    s = go(s, { now: 18_300, videoId: MINI, time: 1801, playing: true, duration: 3600 }, cover).state;
    expect(go(s, { now: 19_000, adShowing: true, time: 0.1 }).state).toMatchObject({ kind: 'mid', lastGoodTime: 1801 });
  });

  it('the miniplayer had moved on to another video, which is then opened up: its place is learned within seconds', () => {
    let s = go(watching(1800), { now: 2000, videoId: MINI, time: 1801, playing: true, duration: 3600 }).state;
    for (let i = 0; i <= 10; i++) s = go(s, { now: 3000 + i * 1000, videoId: MINI, time: 100 + i, playing: true, duration: 500 }).state;
    for (let i = 1; i <= 5; i++) s = go(s, { now: 13_000 + i * 1000, videoId: OTHER, time: 110 + i, playing: true, duration: 500 }).state;
    expect(go(s, { now: 18_100, adShowing: true, videoId: OTHER, time: 0.1 }).state).toMatchObject({ kind: 'mid', lastGoodTime: 115 });
  });

  it('a page that took over 30 seconds: the near-zero position it first reports is not the viewer\'s', () => {
    let s = go(watching(600), { now: 2000, adShowing: true, time: 0.1 }, { ...cfg, waitChoicesMs: [0] }).state;
    let r = go(s, { now: 40_000 });
    expect(types(r)).toContain('timed-out');
    r = go(r.state, { now: 41_000, time: 0.3, playing: true, duration: 3600 }); // before it jumps to the resume point
    r = go(r.state, { now: 41_150, adShowing: true, time: 0.1 }, { ...cfg, waitChoicesMs: [0] });
    expect(r.effects.at(-1)).toMatchObject({ type: 'refresh', resumeSeconds: 600 });
    // once the video is really back, going to its start is the viewer's own choice again
    s = go(go(s, { now: 40_000 }).state, { now: 41_000, time: 601, playing: true, duration: 3600 }).state;
    s = go(s, { now: 42_000, time: 0.4, playing: true, duration: 3600 }).state;
    expect(go(s, { now: 42_150, adShowing: true, time: 0.1 }).state.kind).toBe('pre');
  });

  it('a stream scrubbed back while paused: the new place counts', () => {
    let s = freshState(ID);
    for (let i = 0; i < 60; i++) s = go(s, { now: 1000 + i * 150, time: 900 + i * 0.15, playing: true, duration: 1000 + i * 0.15 }).state;
    expect(s.live).toBe(true);
    s = go(s, { now: 20_000, time: 300, duration: 1019 }).state; // paused since, and dragged back
    expect(go(s, { now: 20_150, adShowing: true, time: 0.1 }).state.lastGoodTime).toBe(300);
  });

  it('after a computer slept, the place is where it was, not two minutes on', () => {
    expect(go(watching(100), { now: 1000 + 3_600_000, adShowing: true, time: 0.1 }).state.lastGoodTime).toBe(100);
  });
});
