// Found by the second round (all four models on 0.14.5's first draft, 2026-12-20). Each failed on that draft.

import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, freshState, letItPlay, parseState, resetEpisode, serializeState, step, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';

const A = 'dQw4w9WgXcQ';
const B = 'aqz-KE-bpKQ';
const C = 'SDDn4Kh65MA';
const cfg = { ...DEFAULT_CONFIG, clearAfterMs: 3000 };
const slow = { ...cfg, waitChoicesMs: [3000] };
const go = (s: EpisodeState, over: Partial<Sample>, c = cfg) =>
  step(s, { now: 0, videoId: A, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ready: true, ...over }, c, () => 0);
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);
const watching = (time: number, duration = 600): EpisodeState => go(freshState(A), { now: 1000, time, playing: true, duration }).state;

describe('a tab nobody has opened', () => {
  const muted = (): EpisodeState => go(freshState(A), { now: 1000, adShowing: true, asleep: true }).state;
  it('gives the sound back when the ad goes without an episode', () => {
    expect(types(go(muted(), { now: 2000, adShowing: true, asleep: true }))).toEqual(['mute']);
    expect(types(go(muted(), { now: 3000, duration: 600 }))).toEqual(['restore-audio']);
  });
  it('...and when it is switched off, or moves to another video', () => {
    expect(types(resetEpisode(muted(), 3000))).toEqual(['restore-audio']);
    expect(types(go(muted(), { now: 3000, videoId: B }))).toContain('restore-audio');
  });
  it('keeps what else that step had to say', () => {
    const back = go(go(watching(300), { now: 2000, adShowing: true, adDuration: 15 }).state, { now: 4000, time: 300, playing: true, duration: 600 }).state;
    const r = go(back, { now: 4500, videoId: B, adShowing: true, asleep: true });
    expect(types(r)).toEqual(['left', 'restore-audio', 'mute']);
  });
});

describe('the old video\'s ad, still hidden', () => {
  const hidden = (): EpisodeState => {
    const ad = { adShowing: true, adDuration: 15, playing: true };
    const r = go(go(watching(300), { now: 2000, time: 1, ...ad }, slow).state, { now: 2650, videoId: B, time: 1.6, ...ad }, slow);
    expect(r.state.oldAd).toMatchObject({ hidden: true });
    return r.state;
  };
  it('is let go when the viewer moves on again at once', () => {
    expect(types(go(hidden(), { now: 3000, videoId: C, duration: 300 }))).toContain('restore-audio');
    const away = go(hidden(), { now: 3000, videoId: null }).state; // (the player may only be moving: half a second's grace)
    expect(types(go(away, { now: 3600, videoId: null }))).toContain('restore-audio');
  });
  it('...and when the extension is switched off', () => {
    expect(types(resetEpisode(hidden(), 3000))).toEqual(['restore-audio']);
  });
});

describe('the end of a video', () => {
  const refreshedAtEnd = (): EpisodeState => go(go(watching(599.9), { now: 1500, time: 600, duration: 600 }).state, { now: 2000, adShowing: true, time: 0.2 }).state;
  it('a video found already ended is not told to play: that would start it from 0:00', () => {
    const r = go(refreshedAtEnd(), { now: 25_000, time: 600, duration: 600 }); // ended: not playing, and not paused either
    expect(types(r)).not.toContain('nudge-play');
  });
  it('a video held by us is started again (as before)', () => {
    const r = go(refreshedAtEnd(), { now: 25_000, time: 597, paused: true, duration: 600 });
    expect(types(r)).toContain('nudge-play');
  });
});

describe('the log', () => {
  const refreshed = (): EpisodeState => go(watching(300), { now: 2000, adShowing: true, adDuration: 15 }, slow).state;
  it('a viewer who leaves soon after the video is back has not seen a dodge proved: it is "left", with its wait', () => {
    let s = go(refreshed(), { now: 5000, adShowing: true, adDuration: 15 }, slow).state; // the refresh went out at 5000
    s = go({ ...s, phase: 'awaiting' }, { now: 7000, time: 300, playing: true, duration: 600 }, slow).state;
    const r = go(s, { now: 8000, videoId: B }, slow);
    expect(r.effects[0]).toMatchObject({ type: 'left', reloads: 1, waitMs: 3000 });
  });
  it('a given-up ad is not logged a second time when the viewer reloads by hand', () => {
    const gave = go(watching(300), { now: 2000, adShowing: true, adDuration: 15 }, { ...cfg, maxReloads: 0 }).state;
    expect(gave.gaveUp).toBe(true);
    const back = parseState(serializeState({ ...gave, reloads: 2, landed: true }));
    expect(back?.gaveUp).toBe(true);
  });
});

describe('a stream that has ended, reloaded', () => {
  it('stops being a stream after a minute even when the length read is the one saved', () => {
    const saved = parseState(serializeState({ ...watching(100, 7200), live: true, lenAt: 0 })) as EpisodeState;
    let s = saved;
    for (let now = 1000; now < 70_000; now += 1000) s = go(s, { now, time: 100 + now / 1000, playing: true, duration: 7200 }).state;
    expect(s.live).toBe(false);
  });
});

describe('"let the next ad play" in a tab opened later', () => {
  it('lets the ad play and gives the sound back', () => {
    const muted = go(freshState(A), { now: 1000, adShowing: true, asleep: true }).state;
    const r = go(muted, { now: 9000, adShowing: true, adDuration: 15, skip: true });
    expect(types(r)).toEqual(['let-it-play', 'restore-audio']);
  });
  it('and "let this one play" from idle does the same', () => {
    expect(letItPlay(freshState(A)).effects).toEqual([]);
  });
});
