// Problems found by the hunt through every way of watching (four models, six groups of situations, 2026-12-20). Each test
// failed on 0.14.4 unless it says otherwise.

import { describe, expect, it, vi } from 'vitest';
import { createRunner, type PlayerPort } from '../src/core/runner';
import { DEFAULT_CONFIG, freshState, letItPlay, MINIPLAYER_ID, parseState, resetEpisode, serializeState, step, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';
import { parseHistory, summarize, summaryText } from '../src/core/history';

const A = 'dQw4w9WgXcQ';
const B = 'aqz-KE-bpKQ';
const C = 'SDDn4Kh65MA';
const cfg = { ...DEFAULT_CONFIG, clearAfterMs: 3000 };
const cover = { ...cfg, cover: true };
const slow = { ...cfg, waitChoicesMs: [3000] };
const go = (s: EpisodeState, over: Partial<Sample>, c = cfg) =>
  step(s, { now: 0, videoId: A, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ready: true, ...over }, c, () => 0);
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);
const watching = (time: number, duration = 600): EpisodeState => go(freshState(A), { now: 1000, time, playing: true, duration }).state;
const refreshed = (time = 300): EpisodeState => go(watching(time), { now: 2000, adShowing: true, time: 0.1, adDuration: 15 }).state;

describe('moving between videos', () => {
  it('two quick changes: the first video\'s place is not taken for the third one\'s', () => {
    let r = go(watching(300), { now: 1150, videoId: B, time: 300.1, playing: true, duration: 600 });
    r = go(r.state, { now: 1300, videoId: C, time: 300.3, playing: true, duration: 600 });
    r = go(r.state, { now: 1450, videoId: C, time: 300.4, playing: true, duration: 600 });
    r = go(r.state, { now: 2000, videoId: C, adShowing: true, time: 0.1, adDuration: 15 });
    expect(r.effects.at(-1)).toMatchObject({ type: 'refresh', resumeSeconds: null });
  });

  it('"let this one play" still holds when the miniplayer is opened and closed again', () => {
    const on = { adShowing: true, adDuration: 30, playing: true };
    let s = letItPlay(go(watching(300), { now: 2000, time: 1, ...on }, slow).state).state;
    let r = go(s, { now: 3000, time: 2, ...on }, slow);
    r = go(r.state, { now: 4000, videoId: MINIPLAYER_ID, time: 3, ...on }, cover);
    expect(types(r)).toEqual([]);
    r = go(r.state, { now: 5000, time: 4, ...on }, slow);
    expect(types(r)).toEqual([]);
    expect(r.state.phase).toBe('letting-play');
    s = go(r.state, { now: 31_000, time: 300, playing: true, duration: 600 }, slow).state;
    expect(s).toMatchObject({ phase: 'idle', lastGoodTime: 300 });
  });

  it('the old video\'s ad, which plays on for a second, stays hidden and is not put down to the new one (seen on a real page)', () => {
    const ad = { adShowing: true, adDuration: 15, playing: true };
    let r = go(go(watching(300), { now: 2000, time: 1, ...ad }, slow).state, { now: 2500, time: 1.5, ...ad }, slow);
    r = go(r.state, { now: 2650, videoId: B, time: 1.6, ...ad }, slow);
    expect(types(r)).toEqual([]); // still muted and covered
    r = go(r.state, { now: 3500, videoId: B, time: 2.5, ...ad }, slow);
    expect(types(r)).toEqual([]);
    r = go(r.state, { now: 3650, videoId: B, duration: null }, slow);
    expect(types(r)).toEqual(['restore-audio']);
    expect(r.state).toMatchObject({ videoId: B, phase: 'idle' });
  });

  it('...and an ad of the new video\'s own behind it is dealt with', () => {
    const r1 = go(go(watching(300), { now: 2000, time: 1, adShowing: true, adDuration: 15 }, slow).state, { now: 2650, videoId: B, time: 1.6, adShowing: true, adDuration: 15 }, slow);
    const r = go(r1.state, { now: 3650, videoId: B, adShowing: true, time: 0.1, adDuration: 20 }, slow);
    expect(types(r)).toEqual(['restore-audio', 'mute', 'announce']);
  });

  it('an ad after Replay, with the jump too quick to be seen, starts the video again and not at its end', () => {
    let r = go(watching(599.8), { now: 1400, time: 600, duration: 600 });
    r = go(r.state, { now: 9000, time: 0, duration: 600 });
    r = go(r.state, { now: 9100, adShowing: true, time: 0.1, adDuration: 15 });
    expect(r.effects.at(-1)).toMatchObject({ type: 'refresh', resumeSeconds: 0 });
  });

  it('the viewer\'s own jump before the new page has settled is kept', () => {
    let r = go(refreshed(), { now: 4000, time: 0, duration: 600 });
    r = go(r.state, { now: 5000, time: 100, seeking: true, duration: 600, touched: true });
    for (let now = 5200; now < 8000; now += 150) {
      r = go(r.state, { now, time: 100 + (now - 5200) / 1000, playing: true, duration: 600 });
      expect(types(r)).not.toContain('seek');
    }
  });

  it('YouTube\'s own jump there is not (as before)', () => {
    let r = go(refreshed(), { now: 4000, time: 50, seeking: true, duration: 600 });
    const all: string[] = [];
    for (let now = 4150; now < 7000; now += 150) { r = go(r.state, { now, time: 50 + (now - 4150) / 1000, playing: true, duration: 600 }); all.push(...types(r)); }
    expect(all).toContain('seek');
  });
});

describe('breaks and markers', () => {
  it('the marker dropping out during the second ad of a break leaves it covered, and the place kept', () => {
    let r = go(watching(300), { now: 2000, adShowing: true, time: 0.1, adDuration: 6, playing: true }, cover);
    r = go(r.state, { now: 9000, adShowing: true, time: 1, adDuration: 20, playing: true }, cover);
    for (let now = 9150; now < 11_000; now += 150) {
      r = go(r.state, { now, time: 1 + (now - 9000) / 1000, playing: true, duration: 20 }, cover);
      expect(types(r)).toEqual([]);
    }
    expect(r.state).toMatchObject({ phase: 'covering', lastGoodTime: 300 });
  });

  it('and so does one during an ad just as long as the video', () => {
    let r = go(watching(300, 900), { now: 2000, adShowing: true, time: 0.1, adDuration: 900.4, playing: true }, slow);
    r = go(r.state, { now: 3500, time: 1.5, playing: true, duration: 900.4 }, slow);
    expect(types(r)).toEqual([]);
    expect(r.state.lastGoodTime).toBe(300);
  });

  it('the end of an ad the viewer let play is not the start of another', () => {
    let r = go(letItPlay(go(watching(5), { now: 2000, adShowing: true, time: 1, adDuration: 30 }, slow).state).state, { now: 30_000, adShowing: true, time: 29.5, adDuration: 30 }, slow);
    r = go(r.state, { now: 31_000, adShowing: true, time: 5, adDuration: 600 }, slow); // the video is back, the marker a tick late
    expect(types(r)).toEqual([]);
    r = go(r.state, { now: 31_150, time: 5.1, playing: true, duration: 600 }, slow);
    expect(types(r)).toEqual(['restore-audio']);
  });

  // (Until 0.15.0 at once. But another length can be the next ad's, its marker still to come: that one was let through.)
  it('a video never seen before its ad is uncovered half a second after it', () => {
    const r = go(go(freshState(A), { now: 1000, adShowing: true, time: 1, adDuration: 15 }, cover).state, { now: 15_000, time: 0.1, playing: true, duration: 600 }, cover);
    expect(types(r)).toEqual([]);
    expect(types(go(r.state, { now: 15_500, time: 0.6, playing: true, duration: 600 }, cover))).toEqual(['covered', 'restore-audio']);
  });
});

describe('what the viewer does', () => {
  it('an ad they have paused is not refreshed into playing again, and the cover says why', () => {
    const ad = { adShowing: true, adDuration: 30 };
    let r = go(watching(300), { now: 2000, time: 0.5, playing: true, ...ad }, slow);
    r = go(r.state, { now: 5200, time: 2, paused: true, ...ad }, slow);
    expect(r.effects).toEqual([{ type: 'held', paused: true }]);
    r = go(r.state, { now: 60_000, time: 2, paused: true, ...ad }, slow);
    expect(types(r)).toEqual([]);
    r = go(r.state, { now: 60_150, time: 2.1, playing: true, ...ad }, slow);
    expect(types(r)).toEqual(['refresh']);
  });

  it('a covered ad they have paused says so, and goes back to normal', () => {
    const ad = { adShowing: true, adDuration: 30 };
    let r = go(watching(300), { now: 2000, time: 0.5, playing: true, ...ad }, cover);
    r = go(r.state, { now: 5200, time: 2, paused: true, ...ad }, cover);
    expect(r.effects).toEqual([{ type: 'held', paused: true }]);
    r = go(r.state, { now: 9000, time: 2.1, playing: true, ...ad }, cover);
    expect(types(r)).toEqual(['announce']);
  });

  it('an ad that never started (the browser blocks it) is refreshed as before: nobody paused it', () => {
    const r = go(go(watching(300), { now: 2000, adShowing: true, paused: true }, slow).state, { now: 5200, adShowing: true, paused: true }, slow);
    expect(types(r)).toEqual(['refresh']);
  });

  it('an ad that is only slow to begin is never called paused, however short the wait', () => {
    let r = go({ ...refreshed(), reloads: 2 }, { now: 4000, adShowing: true, unstarted: true });
    expect(types(r)).not.toContain('held');
    r = go(r.state, { now: 4300, adShowing: true, unstarted: true });
    expect(types(r)).not.toContain('held');
    expect(types(go(r.state, { now: 4600, adShowing: true, time: 0.2, playing: true, adDuration: 15 }))).toContain('refresh');
  });

  it('...but not for ever: after two refreshes it waits for the ad to start, and goes on once it has', () => {
    const stuck = { adShowing: true, unstarted: true };
    let state = watching(300);
    let sent = 0;
    let held = 0;
    for (let now = 2000; now < 120_000; now += 500) {
      const r = go(state, { now, ...stuck }, slow);
      state = r.state;
      sent += types(r).filter((t) => t === 'refresh').length;
      held += r.effects.filter((e) => e.type === 'held' && e.paused).length;
    }
    expect([sent, held, state.phase]).toEqual([2, 1, 'dodging']);
    expect(types(go(state, { now: 121_000, adShowing: true, time: 0.4, playing: true, adDuration: 15 }, slow))).toContain('refresh');
  });

  it('"let this one play" with the video already back does not undo a dodge that worked', () => {
    const back = go(refreshed(), { now: 4000, time: 300, playing: true, duration: 600 }).state;
    expect(letItPlay(back)).toEqual({ state: back, effects: [] });
  });

  it('lowering the limit in the middle of a fight ends it, and does not start it again', () => {
    const raw = serializeState({ ...refreshed(), reloads: 12 });
    // (until 0.17.4 it was cut to 5, and the other seven were missing from the stats)
    const kept = parseState(raw, 5) as EpisodeState;
    expect(kept.reloads).toBe(12);
    const r = go({ ...kept, awaitingSince: 5000 }, { now: 5000, adShowing: true, time: 0.2, playing: true, adDuration: 15 }, { ...cfg, maxReloads: 5 });
    expect(r.effects).toContainEqual(expect.objectContaining({ type: 'gave-up', reloads: 12 }));
    expect(parseState(raw.replace('"reloads":12', '"reloads":4000'), 5)).toBeNull(); // not ours
  });
});

describe('time that did not pass', () => {
  it('a computer that slept during the check is not a timeout, nor an hour-long dodge', () => {
    const asleep = go(refreshed(), { now: 3000, duration: 600 }).state;
    let r = go(asleep, { now: 3_603_000, duration: 600 });
    expect(types(r)).not.toContain('timed-out');
    const found: Effect[] = [];
    for (let i = 0; i < 30; i++) { r = go(r.state, { now: 3_603_150 + i * 150, time: 300 + i * 0.15, playing: true, duration: 600 }); found.push(...r.effects); }
    expect(found.find((e) => e.type === 'cleared')).toMatchObject({ durationMs: expect.any(Number) as number });
    expect((found.find((e) => e.type === 'cleared') as { durationMs: number }).durationMs).toBeLessThan(60_000);
  });

  it('a page that waits in a tab nobody has opened does not time out', () => {
    let r = { state: refreshed(), effects: [] as Effect[] };
    for (let now = 3000; now < 300_000; now += 1000) {
      r = go(r.state, { now, asleep: true });
      expect(types(r)).toEqual([]);
    }
    expect(r.state.phase).toBe('awaiting');
  });
});

describe('the log', () => {
  const back = (): EpisodeState => go(refreshed(), { now: 4000, time: 300, playing: true, duration: 600 }).state;
  it('keeps the refreshes when the viewer moves on during the check (it is not yet a proven dodge)', () => {
    expect(types(go(back(), { now: 5000, videoId: B }))).toEqual(['left', 'restore-audio']);
  });
  it('keeps the refreshes when they move on before it was clear, or switch the extension off', () => {
    const r = go(refreshed(), { now: 5000, videoId: B });
    expect(r.effects[0]).toMatchObject({ type: 'left', reloads: 1 });
    expect(resetEpisode(refreshed(), 5000).effects[0]).toMatchObject({ type: 'left', reloads: 1 });
  });
  it('another ad elsewhere in the video, soon after a dodge, is a second dodge and not the first again', () => {
    let r = { state: back(), effects: [] as Effect[] };
    for (let now = 4150; !types(r).includes('cleared'); now += 150) r = go(r.state, { now, time: 300 + (now - 4000) / 1000, playing: true, duration: 600 });
    const jumped = go(r.state, { now: 9000, time: 500, playing: true, duration: 600 }).state;
    expect(go(jumped, { now: 9500, adShowing: true, time: 0.1 }).state.again).toBe(false);
    expect(go(r.state, { now: 7500, adShowing: true, time: 0.1 }).state.again).toBe(true); // the same place: as before
  });
  it('says which days and versions it covers (a summary without them misled us on 2026-12-20)', () => {
    const one = { kind: 'mid', outcome: 'cleared', reloads: 1, durationMs: 9000, adSeconds: 20, resumeDeltaSec: 0 };
    const log = parseHistory([{ ...one, at: new Date(2026, 11, 12, 9).getTime() }, { ...one, at: new Date(2026, 11, 20, 4).getTime(), v: '0.14.5' }, { ...one, outcome: 'left', at: new Date(2026, 11, 20, 5).getTime(), v: '<b>' }]);
    const text = summaryText(summarize(log), '0.14.5');
    expect(text).toContain('met three ads from 12 December to 20 December 2026, on older versions and 0.14.5.');
    expect(text).toContain('It tried to dodge three and got rid of two');
    expect(text).toContain('One was cut short.');
    expect(text).toContain('During the video it got rid of two out of three.'); // "it" has no video to stand for here
  });
});

describe('loading the page', () => {
  const world = (over: Partial<EpisodeState> = {}) => {
    const clock = { now: 100_000 };
    const store = { raw: serializeState({ ...refreshed(), episodeStart: 98_000, awaitingSince: 99_000, ...over }) as string | null, load() { return this.raw; }, save(raw: string) { this.raw = raw; } };
    const page: Partial<Sample> = { adShowing: false, time: 300, playing: true, duration: 600 };
    const effects: Effect[] = [];
    const player: PlayerPort = { read: (now) => ({ now, videoId: A, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ready: true, ...page }), mute: vi.fn(), restoreAudio: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(), refresh: vi.fn() };
    const load = (maxReloads = 40) => createRunner({ player, store, config: { ...cfg, maxReloads }, rand: () => 0, now: () => clock.now, onEffect: (e) => void effects.push(e) });
    return { clock, store, page, effects, player, load };
  };

  it('a reload by hand during the check, or a copy of the tab, is a page of its own: no jump back, no second dodge, refreshes kept', () => {
    const w = world();
    w.load().tick(); // our refresh lands: the video is back
    Object.assign(w.page, { time: 30 });
    w.clock.now += 1000;
    const next = w.load();
    for (let i = 0; i < 40; i++) { next.tick(); w.clock.now += 150; w.page.time = 30 + i * 0.15; }
    expect(w.player.seek).not.toHaveBeenCalled();
    expect(w.effects.map((e) => e.type)).toEqual(['left', 'restore-audio'].slice(0, 1));
  });

  it('a page that is only slow is not given up for another refresh of the same page', () => {
    const w = world({ phase: 'idle', reloads: 0 });
    Object.assign(w.page, { adShowing: true, time: 1, duration: null });
    const old = w.load();
    old.tick();
    for (let i = 0; i < 300; i++) { w.clock.now += 150; old.tick(); } // 45 s
    expect(w.player.refresh).toHaveBeenCalledTimes(1);
  });

  it('another video clicked while the refresh is on its way is dealt with at once', () => {
    const w = world({ phase: 'idle', reloads: 0 });
    Object.assign(w.page, { adShowing: true, time: 1, duration: null });
    const old = w.load();
    old.tick();
    Object.assign(w.page, { videoId: B, adShowing: false, time: 0, duration: 200 });
    w.clock.now += 300;
    old.tick();
    expect(w.player.restoreAudio).toHaveBeenCalled();
    expect(old.getState()).toMatchObject({ videoId: B, phase: 'idle' });
  });

  it('a slow refresh that lands after the old page had covered the ad (typing by then) keeps its count and its place', () => {
    const w = world({ phase: 'covering', why: 'draft', reloads: 3, landed: false });
    Object.assign(w.page, { adShowing: true, time: 1, duration: null });
    const late = w.load();
    late.tick();
    expect(late.getState()).toMatchObject({ reloads: 4, kind: refreshed().kind, lastGoodTime: refreshed().lastGoodTime });
    expect(w.effects.map((e) => e.type)).not.toContain('left');
  });

  it('...but a reload by the viewer over such a cover is a new start', () => {
    const w = world({ phase: 'covering', why: 'draft', reloads: 3, landed: true });
    expect(w.load().getState()).toMatchObject({ phase: 'idle', reloads: 0 });
  });

  it('a mute is undone even if what was saved with it cannot be read', () => {
    const w = world();
    w.store.raw = '{broken';
    w.load();
    expect(w.player.restoreAudio).toHaveBeenCalled();
  });
});
