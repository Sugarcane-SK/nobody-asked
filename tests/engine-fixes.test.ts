// Tests for the engine findings of the 2026-12-15 bug hunt.
// Each block names the finding it pins. They run with no wait before a refresh, and the limit of 40.

import { describe, expect, it } from 'vitest';
import { nextLive, HEARTBEAT_MS } from '../src/core/live';
import {
  createRunner,
  MAX_EPISODE_AGE_MS,
  NAVIGATION_GRACE_MS,
  type PlayerPort,
  type StatePort,
} from '../src/core/runner';
import {
  DEFAULT_CONFIG,
  freshState,
  letItPlay,
  parseState,
  serializeState,
  step,
  type Config,
  type Effect,
  type EpisodeState,
  type Sample,
  type StepResult,
} from '../src/core/state-machine';

const cfg = DEFAULT_CONFIG;
const ID = 'dQw4w9WgXcQ';
const OTHER = 'bbbbbbbbbbb';
const rand = (): number => 0;
const HOUR = 3_600_000;

const sample = (o: Partial<Sample> = {}): Sample => ({
  now: 0,
  videoId: ID,
  adShowing: false,
  time: 0,
  seeking: false,
  playing: false,
  adDuration: null,
  duration: null,
  ...o,
});
const types = (r: StepResult): string[] => r.effects.map((e) => e.type);
const refreshOf = (effects: Effect[]): Extract<Effect, { type: 'refresh' }> | undefined =>
  effects.find((e): e is Extract<Effect, { type: 'refresh' }> => e.type === 'refresh');
const run = (s: EpisodeState, o: Partial<Sample>, c: Config = cfg): StepResult => step(s, sample(o), c, rand);
const ad = (s: EpisodeState, now: number, o: Partial<Sample> = {}, c: Config = cfg): StepResult =>
  run(s, { now, adShowing: true, time: 0.1, ...o }, c);

/** Watched to 120 s of a 600 s video, a mid-roll, and the refresh has gone out at `at`. */
function awaitingAt(at: number, c: Config = cfg): EpisodeState {
  const watched = run(freshState(ID), { now: at - 150, time: 120, playing: true, duration: 600 }, c).state;
  const r = ad(watched, at, {}, c);
  expect(r.state.phase).toBe('awaiting');
  return r.state;
}

/** A fake tab for runner-level tests: the store outlives a "reload", the runner does not. */
function makeTab(config: Config = cfg) {
  const clock = { now: 1_700_000_000_000 }; // a real date: stepping back an hour must not go below zero
  const store: StatePort & { raw: string | null } = {
    raw: null,
    load() {
      return this.raw;
    },
    save(raw) {
      this.raw = raw;
    },
  };
  const page = { videoId: ID as string | null, adShowing: false, time: 0, playing: false, duration: null as number | null };
  const calls: string[] = [];
  const effects: Effect[] = [];
  const player: PlayerPort = {
    read: (now) =>
      sample({ now, videoId: page.videoId, adShowing: page.adShowing, time: page.time, playing: page.playing, duration: page.adShowing ? null : page.duration }),
    mute: () => calls.push('mute'),
    restoreAudio: () => calls.push('restore'),
    play: () => calls.push('play'),
    pause: () => calls.push('pause'),
    seek: (s) => calls.push(`seek:${s}`),
    refresh: (r) => calls.push(`refresh:${r}`),
  };
  const boot = () => createRunner({ player, store, config, rand, now: () => clock.now, onEffect: (e) => effects.push(e) });
  const refreshes = (): number => calls.filter((c) => c.startsWith('refresh')).length;
  return { clock, store, page, calls, effects, boot, refreshes };
}

describe('P1-05: the clock is stepped backwards', () => {
  it('a video that never starts after a refresh still times out, and the sound comes back', () => {
    let s = awaitingAt(5_000_000);
    const base = 5_000_000 - HOUR; // the system clock was corrected back by an hour during the reload
    const seen: string[] = [];
    for (let ms = 0; ms <= cfg.awaitTimeoutMs + 5000; ms += 500) {
      const r = run(s, { now: base + ms, duration: 600 });
      s = r.state;
      seen.push(...types(r));
    }
    expect(s.phase).toBe('idle');
    // (before that, the usual nudges for a video that will not start)
    expect(seen.filter((t) => t !== 'nudge-play')).toEqual(['timed-out', 'restore-audio']);
  });

  it('the timeout is counted from the moment the clock was seen to have moved, not from zero', () => {
    const s = awaitingAt(5_000_000);
    const base = 5_000_000 - HOUR;
    const first = run(s, { now: base });
    expect(first.state.phase).toBe('awaiting');
    expect(run(first.state, { now: base + cfg.awaitTimeoutMs - 1 }).state.phase).toBe('awaiting');
    expect(run(first.state, { now: base + cfg.awaitTimeoutMs + 1 }).state.phase).toBe('idle');
  });

  it('a video that will not start is still nudged on time', () => {
    let s = run(awaitingAt(5_000_000), { now: 5_000_500 }).state; // stalled: the nudge clock starts
    expect(s.stalledSince).toBe(5_000_500);
    const base = 5_000_500 - HOUR;
    s = run(s, { now: base }).state;
    expect(types(run(s, { now: base + cfg.stalledNudgeMs - 1 }))).toEqual([]);
    expect(types(run(s, { now: base + cfg.stalledNudgeMs + 1 }))).toEqual(['nudge-play']);
  });

  it('"let this one play", pressed as the refresh went out, also stops waiting', () => {
    let s = letItPlay(awaitingAt(5_000_000)).state;
    expect(s).toMatchObject({ phase: 'letting-play', holdForAd: true });
    const base = 5_000_000 - HOUR;
    for (let ms = 0; ms <= cfg.awaitTimeoutMs + 5000; ms += 500) s = run(s, { now: base + ms }).state;
    expect(s.phase).toBe('idle');
  });

  it('a dodge is still cleared after 8 s of playback when the clock went back in the middle of it', () => {
    let r = run(awaitingAt(5_000_000), { now: 5_000_500, time: 120.2, playing: true });
    const base = 5_000_500 - HOUR;
    const seen: Effect[] = [];
    for (let ms = 0; ms <= cfg.clearAfterMs + 1000; ms += 500) {
      r = run(r.state, { now: base + ms, time: 120.2 + ms / 1000, playing: true });
      seen.push(...r.effects);
    }
    expect(seen.map((e) => e.type)).toEqual(['cleared', 'restore-audio']);
    // the time the episode took is never reported as a negative number
    const cleared = seen[0];
    expect(cleared !== undefined && cleared.type === 'cleared' && cleared.durationMs >= 0).toBe(true);
  });

  it('a refresh that had a pause before it (a setting, not the shipped config) is not put off by an hour', () => {
    const slow = { ...cfg, waitChoicesMs: [900] };
    const watched = run(freshState(ID), { now: 5_000_000, time: 120, playing: true }, slow).state;
    const dodging = ad(watched, 5_000_150, {}, slow).state;
    expect(dodging.phase).toBe('dodging');
    const base = 5_000_150 - HOUR;
    expect(types(ad(dodging, base, {}, slow))).toEqual([]); // the pause itself is still kept
    const r = ad(ad(dodging, base, {}, slow).state, base + 901, {}, slow);
    expect(types(r)).toEqual(['refresh']);
  });

  it('runner: a refresh that never navigated is tried again after the usual grace, not an hour later', () => {
    const w = makeTab();
    const a = w.boot();
    w.page.playing = true;
    w.page.time = 120;
    w.clock.now += 150;
    a.tick();
    w.page.adShowing = true;
    w.clock.now += 150;
    a.tick();
    expect(w.refreshes()).toBe(1);
    w.clock.now -= HOUR; // the clock is corrected; the page is still here
    a.tick();
    w.clock.now += NAVIGATION_GRACE_MS + 1;
    a.tick();
    expect(w.refreshes()).toBe(2);
  });

  it('documented limit: a step back during a long unseen gap hides the gap, and the position is taken as last seen', () => {
    // a background tab: last seen playing at 100 s, the next sample (an ad) is really 30 s later
    const seen = run(freshState(ID), { now: 5_000_000, time: 100, playing: true }).state;
    const r = ad(seen, 5_030_000 - HOUR);
    // without the step this would be 130. It errs early: 30 s are replayed, nothing is skipped.
    expect(refreshOf(r.effects)?.resumeSeconds).toBe(100);
  });

  it('the popup status keeps its heartbeat', () => {
    const prev = { phase: 'awaiting' as const, reloads: 1, at: 5_000_000 };
    expect(nextLive(prev, { phase: 'awaiting', reloads: 1 }, 5_000_000 - HOUR)).toEqual({ phase: 'awaiting', reloads: 1, at: 5_000_000 - HOUR });
    // an ordinary tick a moment later is still quiet until the heartbeat is due
    expect(nextLive(prev, { phase: 'awaiting', reloads: 1 }, 5_000_000 + HEARTBEAT_MS - 1)).toBeNull();
  });
});

describe('P1-01: a timeout does not hand the same ad a fresh streak', () => {
  const small = { ...cfg, maxReloads: 3 };
  /** One slow reload: the refresh goes out at `now`, nothing plays, and it times out. */
  const slowReload = (s: EpisodeState, now: number): { state: EpisodeState; refreshed: boolean; effects: string[] } => {
    const spotted = ad(s, now, {}, small);
    const timedOut = spotted.state.phase === 'awaiting' ? run(spotted.state, { now: now + small.awaitTimeoutMs + 1 }, small) : spotted;
    return { state: timedOut.state, refreshed: refreshOf(spotted.effects) !== undefined, effects: [...types(spotted), ...(timedOut === spotted ? [] : types(timedOut))] };
  };

  it('the same ad after a timeout continues the count, and the ceiling still holds', () => {
    let s = freshState(ID);
    let refreshed = 0;
    let now = 1_000_000;
    const all: string[] = [];
    for (let i = 0; i < 10; i++) {
      const r = slowReload(s, now);
      s = r.state;
      if (r.refreshed) refreshed++;
      all.push(...r.effects);
      now += 40_000;
    }
    expect(refreshed).toBe(small.maxReloads);
    expect(all).toContain('gave-up');
  });

  it('gives up with a sensible record: its own refreshes and a duration from when this ad was seen', () => {
    let s = freshState(ID);
    let now = 1_000_000;
    for (let i = 0; i < small.maxReloads; i++) {
      s = slowReload(s, now).state;
      now += 40_000;
    }
    const r = ad(s, now, {}, small);
    expect(r.effects).toEqual([{ type: 'mute' }, { type: 'gave-up', reloads: 0, total: small.maxReloads, kind: 'pre', durationMs: 0, adSeconds: null }]);
    expect(r.state.phase).toBe('covering');
  });

  it('each record still counts only its own refreshes, so nothing is counted twice in the stats', () => {
    const first = slowReload(freshState(ID), 1_000_000);
    const again = ad(first.state, 1_040_000, {}, small);
    expect(refreshOf(again.effects)?.reloads).toBe(1);
    const timedOut = run(again.state, { now: 1_040_000 + small.awaitTimeoutMs + 1 }, small);
    expect(timedOut.effects[0]).toMatchObject({ type: 'timed-out', reloads: 1 });
  });

  it('a different video starts from nothing', () => {
    let s = freshState(ID);
    let now = 1_000_000;
    for (let i = 0; i < small.maxReloads; i++) {
      s = slowReload(s, now).state;
      now += 40_000;
    }
    const r = ad(s, now, { videoId: OTHER }, small);
    expect(types(r)).toEqual(['mute', 'announce', 'refresh']);
  });

  it('eight seconds of ad-free playback after the timeout starts from nothing', () => {
    let s = freshState(ID);
    let now = 1_000_000;
    for (let i = 0; i < small.maxReloads; i++) {
      s = slowReload(s, now).state;
      now += 40_000;
    }
    s = run(s, { now, time: 5, playing: true }, small).state;
    s = run(s, { now: now + small.clearAfterMs - 1, time: 12.9, playing: true }, small).state;
    expect(types(ad(s, now + small.clearAfterMs, {}, small))).toContain('gave-up'); // not yet eight seconds
    s = run(s, { now: now + small.clearAfterMs, time: 13, playing: true }, small).state;
    expect(types(ad(s, now + small.clearAfterMs + 150, {}, small))).toEqual(['mute', 'announce', 'refresh']);
  });

  it('playback that is interrupted before eight seconds does not count', () => {
    let s = slowReload(slowReload(slowReload(freshState(ID), 1_000_000).state, 1_040_000).state, 1_080_000).state;
    s = run(s, { now: 1_120_000, time: 5, playing: true }, small).state;
    s = run(s, { now: 1_124_000, time: 9, playing: false }, small).state; // stalled or paused
    s = run(s, { now: 1_125_000, time: 9.5, playing: true }, small).state;
    s = run(s, { now: 1_129_000, time: 13.5, playing: true }, small).state; // only 4 s since it picked up again
    expect(types(ad(s, 1_129_150, {}, small))).toContain('gave-up');
  });

  it('an ad that shows after the bound has passed starts from nothing', () => {
    let s = freshState(ID);
    let now = 1_000_000;
    for (let i = 0; i < small.maxReloads; i++) {
      s = slowReload(s, now).state;
      now += 40_000;
    }
    const timedOutAt = now - 40_000 + small.awaitTimeoutMs + 1;
    expect(types(ad(s, timedOutAt + MAX_EPISODE_AGE_MS, {}, small))).toContain('gave-up');
    expect(types(ad(s, timedOutAt + MAX_EPISODE_AGE_MS + 1, {}, small))).toEqual(['mute', 'announce', 'refresh']);
  });

  it('after a dodge the count is remembered for 8 s of ad-free playback, then the next ad starts from nothing', () => {
    const one = slowReload(freshState(ID), 1_000_000).state;
    // the ad comes back, is refreshed, and this time the video plays for eight seconds
    let r = ad(one, 1_040_000, {}, small);
    r = run(r.state, { now: 1_041_000, time: 1, playing: true }, small);
    r = run(r.state, { now: 1_041_000 + small.clearAfterMs, time: 9, playing: true }, small);
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
    expect(r.state.streak).not.toBeNull(); // remembered: an ad that comes back still counts towards the limit
    // eight seconds of ad-free playback later it has gone for good
    let q = run(r.state, { now: 1_050_000, time: 20, playing: true }, small);
    q = run(q.state, { now: 1_058_000, time: 28, playing: true }, small);
    expect(q.state.streak).toBeNull();
    let s = q.state;
    let refreshed = 0;
    let now = 1_100_000;
    for (let i = 0; i < 10; i++) {
      const next = slowReload(s, now);
      s = next.state;
      if (next.refreshed) refreshed++;
      now += 40_000;
    }
    expect(refreshed).toBe(small.maxReloads); // a full fresh streak
  });

  it('the remembered count is saved, and read back strictly', () => {
    const timedOut = slowReload(freshState(ID), 1_000_000).state;
    const raw = JSON.parse(serializeState(timedOut)) as Record<string, unknown>;
    const withStreak = (streak: unknown): string => JSON.stringify({ ...raw, streak });
    const kept = parseState(serializeState(timedOut), small.maxReloads);
    expect(kept?.streak).toEqual({ reloads: 1, at: 1_000_000 + small.awaitTimeoutMs + 1, kind: 'pre', pos: 0 });
    for (const bad of [
      { reloads: 1.5, at: 5 },
      { reloads: -1, at: 5 },
      { reloads: 41, at: 5 }, // more than any setting allows
      { reloads: '1', at: 5 },
      { reloads: null, at: 5 },
      { reloads: 1, at: 'now' },
      { reloads: 1, at: -5 },
      { reloads: 1 },
      { at: 5 },
      [1, 5],
      3,
      'three',
      true,
    ]) {
      const parsed = parseState(withStreak(bad), small.maxReloads);
      expect(parsed).not.toBeNull(); // the rest of the state is still good
      expect(parsed?.streak).toBeNull();
    }
    expect(parseState(withStreak({ reloads: 0, at: 5 }), small.maxReloads)?.streak).toEqual({ reloads: 0, at: 5 });
    expect(parseState(withStreak({ reloads: small.maxReloads, at: 5 }), small.maxReloads)?.streak).toEqual({ reloads: small.maxReloads, at: 5 });
    // an older saved state has no such field
    const { streak: _dropped, ...legacy } = raw;
    expect(parseState(JSON.stringify(legacy))?.streak).toBeNull();
  });

  /**
   * One stubborn pre-roll on a connection where every page is blank for longer than the engine
   * waits. A new page only comes when the engine refreshed: when it stops, so do the loads.
   */
  const slowLoads = (w: ReturnType<typeof makeTab>, stepBackEvery = 0): number => {
    let loads = 0;
    for (; loads < 60; loads++) {
      const before = w.refreshes();
      const runner = w.boot();
      w.page.adShowing = false; // document_start: no player yet
      runner.tick();
      w.clock.now += cfg.awaitTimeoutMs + 1000; // still blank 31 s later: the wait runs out here
      if (stepBackEvery > 0 && loads % stepBackEvery === stepBackEvery - 1) w.clock.now -= HOUR;
      runner.tick();
      w.clock.now += cfg.awaitTimeoutMs + 1000; // (after a step back the wait starts again: see it out)
      runner.tick();
      w.clock.now += 500;
      w.page.adShowing = true; // the same pre-roll again
      runner.tick();
      if (w.refreshes() === before) break; // no refresh: this page stays
    }
    return loads;
  };

  it('runner: one stubborn ad on a connection where every reload takes longer than the timeout', () => {
    const w = makeTab();
    const loads = slowLoads(w);
    expect(w.refreshes()).toBe(cfg.maxReloads);
    expect(loads).toBe(cfg.maxReloads); // the page after the last refresh is the one that stays
    expect(w.effects.filter((e) => e.type === 'gave-up')).toHaveLength(1);
  });

  it('runner: the same, with the clock stepping back an hour every few reloads', () => {
    const w = makeTab();
    slowLoads(w, 7);
    expect(w.refreshes()).toBe(cfg.maxReloads);
    expect(w.effects.filter((e) => e.type === 'gave-up')).toHaveLength(1);
  });

  it('giving up ends the streak: nothing is carried on from there', () => {
    let s = freshState(ID);
    let now = 1_000_000;
    for (let i = 0; i < small.maxReloads; i++) {
      s = slowReload(s, now).state;
      now += 40_000;
    }
    expect(s.streak).not.toBeNull();
    const gaveUp = ad(s, now, {}, small);
    expect(types(gaveUp)).toContain('gave-up');
    expect(gaveUp.state.streak).toBeNull();
    // the same when the ceiling is reached without any timeout
    const stuck: EpisodeState = { ...awaitingAt(5000, small), reloads: small.maxReloads };
    expect(ad(stuck, 6000, {}, small).state.streak).toBeNull();
  });

  it('runner: after a give-up the viewer reloads the page, and the pre-roll there is dodged again', () => {
    const w = makeTab();
    slowLoads(w);
    expect(w.effects.filter((e) => e.type === 'gave-up')).toHaveLength(1);
    const spent = w.refreshes();
    // F5 while the ad that was given up on plays: a page the viewer loaded
    w.page.adShowing = false;
    w.clock.now += 5000;
    const b = w.boot();
    expect(b.getState()).toMatchObject({ phase: 'idle', reloads: 0, streak: null });
    w.page.adShowing = true;
    w.clock.now += 150;
    b.tick();
    expect(w.refreshes()).toBe(spent + 1);
    expect(w.effects.filter((e) => e.type === 'gave-up')).toHaveLength(1); // no second record
  });

  it('runner: a viewer\'s reload after a timeout also ends the streak', () => {
    const w = makeTab();
    const a = w.boot();
    w.page.adShowing = true;
    w.clock.now += 150;
    a.tick(); // refresh 1
    const blank = w.boot(); // the engine's own reload lands on a page that stays blank
    w.page.adShowing = false;
    w.clock.now += cfg.awaitTimeoutMs + 1000;
    blank.tick();
    expect(parseState(w.store.raw)).toMatchObject({ phase: 'idle', streak: { reloads: 1 } });
    // on that same page the count would carry on (pinned above); the viewer reloads instead
    w.clock.now += 1000;
    const b = w.boot();
    expect(b.getState().streak).toBeNull();
    expect(parseState(w.store.raw)?.streak).toBeNull();
  });
});

describe('sound left muted: the wait ran out on a blank page, then the viewer reloaded', () => {
  it('runner: a page that starts from a stored idle state asks for the sound back', () => {
    const w = makeTab();
    w.store.raw = serializeState({ ...freshState(ID), streak: { reloads: 1, at: w.clock.now - 2000 } });
    w.boot();
    expect(w.calls).toEqual(['restore']); // does nothing unless the tab still carries our mute
    // also for a plain idle state, whatever led to it
    const v = makeTab();
    v.store.raw = serializeState(freshState(ID));
    v.boot();
    expect(v.calls).toEqual(['restore']);
  });

  it('runner: asks once, not twice, when the stored episode is a leftover', () => {
    const w = makeTab();
    const longAgo = w.clock.now - MAX_EPISODE_AGE_MS - 1;
    w.store.raw = serializeState({ ...freshState(ID), phase: 'awaiting', reloads: 1, episodeStart: longAgo, awaitingSince: longAgo });
    w.boot();
    expect(w.calls).toEqual(['restore']);
  });

  it('runner: with nothing stored there is nothing to ask for, and its own refresh keeps the mute', () => {
    const w = makeTab();
    w.boot();
    expect(w.calls).toEqual([]);
    const own = makeTab();
    own.store.raw = serializeState({ ...freshState(ID), phase: 'awaiting', reloads: 1, episodeStart: own.clock.now - 500, awaitingSince: own.clock.now - 500 });
    own.boot();
    expect(own.calls).toEqual([]);
  });
});

describe('a refresh count that cannot be true is not read from tab storage', () => {
  // The page shares the tab's sessionStorage with the page script. A count far below zero would
  // otherwise keep the ceiling from ever being reached.
  const stored = (reloads: unknown): string =>
    JSON.stringify({ ...(JSON.parse(serializeState({ ...awaitingAt(5000), reloads: 1 })) as object), reloads });

  it('only a whole number from 0 to the ceiling is accepted', () => {
    for (const bad of [-1e9, -1, 1e300, 1.5, Number.NaN, cfg.maxReloads + 1, '3', null, [2]]) {
      expect(parseState(stored(bad))).toBeNull();
    }
    expect(parseState(stored(0))?.reloads).toBe(0);
    expect(parseState(stored(cfg.maxReloads))?.reloads).toBe(cfg.maxReloads);
  });

  it('the ceiling is the one in force', () => {
    expect(parseState(stored(7), 6)?.reloads).toBe(6); // the limit was lowered mid-fight: reached, not forgotten
    expect(parseState(stored(6), 6)?.reloads).toBe(6);
    expect(parseState(stored(80), 100)?.reloads).toBe(80);
  });

  it('runner: a planted count is thrown away with the state, and the ceiling holds from zero', () => {
    const w = makeTab({ ...cfg, maxReloads: 3 });
    w.store.raw = JSON.stringify({ ...(JSON.parse(serializeState({ ...freshState(ID), phase: 'awaiting', awaitingSince: w.clock.now - 500, episodeStart: w.clock.now - 500 })) as object), reloads: -1e9 });
    let runner = w.boot();
    expect(runner.getState()).toEqual(freshState(null));
    w.page.adShowing = true;
    for (let i = 0; i < 10; i++) {
      const before = w.refreshes();
      w.clock.now += 150;
      runner.tick();
      if (w.refreshes() > before) runner = w.boot(); // the reload lands, the ad is still there
    }
    expect(w.refreshes()).toBe(3);
    expect(w.effects.filter((e) => e.type === 'gave-up')).toHaveLength(1);
  });
});

describe('P1-02: seeking straight into a mid-roll', () => {
  const watched = (): EpisodeState => run(freshState(ID), { now: 1000, time: 100, playing: true, duration: 3600 }).state;

  it('resumes where the viewer seeked to, not where they were before', () => {
    // the bar is dragged to 2000 s: the element reports seeking, with currentTime already the target
    const seeking = run(watched(), { now: 1150, time: 2000, seeking: true, duration: 3600 }).state;
    const r = ad(seeking, 1300, { adDuration: 15 });
    expect(refreshOf(r.effects)).toEqual({ type: 'refresh', resumeSeconds: 2000, reloads: 1 });
    expect(r.state).toMatchObject({ kind: 'mid', lastGoodTime: 2000, resumeTarget: 2000 });
  });

  it('takes the last place the bar was dragged to', () => {
    let s = run(watched(), { now: 1150, time: 900, seeking: true }).state;
    s = run(s, { now: 1300, time: 2000, seeking: true }).state;
    expect(refreshOf(ad(s, 1450).effects)?.resumeSeconds).toBe(2000);
  });

  it('a settled sample after the seek is the truth, and the seek is forgotten', () => {
    let s = run(watched(), { now: 1150, time: 2000, seeking: true }).state;
    s = run(s, { now: 1300, time: 1998.4, playing: true }).state; // snapped to a keyframe
    expect(refreshOf(ad(s, 1450).effects)?.resumeSeconds).toBe(1998);
    // and it does not come back for a later ad
    s = run(s, { now: 1600, time: 1999, playing: true }).state;
    expect(refreshOf(ad(s, 1750).effects)?.resumeSeconds).toBe(1999);
  });

  it('a seek backwards counts too', () => {
    const s = run(watched(), { now: 1150, time: 12, seeking: true }).state;
    expect(refreshOf(ad(s, 1300).effects)?.resumeSeconds).toBe(12);
  });

  it('a seek back to the very start replaces an earlier target', () => {
    let s = run(watched(), { now: 1150, time: 2000, seeking: true }).state;
    s = run(s, { now: 1300, time: 0, seeking: true }).state; // dragged on, all the way to 0
    const r = ad(s, 1450);
    expect(r.state).toMatchObject({ kind: 'pre', lastGoodTime: 0, seekTarget: null });
    expect(refreshOf(r.effects)?.resumeSeconds).toBe(0); // certainly not 2000, nor an older t= in the address
  });

  it('a seek that lands at the very end is a post-roll: refreshed to the last few seconds', () => {
    const s = run(watched(), { now: 1150, time: 3598, seeking: true, duration: 3600 }).state;
    const r = ad(s, 1300);
    expect(r.state.kind).toBe('post');
    expect(refreshOf(r.effects)?.resumeSeconds).toBe(3597);
  });

  it('after a refresh, the player finding its own place is not taken for the viewer seeking', () => {
    // the new page starts near zero and seeks to the resume point: neither sample moves the target
    let s = run(awaitingAt(5000), { now: 5500, time: 0.4, seeking: true }).state;
    s = run(s, { now: 5650, time: 0.4, playing: true }).state;
    const r = ad(s, 5800);
    expect(refreshOf(r.effects)?.resumeSeconds).toBe(120);
  });

  it('once the resume has worked, a seek by the viewer into another ad is honoured', () => {
    let s = run(awaitingAt(5000), { now: 5500, time: 120.3, playing: true }).state; // arrived
    s = run(s, { now: 6000, time: 400, seeking: true }).state;
    const r = ad(s, 6150);
    expect(refreshOf(r.effects)).toMatchObject({ resumeSeconds: 400, reloads: 2 });
  });

  it('the seek target is not written to tab storage', () => {
    const seeking = run(watched(), { now: 1150, time: 2000, seeking: true }).state;
    expect(serializeState(seeking)).toBe(serializeState({ ...seeking, seekTarget: null }));
    expect(parseState(serializeState(seeking))?.seekTarget).toBeNull();
  });
});

describe('P1-03: leaving a live stream for another video', () => {
  it('a stream whose length grows: the next video\'s pre-roll stays a pre-roll', () => {
    let s = run(freshState(ID), { now: 1000, time: 7000, playing: true, duration: 7218 }).state;
    // the address already shows the new video, the <video> still holds the stream, whose length has grown
    s = run(s, { now: 1150, videoId: OTHER, time: 7000.15, playing: true, duration: 7218.15 }).state;
    expect(s).toMatchObject({ lastGoodTime: 0, mainDuration: null, live: false });
    const r = ad(s, 1300, { videoId: OTHER });
    expect(r.state.kind).toBe('pre');
    expect(refreshOf(r.effects)?.resumeSeconds).toBeNull();
  });

  it('a stream with no length at all (the element says Infinity): the same', () => {
    let s = run(freshState(ID), { now: 1000, time: 7000, playing: true, duration: null }).state;
    s = run(s, { now: 1150, videoId: OTHER, time: 7000.15, playing: true, duration: null }).state;
    expect(s.lastGoodTime).toBe(0);
    const r = ad(s, 1300, { videoId: OTHER });
    expect(r.state.kind).toBe('pre');
    expect(refreshOf(r.effects)?.resumeSeconds).toBeNull();
  });

  it('nothing known about the stream is carried over: not its length, not that it was live', () => {
    let s = freshState(ID);
    for (let i = 0; i < 20; i++) s = run(s, { now: 1000 + i * 150, time: 7000 + i * 0.15, playing: true, duration: 7003 + i * 0.15 }).state;
    expect(s.live).toBe(true);
    s = run(s, { now: 4000, videoId: OTHER, time: 0, duration: null }).state;
    expect(s).toMatchObject({ videoId: OTHER, live: false, mainDuration: null, lastGoodTime: 0, kind: 'pre' });
  });

  it('the new video is read as soon as it is really there', () => {
    let s = run(freshState(ID), { now: 1000, time: 7000, playing: true, duration: 7218 }).state;
    s = run(s, { now: 1150, videoId: OTHER, time: 7000.15, playing: true, duration: 7218.15 }).state;
    s = run(s, { now: 2000, videoId: OTHER, time: 2, playing: true, duration: 241 }).state;
    expect(s).toMatchObject({ lastGoodTime: 2, mainDuration: 241, staleTime: null });
    // and for a new video that is itself a stream with no length
    let t = run(freshState(ID), { now: 1000, time: 7000, playing: true, duration: null }).state;
    t = run(t, { now: 1150, videoId: OTHER, time: 7000.15, playing: true, duration: null }).state;
    t = run(t, { now: 2000, videoId: OTHER, time: 90_000, playing: true, duration: null }).state;
    expect(t).toMatchObject({ lastGoodTime: 90_000, staleTime: null });
  });

  it('a new video that only happens to be a little longer than the old one is not taken for it', () => {
    // same position, 3 s longer, 150 ms later: a stream cannot have grown that much
    let s = run(freshState(ID), { now: 1000, time: 300, playing: true, duration: 600 }).state;
    s = run(s, { now: 1150, videoId: OTHER, time: 300.2, playing: true, duration: 603 }).state;
    expect(s.lastGoodTime).toBe(300.2);
  });
});

describe('P1-04 / P2-04: a live stream watched at the live edge', () => {
  /** Model A: the element reports a finite length that grows smoothly, a few seconds ahead. */
  const smoothEdge = (): EpisodeState => {
    let s = freshState(ID);
    for (let i = 0; i < 20; i++) s = run(s, { now: 1000 + i * 150, time: 7000 + i * 0.15, playing: true, duration: 7003 + i * 0.15 }).state;
    return s;
  };

  it('growing length, smooth: a mid-roll is dodged, not waved through as a post-roll', () => {
    const s = smoothEdge();
    expect(s.live).toBe(true);
    const r = ad(s, 4000, { adDuration: 15 });
    expect(types(r)).toEqual(['mute', 'announce', 'refresh']);
    expect(r.state.kind).toBe('mid');
  });

  it('growing length, in steps (a segment at a time): the same', () => {
    let s = freshState(ID);
    // the length jumps by 5 s every 5 s; the first jump comes 2 s after the page was first read
    for (let ms = 0; ms <= 14_000; ms += 500) {
      const segments = Math.floor((ms + 3000) / 5000);
      s = run(s, { now: 1000 + ms, time: 7000 + ms / 1000, playing: true, duration: 7001 + segments * 5 }).state;
    }
    expect(s.live).toBe(true);
    expect(types(ad(s, 15_200))).toEqual(['mute', 'announce', 'refresh']);
  });

  it('growing length seen only once a minute (a background tab): the same', () => {
    let s = run(freshState(ID), { now: 1000, time: 7000, playing: true, duration: 7003 }).state;
    s = run(s, { now: 61_000, time: 7060, playing: true, duration: 7063 }).state;
    expect(s.live).toBe(true);
    expect(types(ad(s, 61_150))).toEqual(['mute', 'announce', 'refresh']);
  });

  it('no length at all (the element says Infinity, the page script reports null): a mid-roll is dodged', () => {
    // Model B, the one tests/state-machine.test.ts uses
    let s = freshState(ID);
    for (let i = 0; i < 20; i++) s = run(s, { now: 1000 + i * 150, time: 7000 + i * 0.15, playing: true, duration: null }).state;
    expect(s.mainDuration).toBeNull();
    expect(types(ad(s, 4000))).toEqual(['mute', 'announce', 'refresh']);
  });

  it('a paused stream still grows, and is still known as one', () => {
    let s = freshState(ID);
    for (let i = 0; i < 20; i++) s = run(s, { now: 1000 + i * 150, time: 7000, playing: false, duration: 7003 + i * 0.15 }).state;
    expect(s.live).toBe(true);
  });

  it('an ordinary video is not taken for a stream: its post-roll is still a post-roll', () => {
    let s = freshState(ID);
    for (let i = 0; i < 40; i++) s = run(s, { now: 1000 + i * 150, time: 206 + i * 0.15, playing: true, duration: 213 }).state;
    expect(s.live).toBe(false);
    expect(ad(s, 7000).state.kind).toBe('post');
  });

  it('one jump in length (an ad\'s length read for a moment, then the video\'s) is not growth', () => {
    let s = run(freshState(ID), { now: 1000, time: 0.2, playing: true, duration: 15 }).state;
    s = run(s, { now: 1150, time: 208.5, playing: true, duration: 213 }).state;
    s = run(s, { now: 1300, time: 208.65, playing: true, duration: 213 }).state;
    expect(s.live).toBe(false);
    expect(ad(s, 1450).state.kind).toBe('post');
  });

  it('a length that wobbles by a fraction of a second, or creeps up over minutes, is not growth', () => {
    let s = run(freshState(ID), { now: 1000, time: 100, playing: true, duration: 213 }).state;
    s = run(s, { now: 1150, time: 100.15, playing: true, duration: 213.04 }).state;
    s = run(s, { now: 1300, time: 100.3, playing: true, duration: 213.02 }).state;
    s = run(s, { now: 1450, time: 100.45, playing: true, duration: 213.06 }).state;
    s = run(s, { now: 61_000, time: 160, playing: true, duration: 214.2 }).state;
    expect(s.live).toBe(false);
  });

  it('once known, it stays known across the engine\'s own reload and the viewer\'s', () => {
    const s = smoothEdge();
    expect(parseState(serializeState(s))?.live).toBe(true);
    expect(parseState(JSON.stringify({ ...JSON.parse(serializeState(s)), live: 'yes' }))?.live).toBe(false);

    const w = makeTab();
    const a = w.boot();
    w.page.playing = true;
    for (let i = 0; i < 20; i++) {
      w.page.time = 7000 + i * 0.15;
      w.page.duration = 7003 + i * 0.15;
      w.clock.now += 150;
      a.tick();
    }
    expect(a.getState().live).toBe(true);
    w.clock.now += 6000; // long enough for the position write that carries it
    w.page.time += 6;
    w.page.duration = 7012;
    a.tick();
    // the viewer reloads; one sample of the new page, then a mid-roll at the edge
    const b = w.boot();
    w.clock.now += 150;
    w.page.time = 7010;
    w.page.duration = 7013;
    b.tick();
    w.page.adShowing = true;
    w.clock.now += 150;
    b.tick();
    expect(w.effects.map((e) => ('kind' in e ? e.kind : ''))).not.toContain('post');
    expect(w.calls).toEqual(['restore', 'mute', 'refresh:7010']); // 'restore': asked for at the start of the viewer's page
  });

  it('a background tab on a stream is not held back to a length that was read a minute ago', () => {
    let s = run(freshState(ID), { now: 1000, time: 7000, playing: true, duration: 7003 }).state;
    s = run(s, { now: 61_000, time: 7060, playing: true, duration: 7063 }).state;
    const r = ad(s, 121_000); // a minute unseen: the stream is at about 7120, its length about 7123
    expect(refreshOf(r.effects)?.resumeSeconds).toBe(7120);
  });
});

describe('P2-05 (NOT fixed): an ad already on screen when the watch page is first sampled', () => {
  // (The miniplayer is no longer leaving: see review-fixes.test.ts. And being gone for half a second is not either.)
  // Leaving the watch page wipes what the engine knew, and it stays wiped. Bringing the old position
  // back was tried and taken out again: it also overrode a viewer's own t= link to the same video,
  // and what the miniplayer really does is not verified. So this is the behaviour, as before.
  it('back from a page that is not a watch page, with an ad showing: a pre-roll, reloaded at the address as it is', () => {
    const watched = run(freshState(ID), { now: 9850, time: 1800, playing: true, duration: 3600 }).state;
    const away = run(run(watched, { now: 10_000, videoId: null }).state, { now: 10_600, videoId: null }).state;
    expect(away).toEqual(freshState(null));
    const r = ad(away, 130_000, { time: 7 });
    expect(types(r)).toEqual(['mute', 'announce', 'refresh']);
    expect(r.state.kind).toBe('pre');
    // null = the address decides: a t= of the viewer's own is kept, otherwise the video starts over
    expect(refreshOf(r.effects)).toEqual({ type: 'refresh', resumeSeconds: null, reloads: 1 });
  });

  it('with no ad on the way back, the page itself says where the video is', () => {
    const watched = run(freshState(ID), { now: 9850, time: 1800, playing: true, duration: 3600 }).state;
    const away = run(run(watched, { now: 10_000, videoId: null }).state, { now: 10_600, videoId: null }).state;
    const back = run(away, { now: 130_000, time: 1915, playing: true, duration: 3600 }).state;
    expect(refreshOf(ad(back, 130_150).effects)?.resumeSeconds).toBe(1915);
  });

  it('an episode in flight when the page was left is over: the sound comes back and nothing is counted', () => {
    const slow = { ...cfg, waitChoicesMs: [900] };
    const watched = run(freshState(ID), { now: 9850, time: 1800, playing: true, duration: 3600 }, slow);
    const spotted = ad(watched.state, 9900, {}, slow);
    expect(spotted.state.phase).toBe('dodging');
    const away = run(run(spotted.state, { now: 10_000, videoId: null }).state, { now: 10_600, videoId: null });
    expect(types(away)).toEqual(['restore-audio']);
    expect(away.state).toEqual(freshState(null));
  });

  it('first sample of a freshly loaded page with an ad showing is a pre-roll, reloaded as it is', () => {
    const r = ad(freshState(null), 1000);
    expect(r.state.kind).toBe('pre');
    expect(refreshOf(r.effects)).toEqual({ type: 'refresh', resumeSeconds: null, reloads: 1 });
  });
});

describe('P1-06: the position estimate follows the playback speed', () => {
  const playingAt = (rate?: number): EpisodeState =>
    run(freshState(ID), { now: 1000, time: 100, playing: true, ...(rate === undefined ? {} : { rate }) }).state;
  const estimate = (rate?: number, gapMs = 30_000): number => ad(playingAt(rate), 1000 + gapMs).state.lastGoodTime;

  it('quarter speed: 30 unseen seconds are 7.5 s of video, so nothing is skipped', () => {
    expect(estimate(0.25)).toBeCloseTo(107.5, 5);
  });

  it('double speed: 30 unseen seconds are 60 s of video', () => {
    expect(estimate(2)).toBeCloseTo(160, 5);
  });

  it('no speed given is normal speed', () => {
    expect(estimate()).toBeCloseTo(130, 5);
    expect(estimate(1)).toBeCloseTo(130, 5);
  });

  it('a speed that is not a sane number is taken as normal speed', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 0.2, 4.01, 16]) expect(estimate(bad)).toBeCloseTo(130, 5);
    expect(estimate(0.25)).not.toBeCloseTo(130, 5);
    expect(estimate(4)).toBeCloseTo(220, 5);
  });

  it('a gap of more than two minutes is a computer asleep, not playback; and the end of the video is still the end', () => {
    expect(estimate(0.5, 119_000)).toBeCloseTo(159.5, 5);
    expect(estimate(0.5, 600_000)).toBe(100);
    const nearEnd = run(freshState(ID), { now: 1000, time: 100, playing: true, duration: 150, rate: 2 }).state;
    expect(ad(nearEnd, 61_000, {}, { ...cfg, cover: true }).state.lastGoodTime).toBe(150);
  });

  it('never more than two minutes of video are assumed, whatever the speed', () => {
    // at double speed a pause that was not seen could otherwise overshoot by four minutes
    expect(estimate(2, 600_000)).toBe(100);
    expect(estimate(4, 60_000)).toBeCloseTo(220, 5);
    expect(estimate(2, 60_000)).toBeCloseTo(220, 5);
    expect(estimate(2, 59_000)).toBeCloseTo(218, 5);
  });

  it('the speed is the one at the last good sample', () => {
    let s = playingAt(2);
    s = run(s, { now: 1150, time: 100.3, playing: true, rate: 0.5 }).state;
    expect(ad(s, 31_150).state.lastGoodTime).toBeCloseTo(115.3, 5);
  });
});
