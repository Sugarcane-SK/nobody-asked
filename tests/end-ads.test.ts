// Ads that play after the video has ended (owner, 2026-12-19). Until 0.14.0 they were let through on purpose; now they
// are muted, covered and refreshed away like any other, landing on the last few seconds of the video.

import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, freshState, parseState, serializeState, step, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';

const ID = 'dQw4w9WgXcQ';
const NEXT = 'aqz-KE-bpKQ';
const rand0 = (): number => 0;
const cfg = { ...DEFAULT_CONFIG, clearAfterMs: 3000 };
const sample = (over: Partial<Sample>): Sample => ({
  now: 0, videoId: ID, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ...over,
});
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);
const go = (s: EpisodeState, over: Partial<Sample>, c = cfg) => step(s, sample(over), c, rand0);

/** A 213 s video that has just played to its end. */
const ended = (): EpisodeState => {
  const s = go(freshState(ID), { now: 1000, time: 212.6, playing: true, duration: 213 }).state;
  return go(s, { now: 1400, time: 213, duration: 213 }).state;
};
const endAd = (c = cfg) => go(ended(), { now: 2000, adShowing: true, time: 0.2 }, c);

describe('an ad after the video has ended', () => {
  it('is muted, covered and refreshed, landing on the last few seconds', () => {
    const r = endAd();
    expect(types(r)).toEqual(['mute', 'announce', 'refresh']);
    expect(r.state).toMatchObject({ kind: 'post', phase: 'awaiting' });
    expect(r.effects[2]).toMatchObject({ type: 'refresh', resumeSeconds: 210 });
  });

  it('is covered to its end in "Mute and cover" and full screen', () => {
    const r = endAd({ ...cfg, cover: true });
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state).toMatchObject({ kind: 'post', phase: 'covering' });
  });

  it('is not called dodged while the last seconds replay: the ad would come right after them', () => {
    let r = go(endAd().state, { now: 4000, time: 210.1, playing: true, duration: 213 });
    for (let t = 210.2, now = 4100; t < 213; t += 0.1, now += 100) {
      r = go(r.state, { now, time: t, playing: true, duration: 213 });
      expect(types(r)).toEqual([]);
    }
  });

  it('is dodged once the video has ended again and no ad has come', () => {
    let r = go(endAd().state, { now: 4000, time: 210.1, playing: true, duration: 213 });
    r = go(r.state, { now: 6900, time: 213, duration: 213 });
    expect(types(r)).toEqual([]);
    expect(r.state.calmSince).toBe(6900); // the "checking" box goes up here
    r = go(r.state, { now: 9800, time: 213, duration: 213 });
    expect(types(r)).toEqual([]);
    r = go(r.state, { now: 9900, time: 213, duration: 213 });
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
    expect(r.effects[0]).toMatchObject({ kind: 'post', reloads: 1 });
  });

  it('goes round again, to the same place, if the ad is back', () => {
    let r = go(endAd().state, { now: 4000, time: 210.1, playing: true, duration: 213 });
    r = go(r.state, { now: 6900, time: 213, duration: 213 });
    r = go(r.state, { now: 7300, adShowing: true, time: 0.1 });
    expect(types(r)).toEqual(['mute', 'announce', 'refresh']);
    expect(r.effects[2]).toMatchObject({ resumeSeconds: 210, reloads: 2 });
    // and the same when the refreshed page opens with an ad of its own
    const opened = go(r.state, { now: 9000, adShowing: true, time: 0.1 });
    expect(opened.effects[2]).toMatchObject({ resumeSeconds: 210, reloads: 3 });
  });

  it('counts as dodged when the next video starts by itself', () => {
    const tail = go(endAd().state, { now: 4000, time: 210.1, playing: true, duration: 213 }).state;
    const r = go(go(tail, { now: 6900, time: 213, duration: 213 }).state, { now: 7000, videoId: NEXT, time: 0, duration: 100 });
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
    // but not when the viewer left before the end was reached again: nothing was shown to be gone
    expect(types(go(tail, { now: 4500, videoId: NEXT, time: 0, duration: 100 }))).toEqual(['left', 'restore-audio']);
    expect(r.state).toMatchObject({ videoId: NEXT, phase: 'idle' });
  });

  it('is an ordinary check again if the viewer goes back into the video', () => {
    let r = go(endAd().state, { now: 4000, time: 210.1, playing: true, duration: 213 });
    r = go(r.state, { now: 5000, time: 50, playing: true, duration: 213 });
    r = go(r.state, { now: 8100, time: 53.1, playing: true, duration: 213 });
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
  });

  it('survives the reload', () => {
    expect(parseState(serializeState(endAd().state))).toMatchObject({ kind: 'post', phase: 'awaiting', resumeTarget: 210 });
  });

  it('still lets one play when the popup was told to', () => {
    expect(types(go(ended(), { now: 2000, adShowing: true, time: 0.2, skip: true }))).toEqual(['let-it-play']);
  });

  it('never lands before the start of a very short video', () => {
    const s = go(freshState(ID), { now: 1000, time: 2.5, playing: true, duration: 2.6 }).state;
    expect(go(s, { now: 2000, adShowing: true, time: 0.1 }).effects[2]).toMatchObject({ resumeSeconds: 0 });
  });
});

// Holes found by the review of 0.14.1, each one a way for an ad to get through or the place in the video to be lost.
describe('loopholes closed in 0.14.1', () => {
  const playing = (at: number, duration = 600): EpisodeState => go(freshState(ID), { now: 1000, time: at, playing: true, duration }).state;
  const let1 = (): EpisodeState => go(playing(100), { now: 2000, adShowing: true, time: 0.2, adDuration: 15, skip: true }).state;

  it('"let this one play" lets one ad of a break play, not the next one behind it', () => {
    const on = go(let1(), { now: 16_000, adShowing: true, time: 14.5, adDuration: 15 });
    expect(types(on)).toEqual([]);
    // (with no length yet it could still be the video itself, a moment before the marker goes)
    const soon = go(on.state, { now: 16_800, adShowing: true, time: 0 });
    expect(types(soon)).toEqual([]);
    expect(types(go(soon.state, { now: 17_100, adShowing: true, time: 0.3 }))).toEqual(['mute', 'announce', 'refresh']);
    const second = go(on.state, { now: 17_000, adShowing: true, time: 0, adDuration: 20 }); // the marker never went off
    expect(types(second)).toEqual(['mute', 'announce', 'refresh']);
    expect(second.effects[2]).toMatchObject({ resumeSeconds: 100 });
  });

  it('after giving up the rest of the break is left alone: no new fight with the same break', () => {
    const none = { ...cfg, maxReloads: 0 };
    let r = go(playing(100), { now: 2000, adShowing: true, time: 0.2 }, none);
    expect(types(r)).toContain('gave-up');
    r = go(r.state, { now: 16_000, adShowing: true, time: 14 }, none);
    r = go(r.state, { now: 17_000, adShowing: true, time: 0 }, none);
    expect(types(r)).toEqual([]);
  });

  it('a marker that drops out for a moment during the ad does not move the place in the video', () => {
    const c = { ...cfg, waitChoicesMs: [3000] };
    let r = go(playing(100), { now: 2000, adShowing: true, time: 0.2, adDuration: 15 }, c);
    r = go(r.state, { now: 4000, time: 2.1, playing: true, duration: 15 }, c); // no marker, but it is still the ad
    expect(types(r)).toEqual([]);
    r = go(r.state, { now: 5100, adShowing: true, time: 3.2, adDuration: 15 }, c);
    expect(r.effects).toEqual([{ type: 'refresh', resumeSeconds: 100, reloads: 1 }]);
  });

  it('jumping ahead during the check, then meeting an ad there: the new place is kept', () => {
    let r = go(freshState(ID), { now: 1000, adShowing: true, time: 0.1 }); // a pre-roll
    r = go(r.state, { now: 3000, time: 0.5, playing: true, duration: 600 });
    r = go(r.state, { now: 3500, time: 300, playing: true, duration: 600 }); // skipped the intro
    r = go(r.state, { now: 4000, adShowing: true, time: 0.1 });
    expect(r.state.kind).toBe('mid');
    expect(r.effects[2]).toMatchObject({ resumeSeconds: 300, reloads: 2 });
  });

  it('playing the video again after an ad at the end: an ad there goes back to the start, not to the end', () => {
    const s = go(ended(), { now: 3000, time: 0, seeking: true, duration: 213 }).state; // Replay
    expect(go(s, { now: 3200, adShowing: true, time: 0.1 }).effects[2]).toMatchObject({ resumeSeconds: 0 });
  });

  it('never skips ahead: an ad a little before the end resumes where it came', () => {
    const s = go(freshState(ID), { now: 1000, time: 208.4, playing: true, duration: 213 }).state;
    expect(go(s, { now: 2000, adShowing: true, time: 0.1 }).effects[2]).toMatchObject({ resumeSeconds: 208 });
  });

  it('pausing in the last seconds is not a dodge at once: the ad could still come. After half a minute it is closed, not left open for ever', () => {
    let r = go(endAd().state, { now: 4000, time: 210.1, playing: true, duration: 213, ready: false });
    const seen: string[] = [];
    for (let now = 5000; now < 120_000; now += 1000) {
      r = go(r.state, { now, time: 211, duration: 213 });
      seen.push(...types(r));
      if (now < 32_000) expect(seen).not.toContain('cleared');
    }
    expect(seen.filter((t) => t === 'cleared' || t === 'timed-out')).toEqual(['cleared']);
  });

  it('going back into the video and then to another one is not a dodge', () => {
    let r = go(endAd().state, { now: 4000, time: 210.1, playing: true, duration: 213 });
    r = go(r.state, { now: 5000, time: 50, playing: true, duration: 213 });
    expect(types(go(r.state, { now: 5500, videoId: NEXT, time: 0, duration: 100 }))).toEqual(['left', 'restore-audio']);
  });

  it('a live stream taken for an ended video still gets its result once its length is seen to grow', () => {
    let s = go(freshState(ID), { now: 1000, time: 998, playing: true, duration: 1000 }).state;
    s = go(s, { now: 2000, adShowing: true, time: 0.1 }).state;
    const seen: string[] = [];
    for (let i = 0; i < 200; i++) {
      const r = go(s, { now: 4000 + i * 150, time: 998 + i * 0.15, playing: true, duration: 1002 + i * 0.15 });
      seen.push(...types(r));
      s = r.state;
    }
    expect(seen).toContain('cleared');
  });

  // found by the second review round, in the fixes above
  it('an ad after the end that has finished but is still in the player does not keep the cover up', () => {
    const cover = { ...cfg, cover: true };
    const s = go(ended(), { now: 2000, adShowing: true, time: 0.2, adDuration: 15 }, cover).state;
    const over = go(s, { now: 17_000, time: 15, duration: 15 }, cover); // (half a second longer since 0.15.1: a next ad may follow)
    expect(types(over)).toEqual([]);
    expect(types(go(over.state, { now: 17_500, time: 15, duration: 15 }, cover))).toEqual(['covered', 'restore-audio']);
  });

  it('the ad let play is not attacked when its marker comes a moment before the ad itself', () => {
    let r = go(playing(300), { now: 2000, adShowing: true, time: 300.1, adDuration: 600, skip: true });
    expect(types(r)).toEqual(['let-it-play']);
    r = go(r.state, { now: 2150, adShowing: true, time: 300.2, adDuration: 600 });
    r = go(r.state, { now: 2300, adShowing: true, time: 0.1, adDuration: 15 });
    expect(types(r)).toEqual([]);
  });

  it('the length of an ad let play is not counted as video when the next one is dodged', () => {
    let s = go(playing(300), { now: 2000, adShowing: true, time: 0.2, adDuration: 30 }).state; // refreshed
    s = go(s, { now: 4000, time: 300, playing: true, duration: 600 }).state;
    s = { ...go(s, { now: 4100, adShowing: true, time: 0.1, adDuration: 30 }).state, phase: 'letting-play', calmStartTime: null, lastGoodPlaying: true };
    s = go(s, { now: 33_000, adShowing: true, time: 29, adDuration: 30 }).state;
    expect(go(s, { now: 34_000, adShowing: true, time: 0.1, adDuration: 20 }).effects.at(-1)).toMatchObject({ type: 'refresh', resumeSeconds: 300 });
  });

  it("a returning pre-roll keeps a link's own start time, even after a sample near 0", () => {
    let r = go(freshState(ID), { now: 1000, adShowing: true, time: 0.1 });
    r = go(r.state, { now: 3000, time: 0.2, playing: true, duration: 600 });
    r = go(r.state, { now: 3200, adShowing: true, time: 0.1 });
    expect(r.effects[2]).toMatchObject({ resumeSeconds: null });
  });

  it('Replay goes back to the start also when the video is seen playing there before the ad', () => {
    const s = go(ended(), { now: 3000, time: 0.3, playing: true, duration: 213 }).state;
    const saved = parseState(serializeState(go(s, { now: 3200, adShowing: true, time: 0.1 }).state));
    expect(saved).toMatchObject({ resumeTarget: 0 });
    expect(go(saved as EpisodeState, { now: 5000, adShowing: true, time: 0.1 }).effects[2]).toMatchObject({ resumeSeconds: 0 });
  });

  it('opening the miniplayer up again learns the position within a few seconds', () => {
    let s = go(playing(300), { now: 1000, videoId: 'miniplayer', time: 300, playing: true, duration: 600 }).state;
    for (let i = 1; i <= 6; i++) s = go(s, { now: 1000 + i * 1000, time: 300 + i, playing: true, duration: 600 }).state;
    expect(go(s, { now: 7500, adShowing: true, time: 0.1 }).effects[2]).toMatchObject({ resumeSeconds: 306 });
  });

  it('pausing at the end for long and then going back is not a dodge either', () => {
    let r = go(endAd().state, { now: 4000, time: 210.1, playing: true, duration: 213 });
    r = go(r.state, { now: 40_000, time: 211, duration: 213 });
    r = go(r.state, { now: 40_150, time: 50, seeking: true, duration: 213 });
    expect(types(r)).not.toContain('cleared');
  });
});

// Owner, 2026-12-19: covered, not refreshed. A refresh sends a scrolled page back to the top, and the end of a video is
// when people scroll for the next one.
describe('an ad after the end, with the page scrolled down', () => {
  const wait = { ...cfg, waitChoicesMs: [3000] };

  it('is muted and covered to its end, not refreshed', () => {
    const r = go(ended(), { now: 2000, adShowing: true, time: 0.2, scrolled: true });
    expect(r.effects).toEqual([{ type: 'mute' }, { type: 'announce', reloads: 0, kind: 'post', cover: true }]);
    const later = go(r.state, { now: 17_000, adShowing: true, time: 15, scrolled: true });
    expect(types(later)).toEqual([]);
    expect(types(go(later.state, { now: 17_200, time: 213, duration: 213, scrolled: true }))).toEqual(['covered', 'restore-audio']);
  });

  it('scrolling down during the wait drops the refresh that was coming', () => {
    const s = go(ended(), { now: 2000, adShowing: true, time: 0.2 }, wait);
    expect(s.state.phase).toBe('dodging');
    const r = go(s.state, { now: 3000, adShowing: true, time: 1.2, scrolled: true }, wait);
    expect(r.state.phase).toBe('covering');
    expect(types(go(r.state, { now: 9000, adShowing: true, time: 7, scrolled: true }, wait))).toEqual([]);
  });

  // (Until 0.15.0 it did not. Owner, 2026-12-24: back at the video, the refresh goes ahead.)
  it('scrolling back up while it is covered lets the refresh go ahead, landing at the end', () => {
    const r = go(ended(), { now: 2000, adShowing: true, time: 0.2, scrolled: true });
    const back = go(r.state, { now: 5000, adShowing: true, time: 3 });
    expect(types(back)).toEqual(['mute', 'announce', 'refresh']);
    expect(back.effects[2]).toMatchObject({ resumeSeconds: 210 });
  });

  it('holds after a refresh too, when the viewer scrolls and the ad is back', () => {
    const r = go(endAd().state, { now: 5000, adShowing: true, time: 0.2, scrolled: true });
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state).toMatchObject({ phase: 'covering', reloads: 1 });
  });

  // Owner, 2026-12-22: covered while the page is scrolled down. Someone reading the comments would lose their place in them, at every try.
  it('before and during the video too: a scrolled page is covered, not refreshed', () => {
    const mid = go(freshState(ID), { now: 1000, time: 100, playing: true, duration: 213 }).state;
    const during = go(mid, { now: 2000, adShowing: true, time: 0.2, scrolled: true });
    expect(types(during)).toEqual(['mute', 'announce']);
    expect(during.state).toMatchObject({ phase: 'covering', kind: 'mid' });
    expect(types(go(during.state, { now: 17_000, time: 100.1, playing: true, duration: 213, scrolled: false }))).toEqual(['covered', 'restore-audio']);
    expect(go(freshState(ID), { now: 2000, adShowing: true, time: 0.2, scrolled: true }).state.phase).toBe('covering');
  });
  it('also when the viewer scrolls down during the wait, or before a later try', () => {
    const wait = { ...cfg, waitChoicesMs: [4000] };
    const mid = go(freshState(ID), { now: 1000, time: 100, playing: true, duration: 213 }).state;
    const waiting = go(mid, { now: 2000, adShowing: true, time: 0.2 }, wait).state;
    expect(types(go(waiting, { now: 3000, adShowing: true, time: 1.2, scrolled: true }, wait))).toEqual(['announce']);
    const back = go(go(waiting, { now: 6100, adShowing: true, time: 4.3 }, wait).state, { now: 9000, adShowing: true, time: 0.1, scrolled: true }, wait);
    expect(back.state.phase).toBe('covering');
  });
  it('and not when it is not scrolled down: refreshed as ever', () => {
    const mid = go(freshState(ID), { now: 1000, time: 100, playing: true, duration: 213 }).state;
    expect(types(go(mid, { now: 2000, adShowing: true, time: 0.2, scrolled: false }))).toContain('refresh');
  });

  // found by the review of this change
  it('a second ad after a skipped one is covered too: the stopped ad is not taken for the video', () => {
    let r = go(ended(), { now: 2000, adShowing: true, time: 0.2, adDuration: 30, scrolled: true });
    r = go(r.state, { now: 12_000, time: 10, duration: 30, scrolled: true }); // skipped: marker off, the ad still in the player
    // since 0.15.1 the cover stays on through such a gap, up to half a second
    expect(types(r)).toEqual([]);
    expect(types(go(r.state, { now: 12_150, adShowing: true, time: 0.1, scrolled: true }))).toEqual([]);
    r = go(r.state, { now: 12_500, time: 10, duration: 30, scrolled: true });
    expect(types(r)).toEqual(['covered', 'restore-audio']);
    expect(r.state).toMatchObject({ mainDuration: 213, lastGoodTime: 213 });
    r = go(r.state, { now: 12_650, adShowing: true, time: 0.1, scrolled: true });
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state).toMatchObject({ kind: 'post', phase: 'covering' });
  });

  it('...and if the viewer has scrolled back up by then, the refresh lands at the end of the video', () => {
    let r = go(ended(), { now: 2000, adShowing: true, time: 0.2, adDuration: 30, scrolled: true });
    r = go(go(r.state, { now: 31_400, time: 30, duration: 30 }).state, { now: 32_000, time: 30, duration: 30 });
    expect(types(r)).toEqual(['covered', 'restore-audio']);
    expect(go(r.state, { now: 32_150, adShowing: true, time: 0.1 }).effects[2]).toMatchObject({ resumeSeconds: 210 });
  });
});
