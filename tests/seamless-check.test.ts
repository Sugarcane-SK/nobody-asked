// The check that an ad is gone follows the "checking" roast (the page script lowers clearAfterMs while that box is
// up), a "dodged" does not wipe the refresh count, and a buffering video does not count as playing.

import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, freshState, letItPlay, step, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';

const ID = 'dQw4w9WgXcQ';
const rand0 = (): number => 0;
const sample = (over: Partial<Sample>): Sample => ({
  now: 0, videoId: ID, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ...over,
});
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);

/** What the page script sets while the "checking" box is up: the default line reads in under 3 s, so the floor. */
const cfg3 = { ...DEFAULT_CONFIG, clearAfterMs: 3000 };

const watched = step(freshState(ID), sample({ now: 1000, time: 120, playing: true }), cfg3, rand0).state;
/** An ad spotted at 2 s, refreshed in the same step (no wait): the page is now reloading. */
const refreshed = (cfg = cfg3): EpisodeState => step(watched, sample({ now: 2000, adShowing: true, time: 0.1 }), cfg, rand0).state;
const playing = (s: EpisodeState, now: number, time: number, cfg = cfg3) => step(s, sample({ now, time, playing: true }), cfg, rand0);

describe('the check lasts as long as it was set to', () => {
  it('clears after 3 s of ad-free playing, not before', () => {
    let r = playing(refreshed(), 5000, 121);
    expect(r.state.calmSince).toBe(5000);
    r = playing(r.state, 7999, 123.9);
    expect(types(r)).toEqual([]);
    r = playing(r.state, 8000, 124);
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
  });

  it('is still 8 s where nothing lowered it', () => {
    let r = playing(refreshed(DEFAULT_CONFIG), 5000, 121, DEFAULT_CONFIG);
    r = playing(r.state, 12999, 128.9, DEFAULT_CONFIG);
    expect(types(r)).toEqual([]);
    r = playing(r.state, 13000, 129, DEFAULT_CONFIG);
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
  });
});

describe('the count remembered after a timeout is not shortened with the check', () => {
  it('is dropped after 8 s of ad-free playback, even when the check is 3 s', () => {
    const remembering: EpisodeState = { ...freshState(ID), streak: { reloads: 5, at: 1000 } };
    let r = playing(remembering, 2000, 10);
    r = playing(r.state, 5000, 13); // 3 s: the check would be over
    expect(r.state.streak).not.toBeNull();
    r = playing(r.state, 9999, 18);
    expect(r.state.streak).not.toBeNull();
    r = playing(r.state, 10000, 18.1);
    expect(r.state.streak).toBeNull();
  });
});

describe('a "dodged" does not wipe the refresh count', () => {
  const limited = { ...cfg3, maxReloads: 3 };

  it('so an ad that keeps coming back after the check still reaches the refresh limit', () => {
    let state = step(freshState(ID), sample({ now: 1000, time: 120, playing: true }), limited, rand0).state;
    let now = 2000;
    let gaveUp = false;
    let dodged = 0;
    for (let cycle = 0; cycle < 10 && !gaveUp; cycle++) {
      let r = step(state, sample({ now, adShowing: true, time: 0.1 }), limited, rand0);
      if (types(r).includes('gave-up')) {
        gaveUp = true;
        break;
      }
      expect(types(r)).toContain('refresh');
      const target = r.state.resumeTarget ?? 120; // the video comes back where the ad interrupted it
      r = playing(r.state, now + 1000, target, limited);
      r = playing(r.state, now + 4000, target + 3, limited);
      expect(types(r)).toContain('cleared');
      dodged += 1;
      state = r.state;
      now += 5000; // the ad is back a second after "dodged"
    }
    expect(gaveUp).toBe(true);
    expect(dodged).toBeLessThanOrEqual(limited.maxReloads);
  });

  it('but a different ad, later, starts from nothing', () => {
    let r = playing(refreshed(), 5000, 121);
    r = playing(r.state, 8000, 124); // "dodged"
    expect(r.state.streak).not.toBeNull();
    let s = r.state;
    for (let now = 9000; now <= 17000; now += 1000) s = playing(s, now, 125 + (now - 9000) / 1000).state; // 8 s on
    expect(s.streak).toBeNull();
  });
});

describe('"playing" has to be real', () => {
  it('a video that is not moving does not clear the check', () => {
    let r = playing(refreshed(), 5000, 121);
    r = playing(r.state, 8000, 121); // 3 s later, the position has not moved: buffering
    expect(types(r)).toEqual([]);
    r = playing(r.state, 9000, 121.5);
    expect(types(r)).toEqual([]);
    r = playing(r.state, 9100, 122);
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
  });
});

describe('a seek during the check', () => {
  it('starts the check over, so "dodged" is not held back by the size of the jump', () => {
    let r = playing(refreshed(), 5000, 300);
    r = playing(r.state, 6000, 290); // the viewer jumps back 10 s
    expect(r.state.calmSince).toBe(6000);
    r = playing(r.state, 8999, 292.9);
    expect(types(r)).toEqual([]);
    r = playing(r.state, 9000, 293);
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
  });

  it('is not logged as a resume error: the resume was fine, the viewer moved', () => {
    let r = playing(refreshed(), 5000, 300);
    r = playing(r.state, 6000, 290);
    r = playing(r.state, 9000, 293);
    expect(r.effects[0]).toMatchObject({ type: 'cleared', resumeDeltaSec: null });
  });

  it('but a little rounding of the position does not', () => {
    let r = playing(refreshed(), 5000, 300);
    r = playing(r.state, 6000, 299.5);
    expect(r.state.calmSince).toBe(5000);
  });
});

describe('the count remembered after a "dodged"', () => {
  const one = { ...cfg3, maxReloads: 1 };
  /** One refresh, then ad-free playback until "dodged" at 8 s. */
  const dodged = (): EpisodeState => {
    const aw = step(watched, sample({ now: 2000, adShowing: true, time: 0.1 }), one, rand0).state;
    const target = aw.resumeTarget ?? 120;
    let r = playing(aw, 5000, target, one);
    r = playing(r.state, 8000, target + 3, one);
    expect(types(r)).toContain('cleared');
    return r.state;
  };

  it('lasts 60 s, even if the video is paused all that time, so an unrelated ad later does not inherit it', () => {
    const s = step(dodged(), sample({ now: 8100, time: 123 }), one, rand0).state; // paused
    // the count is the one refresh: the limit is 1, so inheriting it would give up at once
    expect(types(step(s, sample({ now: 8000 + 59_000, adShowing: true, time: 0.1 }), one, rand0))).toContain('gave-up');
    expect(types(step(s, sample({ now: 8000 + 61_000, adShowing: true, time: 0.1 }), one, rand0))).toEqual(['mute', 'announce', 'refresh']);
  });
});

describe('a video that is not playing at normal speed', () => {
  it('at quarter speed the check needs a quarter of a second of movement, not a whole one', () => {
    let r = step(refreshed(), sample({ now: 5000, time: 121, playing: true, rate: 0.25 }), cfg3, rand0);
    r = step(r.state, sample({ now: 8000, time: 121.75, playing: true, rate: 0.25 }), cfg3, rand0);
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
  });
});

describe('an ad that comes back after a "dodged"', () => {
  /** One refresh, then "dodged" at 8 s. */
  const dodgedOnce = (): EpisodeState => {
    const aw = refreshed();
    const target = aw.resumeTarget ?? 121;
    let r = playing(aw, 5000, target);
    r = playing(r.state, 8000, target + 3);
    expect(r.effects[0]).toMatchObject({ type: 'cleared' });
    expect(r.effects[0]).not.toMatchObject({ again: true });
    return r.state;
  };

  it('is the same ad, so its "dodged" is marked and not counted as a second ad', () => {
    const aw = step(dodgedOnce(), sample({ now: 10_000, adShowing: true, time: 0.1 }), cfg3, rand0).state;
    const target = aw.resumeTarget ?? 120;
    let r = playing(aw, 12_000, target);
    r = playing(r.state, 15_000, target + 3);
    expect(r.effects[0]).toMatchObject({ type: 'cleared', again: true });
  });

  it('but an ad after 8 s of playback is a new ad', () => {
    let s = dodgedOnce();
    for (let now = 9000; now <= 17_000; now += 1000) s = playing(s, now, 130 + (now - 9000) / 1000).state;
    const aw = step(s, sample({ now: 18_000, adShowing: true, time: 140 }), cfg3, rand0).state;
    const target = aw.resumeTarget ?? 140;
    let r = playing(aw, 20_000, target);
    r = playing(r.state, 23_000, target + 3);
    expect(r.effects[0]).toMatchObject({ type: 'cleared' });
    expect(r.effects[0]).not.toMatchObject({ again: true });
  });

  it('and an ad that timed out before is counted when it is finally dodged', () => {
    const remembering: EpisodeState = { ...watched, streak: { reloads: 2, at: 1500 } };
    const aw = step(remembering, sample({ now: 2000, adShowing: true, time: 0.1 }), cfg3, rand0).state;
    const target = aw.resumeTarget ?? 120;
    let r = playing(aw, 5000, target);
    r = playing(r.state, 8000, target + 3);
    expect(r.effects[0]).toMatchObject({ type: 'cleared' });
    expect(r.effects[0]).not.toMatchObject({ again: true });
  });
});

describe('the "same ad" mark holds through everything that can happen to that ad', () => {
  const dodged = (cfg = cfg3): EpisodeState => {
    let aw = step(watched, sample({ now: 2000, adShowing: true, time: 0.1 }), cfg, rand0).state;
    // with a wait, the refresh goes out once it has passed
    if (aw.phase === 'dodging') aw = step(aw, sample({ now: aw.refreshAt, adShowing: true, time: 0.1 }), cfg, rand0).state;
    const target = aw.resumeTarget ?? 121;
    let r = playing(aw, 5000, target, cfg);
    r = playing(r.state, 8000, target + 3, cfg);
    expect(r.effects[0]).toMatchObject({ type: 'cleared' });
    return r.state;
  };

  it('through a slow reload that timed out', () => {
    let s = step(dodged(), sample({ now: 10_000, adShowing: true, time: 0.1 }), cfg3, rand0).state; // back, refreshed
    const timedOut = step(s, sample({ now: 10_000 + 31_000, playing: false, time: 0 }), cfg3, rand0);
    expect(timedOut.effects.map((e) => e.type)).toContain('timed-out');
    s = step(timedOut.state, sample({ now: 42_000, adShowing: true, time: 0.1 }), cfg3, rand0).state; // back again
    const target = s.resumeTarget ?? 120;
    let r = playing(s, 44_000, target);
    r = playing(r.state, 47_000, target + 3);
    expect(r.effects[0]).toMatchObject({ type: 'cleared', again: true });
  });

  it('when it gives up, ends by itself, or is let play', () => {
    const one = { ...cfg3, maxReloads: 1 };
    expect(step(dodged(one), sample({ now: 10_000, adShowing: true, time: 0.1 }), one, rand0).effects).toContainEqual(expect.objectContaining({ type: 'gave-up', again: true }));
    const waiting = { ...cfg3, waitChoicesMs: [2000] };
    const back = step(dodged(waiting), sample({ now: 10_000, adShowing: true, time: 0.1 }), waiting, rand0).state; // covered, waiting
    const gap = step(back, sample({ now: 11_000, time: 0.1 }), waiting, rand0).state; // over once the marker has stayed away
    expect(step(gap, sample({ now: 11_500, time: 0.1 }), waiting, rand0).effects).toContainEqual(expect.objectContaining({ type: 'ad-ended', again: true }));
    expect(letItPlay(back).effects).toContainEqual(expect.objectContaining({ type: 'let-it-play', again: true }));
  });
});

describe('the mark on the other endings of a returning ad', () => {
  const once = (cfg = cfg3): EpisodeState => {
    let aw = step(watched, sample({ now: 2000, adShowing: true, time: 0.1 }), cfg, rand0).state;
    if (aw.phase === 'dodging') aw = step(aw, sample({ now: aw.refreshAt, adShowing: true, time: 0.1 }), cfg, rand0).state;
    const target = aw.resumeTarget ?? 121;
    let r = playing(aw, 5000, target, cfg);
    r = playing(r.state, 8000, target + 3, cfg);
    return r.state;
  };

  it('a timeout of its refresh', () => {
    const back = step(once(), sample({ now: 10_000, adShowing: true, time: 0.1 }), cfg3, rand0).state;
    expect(step(back, sample({ now: 41_000, playing: false, time: 0 }), cfg3, rand0).effects).toContainEqual(expect.objectContaining({ type: 'timed-out', again: true }));
  });

  it('being covered to the end (full screen or "Mute and cover")', () => {
    const cover = { ...cfg3, cover: true };
    const back = step(once(), sample({ now: 10_000, adShowing: true, time: 0.1 }), cover, rand0).state;
    expect(back.phase).toBe('covering');
    expect(step(back, sample({ now: 25_000, playing: true, time: 125 }), cover, rand0).effects).toContainEqual(expect.objectContaining({ type: 'covered', again: true }));
  });

  it("the popup's one-shot", () => {
    const r = step(once(), sample({ now: 10_000, adShowing: true, time: 0.1, skip: true }), cfg3, rand0);
    expect(r.effects).toContainEqual(expect.objectContaining({ type: 'let-it-play', skipped: true, again: true }));
  });
});
