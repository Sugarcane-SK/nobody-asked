// After the refresh limit the ad stays muted and covered to its end (owner, 2026-12-20). Until
// 0.14.3 it was let play, with sound, and the rest of its break with it.

import { describe, expect, it } from 'vitest';
import { BUILT_IN_PACKS } from '../src/core/roasts';
import { DEFAULT_CONFIG, freshState, letItPlay, step, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';

const ID = 'dQw4w9WgXcQ';
const cfg = { ...DEFAULT_CONFIG, maxReloads: 2, waitChoicesMs: [0] };
const sample = (over: Partial<Sample>): Sample => ({
  now: 0, videoId: ID, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ...over,
});
const go = (s: EpisodeState, over: Partial<Sample>) => step(s, sample(over), cfg, () => 0);
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);

/** An ad at 5:00 that has come back after both refreshes it was allowed. */
const atLimit = () => {
  let r = go(freshState(ID), { now: 1000, time: 300, playing: true, duration: 3600 });
  for (let i = 0; i < 3; i++) r = go(r.state, { now: 2000 + i * 1000, adShowing: true, time: 0.2, adDuration: 15 });
  return r;
};

describe('at the refresh limit', () => {
  it('the ad is muted and covered, not refreshed and not let play', () => {
    const r = atLimit();
    expect(types(r)).toEqual(['mute', 'gave-up']);
    expect(r.effects[1]).toMatchObject({ reloads: 2, kind: 'mid' });
    expect(r.state.phase).toBe('covering');
  });

  it('and so is the rest of its break, without another refresh', () => {
    let r = go(atLimit().state, { now: 18_000, adShowing: true, time: 14.9, adDuration: 15 });
    r = go(r.state, { now: 19_000, adShowing: true, time: 0.1, adDuration: 30 });
    expect(types(r)).toEqual([]);
    expect(r.state.phase).toBe('covering');
  });

  it('when it ends the sound comes back, and it is not logged a second time', () => {
    let r = go(atLimit().state, { now: 20_000, time: 300, playing: true, duration: 3600 });
    r = go(r.state, { now: 20_600, time: 300.6, playing: true, duration: 3600 });
    expect(types(r)).toEqual(['restore-audio']);
    expect(r.state).toMatchObject({ phase: 'idle', gaveUp: false, reloads: 0 });
  });

  it('"Let this one play" is the way out, should it ever cover something that is no ad; the next ad of the break is covered again', () => {
    const out = letItPlay(atLimit().state);
    expect(types(out)).toEqual(['restore-audio']); // it has its entry in the log already
    expect(out.state.phase).toBe('letting-play');
    let r = go(out.state, { now: 18_000, adShowing: true, time: 14.5, adDuration: 15 });
    expect(types(r)).toEqual([]);
    r = go(r.state, { now: 19_000, adShowing: true, time: 0.1, adDuration: 30 });
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state.phase).toBe('covering');
    r = go(r.state, { now: 50_000, time: 300, playing: true, duration: 3600 });
    expect(types(go(r.state, { now: 50_600, time: 300.6, playing: true, duration: 3600 }))).toEqual(['restore-audio']);
  });

  it('the next ad, later in the video, gets its own tries', () => {
    let r = go(atLimit().state, { now: 20_000, time: 300, playing: true, duration: 3600 });
    r = go(r.state, { now: 20_600, time: 300.6, playing: true, duration: 3600 });
    r = go(r.state, { now: 60_000, time: 340, playing: true, duration: 3600 });
    expect(types(go(r.state, { now: 60_100, adShowing: true, time: 0.1 }))).toContain('refresh');
  });

  it('a moment without the marker between two ads of the break does not start the refreshing again', () => {
    let r = go(atLimit().state, { now: 18_000 }); // the next ad is loading: nothing plays, no length
    expect(types(r)).toEqual([]);
    r = go(r.state, { now: 18_300, adShowing: true, time: 0.1, adDuration: 30 });
    expect(types(r)).toEqual([]);
    expect(r.state.phase).toBe('covering');
  });

  it('a finished ad left in the player does not hold the cover up for good', () => {
    let r = go(atLimit().state, { now: 18_000, time: 15, duration: 15 });
    r = go(r.state, { now: 18_600, time: 15, duration: 15 });
    expect(types(r)).toEqual(['restore-audio']);
  });

  it('into the miniplayer and back while it is covered: still given up, still one entry in the log', () => {
    const all: string[] = [];
    let s = atLimit().state;
    for (const over of [{ now: 5000, videoId: 'miniplayer', adShowing: true, time: 3 }, { now: 8000, adShowing: true, time: 6 }, { now: 20_000, time: 300, playing: true, duration: 3600 }, { now: 20_600, time: 300.6, playing: true, duration: 3600 }]) { const r = go(s, over); s = r.state; all.push(...types(r)); }
    expect(all).not.toContain('refresh');
    expect(all).not.toContain('covered');
    expect(s).toMatchObject({ phase: 'idle', gaveUp: false });
  });

  it('"let the next ad play" counts for an ad at the limit too', () => {
    const s = { ...go(freshState(ID), { now: 1000, time: 300, playing: true, duration: 3600 }).state, streak: { reloads: 2, at: 1000 } };
    expect(types(go(s, { now: 2000, adShowing: true, time: 0.1, skip: true }))).toEqual(['let-it-play']);
  });

  it('the cover says how many refreshes the ad had in all, and the log knows its length', () => {
    const s = { ...go(freshState(ID), { now: 1000, time: 300, playing: true, duration: 3600 }).state, streak: { reloads: 2, at: 1000 } };
    expect(go(s, { now: 2000, adShowing: true, time: 0.1, adDuration: 20 }).effects[1]).toMatchObject({ type: 'gave-up', reloads: 0, total: 2, adSeconds: 20 });
  });

  it('no line sends the viewer off to watch it', () => {
    for (const { pack } of BUILT_IN_PACKS) for (const line of pack.gaveUp) expect(line, pack.name).not.toMatch(/watch the ad|brace yourself|up to you|please proceed|dekh lo|chin up/i);
  });
});
