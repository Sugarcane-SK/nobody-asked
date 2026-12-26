// Flows found by walking through every way of watching (owner, 2026-12-20).
// Each was first seen, or measured, on a real YouTube page; the notes say how.

import { describe, expect, it, vi } from 'vitest';
import { createRunner, NAVIGATION_GRACE_MS, type PlayerPort } from '../src/core/runner';
import { DEFAULT_CONFIG, freshState, letItPlay, parseState, resetEpisode, serializeState, step, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';

const ID = 'dQw4w9WgXcQ';
const cfg = { ...DEFAULT_CONFIG, clearAfterMs: 3000 };
const sample = (over: Partial<Sample>): Sample => ({
  now: 0, videoId: ID, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ready: true, ...over,
});
const go = (s: EpisodeState, over: Partial<Sample>, c = cfg) => step(s, sample(over), c, () => 0);
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);

/** A 213 s video seen at `time`, then an ad there and one refresh. */
const refreshedAt = (time: number, over: Partial<Sample> = {}): EpisodeState => {
  const s = go(freshState(ID), { now: 1000, time, playing: true, duration: 213 }).state;
  return go(s, { now: 1500, adShowing: true, time: 0.2, ...over }).state;
};

// A video that reaches its end before YouTube's page has finished loading starts again from 0:00 (6 of 6 runs, real page).
describe('back at the end of a video after a refresh', () => {
  it('holds the video still until the page is ready, then goes on from the very end: nothing plays twice', () => {
    let r = go(refreshedAt(213), { now: 4000, time: 210, playing: true, duration: 213, ready: false });
    expect(types(r)).toEqual(['pause']);
    r = go(r.state, { now: 4150, time: 210.1, duration: 213, ready: false });
    expect(types(r)).toEqual([]); // held already
    r = go(r.state, { now: 6000, time: 210.1, paused: true, duration: 213 });
    expect(r.effects).toEqual([{ type: 'seek', seconds: 212.9 }, { type: 'nudge-play' }]);
    r = go(r.state, { now: 6150, time: 212.95, playing: true, duration: 213 });
    expect(types(r)).toEqual([]); // once
  });

  it('then calls it dodged as before, when the end has passed without an ad', () => {
    let r = go(refreshedAt(213), { now: 4000, time: 210, playing: true, duration: 213 });
    expect(types(r)).toEqual(['seek']); // already playing: nothing to start
    r = go(r.state, { now: 4150, time: 213, duration: 213 });
    r = go(r.state, { now: 7200, time: 213, duration: 213 });
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
  });

  it('loses nothing when the ad came a little before the end', () => {
    const r = go(refreshedAt(211.4), { now: 4000, time: 210, playing: true, duration: 213 });
    expect(r.effects).toEqual([{ type: 'seek', seconds: 211.4 }]);
  });

  it('does the same after an ad that was covered because the page was scrolled (the owner saw the last 3 s twice)', () => {
    let r = go(refreshedAt(213), { now: 4000, adShowing: true, time: 0.1, scrolled: true });
    expect(r.state.phase).toBe('covering');
    r = go(r.state, { now: 20_000, time: 210, playing: true, duration: 213, scrolled: true });
    expect(types(r)).toEqual(['seek', 'covered', 'restore-audio']);
    expect(types(go(r.state, { now: 20_150, time: 212.95, playing: true, duration: 213 }))).toEqual([]);
  });

  it('is not held for ever on a page that never says it is ready', () => {
    let r = go(refreshedAt(213), { now: 4000, time: 210, playing: true, duration: 213, ready: false });
    r = go(r.state, { now: 14_100, time: 210, paused: true, duration: 213, ready: false });
    expect(types(r)).toEqual(['nudge-play']);
    expect(types(go(r.state, { now: 14_300, time: 210.2, playing: true, duration: 213, ready: false }))).toEqual([]);
  });

  it('never leaves the video held when it is switched off or the ad is let play meanwhile', () => {
    const held = go(refreshedAt(213), { now: 4000, time: 210, playing: true, duration: 213, ready: false }).state;
    expect(types(resetEpisode(held))).toContain('nudge-play');
    const r = go(letItPlay(held).state, { now: 6000, time: 210, paused: true, duration: 213 });
    expect(types(r)).toContain('nudge-play');
  });

  it('leaves the viewer alone who goes back into the video, and who watches to the end much later', () => {
    let r = go(refreshedAt(213), { now: 4000, time: 210, playing: true, duration: 213, ready: false });
    r = go(r.state, { now: 4200, time: 50, playing: true, duration: 213, ready: false });
    for (let now = 4350; now < 16_000; now += 150) {
      r = go(r.state, { now, time: 50 + (now - 4200) / 1000, playing: true, duration: 213 });
      expect(types(r).filter((t) => t === 'seek' || t === 'pause')).toEqual([]);
    }
    expect(types(go(r.state, { now: 160_000, time: 209, playing: true, duration: 213 }))).toEqual([]);
  });

  it('survives the reload', () => {
    expect(parseState(serializeState(refreshedAt(213)))).toMatchObject({ finishAt: 212.9 });
    expect(parseState(serializeState(refreshedAt(100)))).toMatchObject({ finishAt: null });
  });
});

describe('a live stream watched from behind', () => {
  const live = (time: number): EpisodeState => ({ ...go(freshState(ID), { now: 1000, time, playing: true, duration: 3000 }).state, live: true });
  it('is covered, not refreshed: a refresh lands at the live edge and the place is gone', () => {
    const r = go(live(1200), { now: 1500, adShowing: true, time: 0.1 });
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state.phase).toBe('covering');
  });
  it('is refreshed as before at the live edge, the usual delay included', () => {
    expect(types(go(live(2970), { now: 1500, adShowing: true, time: 0.1 }))).toContain('refresh');
  });
});

describe('the last refresh it is allowed, on a very slow connection', () => {
  const world = () => {
    const clock = { now: 10_000 };
    const store = { raw: null as string | null, load() { return this.raw; }, save(raw: string) { this.raw = raw; } };
    const page = { adShowing: true, time: 0.1, playing: true, duration: null as number | null };
    const effects: Effect[] = [];
    const player: PlayerPort = {
      read: (now) => ({ now, videoId: ID, seeking: false, adDuration: page.adShowing ? 30 : null, ready: true, ...page }),
      mute: vi.fn(), restoreAudio: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(), refresh: vi.fn(),
    };
    const load = () => createRunner({ player, store, config: { ...cfg, maxReloads: 2 }, rand: () => 0, now: () => clock.now, onEffect: (e) => void effects.push(e) });
    return { clock, store, page, effects, player, load };
  };
  /** Both tries used up; the second refresh takes longer than the old page waits for it. */
  const tooLate = () => {
    const w = world();
    w.load().tick();
    w.clock.now += 3000;
    const old = w.load();
    old.tick();
    expect(w.player.refresh).toHaveBeenCalledTimes(2);
    w.clock.now += NAVIGATION_GRACE_MS + 100;
    old.tick();
    expect(w.effects.filter((e) => e.type === 'gave-up')).toHaveLength(1);
    w.clock.now += 2000;
    return w;
  };
  it('still counts when the new page comes after the old one had given up: covered, no new fight, logged once', () => {
    const w = tooLate();
    const page = w.load();
    for (let i = 0; i < 40; i++) { page.tick(); w.clock.now += 150; }
    expect(w.player.refresh).toHaveBeenCalledTimes(2);
    expect(page.getState().phase).toBe('covering');
    Object.assign(w.page, { adShowing: false, time: 50, duration: 213 });
    for (let i = 0; i < 10; i++) { page.tick(); w.clock.now += 150; w.page.time += 0.15; }
    expect(page.getState().phase).toBe('idle');
    expect(w.effects.filter((e) => ['gave-up', 'covered', 'cleared', 'timed-out'].includes(e.type))).toHaveLength(1);
  });
  it('gives the sound back, and logs nothing more, when that page has no ad after all', () => {
    const w = tooLate();
    Object.assign(w.page, { adShowing: false, time: 50, duration: 213 });
    const page = w.load();
    for (let i = 0; i < 60; i++) { page.tick(); w.clock.now += 150; w.page.time += 0.15; }
    expect(page.getState().phase).toBe('idle');
    expect(w.player.restoreAudio).toHaveBeenCalled();
    expect(w.effects.filter((e) => ['gave-up', 'covered', 'cleared', 'timed-out'].includes(e.type))).toHaveLength(1);
  });
  it('does not touch a reload by hand after an ordinary give-up: that is a new start', () => {
    const w = world();
    w.load().tick(); w.clock.now += 3000; w.load().tick(); w.clock.now += 3000;
    w.load().tick(); // the ad is back on the page of the last refresh: given up there
    expect(w.effects.filter((e) => e.type === 'gave-up')).toHaveLength(1);
    w.clock.now += 3000;
    w.load().tick(); // F5
    expect(w.player.refresh).toHaveBeenCalledTimes(3);
  });
});
