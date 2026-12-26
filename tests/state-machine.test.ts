import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  freshState,
  letItPlay,
  parseState,
  resetEpisode,
  serializeState,
  step,
  wakeState,
  type EpisodeState,
  type Sample,
  type StepResult,
} from '../src/core/state-machine';

// These tests are about the engine's rules, so they use a spread-out timeline that is easy to step
// through. The delays the extension really ships with are checked in "the dodge is immediate".
// the tests act inside a pause before a refresh, which is the chosen wait
const cfg = { ...DEFAULT_CONFIG, waitChoicesMs: [900] };
const ID = 'dQw4w9WgXcQ';
const rand0 = (): number => 0; // always the first of the random choices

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
const play = (s: EpisodeState, now: number, time: number): StepResult =>
  step(s, sample({ now, time, playing: true }), cfg, rand0);
const adAt = (s: EpisodeState, now: number): StepResult =>
  step(s, sample({ now, adShowing: true, time: 2 }), cfg, rand0);
const idle = (s: EpisodeState, now: number): StepResult => step(s, sample({ now }), cfg, rand0);
const types = (r: StepResult): string[] => r.effects.map((e) => e.type);

/** Main video watched up to 120.7s, then an ad interrupts at t=2000; refresh scheduled for t=2900. */
function dodgingMid(): StepResult {
  const watched = play(freshState(ID), 1000, 120.7);
  return adAt(watched.state, 2000);
}
/** ...and the refresh has fired: awaiting, resumeTarget 120, awaitingSince 2900. */
function awaitingMid(): EpisodeState {
  return adAt(dodgingMid().state, 2900).state;
}

describe('leaving or changing video', () => {
  it('does nothing off the watch page', () => {
    const r = step(freshState(null), sample({ videoId: null }), cfg, rand0);
    expect(r.state.phase).toBe('idle');
    expect(r.effects).toEqual([]);
  });

  it('resets and restores audio if the video changes mid-episode', () => {
    const r = step(dodgingMid().state, sample({ now: 3000, videoId: 'aaaaaaaaaaa' }), cfg, rand0);
    expect(r.state.videoId).toBe('aaaaaaaaaaa');
    expect(r.state.phase).toBe('idle');
    expect(types(r)).toEqual(['restore-audio']);
  });
});

describe('remembering the main video position', () => {
  it('tracks time while no ad shows', () => {
    expect(play(freshState(ID), 100, 12.5).state.lastGoodTime).toBe(12.5);
  });

  it('freezes at the last good time once an ad starts (ad time is not content time)', () => {
    const r = adAt(play(freshState(ID), 100, 120.7).state, 200);
    expect(r.state.lastGoodTime).toBe(120.7);
  });

  it('ignores a near-zero blip while awaiting a resume', () => {
    const r = play(awaitingMid(), 3500, 0.5);
    expect(r.state.lastGoodTime).toBe(120.7);
  });
});

describe('spotting an ad', () => {
  it('classifies a mid-roll, mutes, announces, and schedules a refresh', () => {
    const r = dodgingMid();
    expect(r.state.phase).toBe('dodging');
    expect(r.state.kind).toBe('mid');
    expect(r.state.refreshAt).toBe(2900);
    expect(r.effects).toEqual([{ type: 'mute' }, { type: 'announce', reloads: 0, kind: 'mid' }]);
  });

  it('classifies an ad before the video started as a pre-roll', () => {
    const r = adAt(freshState(ID), 500);
    expect(r.state.kind).toBe('pre');
    expect(r.effects).toContainEqual({ type: 'announce', reloads: 0, kind: 'pre' });
  });
});

describe('refreshing', () => {
  it('waits out the chosen wait', () => {
    const r = adAt(dodgingMid().state, 2500);
    expect(r.effects).toEqual([]);
    expect(r.state.phase).toBe('dodging');
  });

  it('refreshes a mid-roll at the floored last good time', () => {
    const r = adAt(dodgingMid().state, 2900);
    expect(r.effects).toEqual([{ type: 'refresh', resumeSeconds: 120, reloads: 1 }]);
    expect(r.state).toMatchObject({ phase: 'awaiting', reloads: 1, resumeTarget: 120, awaitingSince: 2900 });
  });

  it('refreshes a pre-roll without touching the URL (nothing to resume, keep the user own ?t=)', () => {
    const d = adAt(freshState(ID), 500).state;
    const r = adAt(d, 1400);
    expect(r.effects).toEqual([{ type: 'refresh', resumeSeconds: null, reloads: 1 }]);
    expect(r.state.resumeTarget).toBeNull();
  });

  it('drops the episode (and un-mutes) if the ad ends before the refresh fires', () => {
    const gap = idle(dodgingMid().state, 2500);
    expect(types(gap)).toEqual([]); // the next ad may follow within half a second
    const r = idle(gap.state, 3000);
    expect(r.state.phase).toBe('idle');
    expect(types(r)).toEqual(['ad-ended', 'restore-audio']);
    expect(r.effects[0]).toEqual({ type: 'ad-ended', reloads: 0, kind: 'mid', durationMs: 1000, adSeconds: null });
  });
});

describe('after a refresh', () => {
  it('goes back to dodging, with the same wait, if another ad shows up', () => {
    const r = adAt(awaitingMid(), 4000);
    expect(r.state).toMatchObject({ phase: 'dodging', kind: 'mid', reloads: 1, episodeStart: 2000 });
    expect(r.state.refreshAt).toBe(4000 + 900);
    expect(r.effects).toEqual([{ type: 'mute' }, { type: 'announce', reloads: 1, kind: 'mid' }]);
  });

  it('is cleared after 8s of ad-free playback at the right spot', () => {
    let r = play(awaitingMid(), 6000, 120.4);
    expect(r.effects).toEqual([]);
    r = play(r.state, 13999, 128.4);
    expect(r.effects).toEqual([]); // not yet
    r = play(r.state, 14000, 128.5);
    expect(r.effects).toEqual([
      { type: 'cleared', reloads: 1, kind: 'mid', durationMs: 12000, waitMs: 900, backMs: 4000, resumeDeltaSec: 0.4, adSeconds: null },
      { type: 'restore-audio' },
    ]);
    expect(r.state).toMatchObject({ phase: 'idle', reloads: 0 });
  });

  it('reports the length of the first ad it dodged', () => {
    // ad length unknown at first sight, learned a moment later, then survives the refresh
    let r = step(play(freshState(ID), 1000, 120.7).state, sample({ now: 2000, adShowing: true, time: 0.1 }), cfg, rand0);
    expect(r.state.adSeconds).toBeNull();
    r = step(r.state, sample({ now: 2300, adShowing: true, time: 0.4, adDuration: 30 }), cfg, rand0);
    expect(r.state.adSeconds).toBe(30);
    r = step(r.state, sample({ now: 2900, adShowing: true, time: 1, adDuration: 30 }), cfg, rand0);
    expect(r.effects[0]).toMatchObject({ type: 'refresh' });
    expect(r.state.adSeconds).toBe(30);
    // a second ad (different length) after the refresh does not replace the first one's length
    r = step(r.state, sample({ now: 4000, adShowing: true, time: 0.5, adDuration: 15 }), cfg, rand0);
    expect(r.state.adSeconds).toBe(30);
    // refresh again, then clear
    r = step(r.state, sample({ now: 5200, adShowing: true, time: 1, adDuration: 15 }), cfg, rand0);
    r = step(r.state, sample({ now: 6000, time: 120.4, playing: true }), cfg, rand0);
    r = step(r.state, sample({ now: 14000, time: 128.4, playing: true }), cfg, rand0);
    expect(r.effects[0]).toMatchObject({ type: 'cleared', adSeconds: 30 });
    expect(r.state.adSeconds).toBeNull();
  });

  it('restarts the clear window if an ad interrupts it', () => {
    const calm = play(awaitingMid(), 6000, 120.4).state;
    const interrupted = adAt(calm, 9000).state;
    expect(interrupted.phase).toBe('dodging');
    expect(interrupted.calmSince).toBeNull();
  });

  it('nudges the player to play if it stalls with no ad', () => {
    let r = idle(awaitingMid(), 3000);
    expect(r.effects).toEqual([]);
    r = idle(r.state, 6001);
    expect(types(r)).toEqual(['nudge-play']);
  });

  it('leaves a video alone that the user paused after it had resumed', () => {
    let r = play(awaitingMid(), 3000, 120.4); // resumed fine...
    expect(r.state.sawPlaying).toBe(true);
    r = idle(r.state, 3500); // ...then the user paused it
    r = idle(r.state, 7000); // well past the nudge delay
    expect(r.effects).toEqual([]);
    expect(r.state.phase).toBe('awaiting'); // still waiting (and will time out if it stays paused)
  });

  it('forgets that it saw playback after each refresh', () => {
    const played = play(awaitingMid(), 3000, 120.4).state;
    const again = adAt(played, 9000).state; // an ad again: dodging
    const refreshed = adAt(again, 12000).state; // the next refresh fires
    expect(refreshed.phase).toBe('awaiting');
    expect(refreshed.sawPlaying).toBe(false);
  });

  it('seeks forward itself if playback resumed behind the target (the rewind case)', () => {
    let r = play(awaitingMid(), 3000, 100); // YouTube resumed 20s early
    expect(r.effects).toEqual([]);
    expect(r.state.calmSince).toBeNull(); // behind the target: not counted as a clean resume
    r = play(r.state, 4600, 101.6);
    expect(r.effects).toEqual([{ type: 'seek', seconds: 120 }]);
  });

  it('times out when nothing plays for too long', () => {
    const r = idle(awaitingMid(), 2900 + cfg.awaitTimeoutMs + 1);
    expect(types(r)).toEqual(['timed-out', 'restore-audio']);
    expect(r.effects[0]).toEqual({
      type: 'timed-out',
      reloads: 1,
      kind: 'mid',
      durationMs: 2900 + cfg.awaitTimeoutMs + 1 - 2000,
      adSeconds: null,
    });
    expect(r.state.phase).toBe('idle');
  });

  it('reports no resume delta for a pre-roll', () => {
    const awaiting = adAt(adAt(freshState(ID), 500).state, 1400).state;
    let r = play(awaiting, 3000, 5);
    r = play(r.state, 11000, 13);
    expect(r.effects[0]).toMatchObject({ type: 'cleared', kind: 'pre', resumeDeltaSec: null });
  });
});

describe('older saved state', () => {
  it('loads without an adSeconds field', () => {
    const { adSeconds: _dropped, ...legacy } = awaitingMid();
    expect(parseState(JSON.stringify(legacy))?.adSeconds).toBeNull();
  });

  it('loads without a mainDuration field, and rejects nonsense for it', () => {
    const { mainDuration: _dropped, ...legacy } = awaitingMid();
    expect(parseState(JSON.stringify(legacy))?.mainDuration).toBeNull();
    expect(parseState(JSON.stringify({ ...awaitingMid(), mainDuration: -4 }))?.mainDuration).toBeNull();
    expect(parseState(JSON.stringify({ ...awaitingMid(), mainDuration: 'long' }))?.mainDuration).toBeNull();
    expect(parseState(JSON.stringify({ ...awaitingMid(), mainDuration: 213 }))?.mainDuration).toBe(213);
  });
});

describe("let the next ad play (the popup's one-shot)", () => {
  const watched = (): EpisodeState => play(freshState(ID), 1000, 120.7).state;
  const spot = (s: EpisodeState, over: Partial<Sample> = {}): StepResult =>
    step(s, sample({ now: 2000, adShowing: true, time: 2, adDuration: 15, skip: true, ...over }), cfg, rand0);

  it('lets a freshly spotted ad play, with no mute, cover or refresh, and says the flag was used', () => {
    const r = spot(watched());
    expect(r.effects).toEqual([{ type: 'let-it-play', reloads: 0, kind: 'mid', adSeconds: 15, skipped: true }]);
    expect(r.state.phase).toBe('letting-play');
    // it stays that way through the whole ad, and goes back to idle when it ends
    expect(spot(r.state, { now: 9000 }).effects).toEqual([]);
    expect(idle(r.state, 20000).state.phase).toBe('idle');
  });

  it('works for a pre-roll too', () => {
    const r = spot(freshState(ID), { time: 0 });
    expect(r.effects[0]).toMatchObject({ type: 'let-it-play', kind: 'pre', skipped: true });
  });

  it('does nothing special when the flag is off', () => {
    expect(types(spot(watched(), { skip: false }))).toEqual(['mute', 'announce']);
    expect(types(spot(watched(), { skip: undefined }))).toEqual(['mute', 'announce']);
  });

  it('only applies to a fresh ad: one that comes back after a refresh is dodged as usual', () => {
    const r = spot(awaitingMid(), { now: 4000 });
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state.phase).toBe('dodging');
  });

  it('lets a post-roll play like any other ad, and says the flag was used', () => {
    const nearEnd = step(freshState(ID), sample({ now: 1000, time: 212.6, playing: true, duration: 213 }), cfg, rand0).state;
    const r = spot(nearEnd);
    expect(r.effects).toMatchObject([{ type: 'let-it-play', kind: 'post', skipped: true }]);
  });

  it('is not remembered by the engine: it only acts while the caller passes it in', () => {
    const first = spot(watched());
    const second = spot(idle(first.state, 20000).state, { now: 30000, skip: false });
    expect(types(second)).toEqual(['mute', 'announce']);
  });
});

describe('position when the page was not being watched closely (a background tab)', () => {
  const playingAt = (now: number, time: number, playing = true, duration: number | null = null): EpisodeState =>
    step(freshState(ID), sample({ now, time, playing, duration }), cfg, rand0).state;

  it('assumes playback went on while samples were far apart', () => {
    // last seen at 100s, playing; the next sample (an ad) arrives 30s later
    const r = adAt(playingAt(1000, 100), 31_000);
    expect(r.state.lastGoodTime).toBeCloseTo(130, 5);
    expect(r.state.kind).toBe('mid');
    // ...and the refresh then resumes at that estimate, not at the stale 100
    const refresh = adAt(r.state, 31_000 + 900);
    expect(refresh.effects).toEqual([{ type: 'refresh', resumeSeconds: 130, reloads: 1 }]);
  });

  it('does not guess when samples are close together (normal foreground watching)', () => {
    expect(adAt(playingAt(1000, 100), 2500).state.lastGoodTime).toBe(100);
  });

  it('does not guess when the video was paused at the last sample', () => {
    expect(adAt(playingAt(1000, 100, false), 61_000).state.lastGoodTime).toBe(100);
  });

  it('never assumes more than two minutes of unseen playback, or any time past the end', () => {
    expect(adAt(playingAt(1000, 100), 1000 + 119_000).state.lastGoodTime).toBeCloseTo(219, 5);
    expect(adAt(playingAt(1000, 100), 1000 + 600_000).state.lastGoodTime).toBe(100); // asleep: replaying a little beats skipping
    expect(adAt(playingAt(1000, 100, true, 125), 1000 + 60_000).state.lastGoodTime).toBe(125);
  });

  it('freezes the position once the ad is spotted, so later ticks do not move it', () => {
    const spotted = adAt(playingAt(1000, 100), 31_000).state;
    const later = adAt(spotted, 31_300).state;
    expect(later.lastGoodTime).toBeCloseTo(130, 5);
  });

  it('judges a post-roll correctly even if the tab was in the background at the end', () => {
    // the last sample was at 180s of a 213s video; 30s of unseen playback reaches 210: within 5s of the end
    const s = playingAt(1000, 180, true, 213);
    expect(adAt(s, 31_000).state.kind).toBe('post');
  });
});

describe('post-roll ads (an ad that starts at the very end of the video)', () => {
  /** A 213s video watched right to its end, ready for an ad to start. */
  const nearEnd = (at = 212.6): EpisodeState =>
    step(freshState(ID), sample({ now: 1000, time: at, playing: true, duration: 213 }), cfg, rand0).state;

  it('learns the video length only while no ad is showing', () => {
    expect(nearEnd().mainDuration).toBe(213);
    // during an ad the element's duration is the ad's length: the detector reports null, and even a
    // stray value must not overwrite the main video's length
    const during = step(nearEnd(), sample({ now: 2000, adShowing: true, time: 1, duration: 15 }), cfg, rand0);
    expect(during.state.mainDuration).toBe(213);
  });

  it('mutes and covers a post-roll like any other ad (until 0.14.0 it was left alone)', () => {
    const r = adAt(nearEnd(), 2000);
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state).toMatchObject({ phase: 'dodging', kind: 'post' });
  });

  it('treats the last few seconds as the end, but not further back', () => {
    expect(adAt(nearEnd(208), 2000).state.kind).toBe('post'); // exactly 5s before the end
    expect(adAt(nearEnd(207.9), 2000).state.kind).toBe('mid'); // 5.1s: a normal mid-roll
  });

  it('dodges an ordinary mid-roll as before', () => {
    const r = adAt(nearEnd(100), 2000);
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state.kind).toBe('mid');
  });

  it('does nothing special when the length is not known (live streams, not loaded yet)', () => {
    const noLength = step(freshState(ID), sample({ now: 1000, time: 212.6, playing: true, duration: null }), cfg, rand0).state;
    expect(types(adAt(noLength, 2000))).toEqual(['mute', 'announce']);
  });

  it('never treats a pre-roll as a post-roll, even on a very short video', () => {
    const short = step(freshState(ID), sample({ now: 1000, time: 0, playing: false, duration: 3 }), cfg, rand0).state;
    expect(types(adAt(short, 2000))).toEqual(['mute', 'announce']);
    expect(adAt(short, 2000).state.kind).toBe('pre');
  });

  it('the window is a setting', () => {
    const wide = { ...cfg, postRollWindowSec: 30 };
    const s = step(freshState(ID), sample({ now: 1000, time: 190, playing: true, duration: 213 }), wide, rand0).state;
    expect(step(s, sample({ now: 2000, adShowing: true, time: 1 }), wide, rand0).state.kind).toBe('post');
  });
});

describe('safety valve and user override', () => {
  it('gives up and covers the ad after maxReloads', () => {
    const stuck: EpisodeState = { ...awaitingMid(), reloads: cfg.maxReloads };
    const r = adAt(stuck, 9000);
    expect(r.state.phase).toBe('covering');
    expect(r.effects).toEqual([
      { type: 'mute' },
      { type: 'gave-up', reloads: cfg.maxReloads, total: cfg.maxReloads, kind: 'mid', durationMs: 7000, adSeconds: null },
    ]);
  });

  it('lets an ad play on request, then returns to idle once it ends', () => {
    const l = letItPlay(dodgingMid().state);
    expect(l.state.phase).toBe('letting-play');
    expect(l.effects).toEqual([
      { type: 'restore-audio' },
      { type: 'let-it-play', reloads: 0, kind: 'mid', adSeconds: null },
    ]);
    const stillAd = adAt(l.state, 5000);
    expect(stillAd.effects).toEqual([]);
    expect(stillAd.state.phase).toBe('letting-play');
    expect(idle(stillAd.state, 9000).state.phase).toBe('idle');
  });

  it('letItPlay and resetEpisode are no-ops when idle', () => {
    expect(letItPlay(freshState(ID)).effects).toEqual([]);
    expect(resetEpisode(freshState(ID)).effects).toEqual([]);
  });

  it('resetEpisode aborts an episode in flight', () => {
    const r = resetEpisode(dodgingMid().state);
    expect(r.state.phase).toBe('idle');
    expect(types(r)).toEqual(['restore-audio']);
  });
});

describe('state persistence', () => {
  it('round-trips, clearing observation timers and the "was playing at the last sample" note', () => {
    const s = { ...awaitingMid(), calmSince: 5, calmStartTime: 9, stalledSince: 7, lastGoodAt: 1000, lastGoodPlaying: true };
    const back = parseState(serializeState(s));
    expect(back).toEqual({
      ...s,
      lookedAt: 0,
      adLen: null,
      adRan: false,
      calmSince: null,
      calmStartTime: null,
      stalledSince: null,
      lastGoodAt: 0,
      lastGoodPlaying: false,
    });
  });

  it('rejects garbage', () => {
    expect(parseState(null)).toBeNull();
    expect(parseState('not json')).toBeNull();
    expect(parseState('42')).toBeNull();
    expect(parseState('{}')).toBeNull();
    expect(parseState(JSON.stringify({ ...freshState(ID), phase: 'bogus' }))).toBeNull();
    expect(parseState(JSON.stringify({ ...freshState(ID), reloads: 'many' }))).toBeNull();
  });
});

describe('after the resume has worked, the video is the viewer\'s again', () => {
  const arrived = (): EpisodeState => play(awaitingMid(), 3000, 120.4).state; // resumed at the target

  it('does not throw a rewind forward again', () => {
    // left-arrow twice: well behind the resume point, and staying there for several seconds
    let r = play(arrived(), 4000, 105);
    const seen: string[] = [];
    for (const [now, time] of [[6000, 107], [8000, 109], [10000, 111]] as const) {
      r = play(r.state, now, time);
      seen.push(...types(r));
    }
    expect(seen).not.toContain('seek');
  });

  it('resumes at the rewound spot if another ad appears', () => {
    const rewound = play(arrived(), 4000, 90).state;
    const again = adAt(rewound, 4100).state;
    expect(again.lastGoodTime).toBe(90);
  });

  it('counts a pause after a good resume as dodged, not timed out', () => {
    const paused = idle(arrived(), 5000).state;
    const r = idle(paused, 2900 + cfg.awaitTimeoutMs + 1);
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
  });

  it('a new refresh starts the watch for the resume point again', () => {
    const again = adAt(arrived(), 9000).state;
    expect(adAt(again, 12000).state.arrived).toBe(false);
  });
});

describe('moving to another video', () => {
  const other = 'bbbbbbbbbbb';
  const watched = (): EpisodeState => step(freshState(ID), sample({ now: 1000, time: 300, playing: true, duration: 600 }), cfg, rand0).state;
  const on = (s: EpisodeState, over: Partial<Sample>): StepResult => step(s, sample({ videoId: other, ...over }), cfg, rand0);

  it('ignores the old video still sitting in the player, so a pre-roll stays a pre-roll', () => {
    const lingering = on(watched(), { now: 1200, time: 300.2, playing: true, duration: 600 }).state;
    expect(lingering.lastGoodTime).toBe(0);
    const ad = on(lingering, { now: 1500, adShowing: true, time: 1 });
    expect(ad.state.kind).toBe('pre');
  });

  it('starts reading as soon as the new video is really there', () => {
    const lingering = on(watched(), { now: 1200, time: 300.2, playing: true, duration: 600 }).state;
    const fresh = on(lingering, { now: 2000, time: 2, playing: true, duration: 241 }).state;
    expect(fresh).toMatchObject({ lastGoodTime: 2, mainDuration: 241, staleTime: null });
  });
});

describe('switching back on', () => {
  it('covers an ad that is already playing to its end, and does not refresh it', () => {
    const s = wakeState(sample({ now: 5000, adShowing: true, time: 3 }));
    expect(s.phase).toBe('covering');
    expect(adAt(s, 6000).effects).toEqual([]);
    expect(idle(idle(s, 30000).state, 30500).state.phase).toBe('idle');
  });

  it('takes the position from what is on screen now', () => {
    const s = wakeState(sample({ now: 5000, time: 900, playing: true, duration: 1000 }));
    expect(s).toMatchObject({ phase: 'idle', lastGoodTime: 900, mainDuration: 1000 });
  });
});

describe('an "ad length" that is really the video length', () => {
  it('is not counted when the ad class appears before the media swaps', () => {
    let r = step(freshState(ID), sample({ now: 1000, time: 120.7, playing: true, duration: 600 }), cfg, rand0);
    r = step(r.state, sample({ now: 2000, adShowing: true, time: 120.7, adDuration: 600 }), cfg, rand0);
    expect(r.state.adSeconds).toBeNull();
    r = step(r.state, sample({ now: 2300, adShowing: true, time: 1, adDuration: 15 }), cfg, rand0);
    expect(r.state.adSeconds).toBe(15);
  });

  it('is not counted when it is the previous video\'s length, right after switching', () => {
    let r = step(freshState(ID), sample({ now: 1000, time: 50, playing: true, duration: 400 }), cfg, rand0);
    r = step(r.state, sample({ now: 2000, videoId: 'aaaaaaaaaaa', adShowing: true, time: 0.2, adDuration: 400 }), cfg, rand0);
    expect(r.state.adSeconds).toBeNull();
  });
});

// While somebody is typing anything, an ad is muted and covered (owner, 2026-12-26). Until then the refresh only waited, and went out ten seconds after the last key.
describe('an ad while the viewer is typing: covered, not refreshed', () => {
  const typingAd = (s: EpisodeState, now: number, typing: boolean, over: Partial<Sample> = {}): StepResult =>
    step(s, sample({ now, adShowing: true, time: 2, typing, ...over }), cfg, rand0);
  const watching = (): EpisodeState => play(freshState(ID), 1000, 120.7).state;

  it('is muted and covered at once, and says that no refresh is coming', () => {
    const r = typingAd(watching(), 2000, true);
    expect(r.effects).toEqual([{ type: 'mute' }, { type: 'announce', reloads: 0, kind: 'mid', cover: true }]);
    expect(r.state).toMatchObject({ phase: 'covering', why: 'draft' });
  });

  it('typing that starts during the wait calls the refresh off, before it is due or as it is due', () => {
    for (const now of [2500, 2900]) {
      const r = typingAd(dodgingMid().state, now, true);
      expect(r.effects).toEqual([{ type: 'announce', reloads: 0, kind: 'mid', cover: true }]);
      expect(r.state).toMatchObject({ phase: 'covering', why: 'draft' });
    }
  });

  it('stays covered to its end when they stop typing: a pause to think is no time for a refresh', () => {
    let r = typingAd(watching(), 2000, true);
    for (const now of [2150, 9000, 13_000, 60_000]) {
      r = typingAd(r.state, now, false);
      expect(types(r)).toEqual([]);
    }
    r = play(r.state, 61_000, 120.7);
    expect(types(r)).toEqual(['covered', 'restore-audio']);
    expect(r.state).toMatchObject({ phase: 'idle', reloads: 0 });
  });

  it('and the next ad is refreshed as ever', () => {
    let r = play(typingAd(watching(), 2000, true).state, 20_000, 120.7);
    r = play(r.state, 21_000, 121.7);
    r = play(r.state, 200_000, 300);
    r = typingAd(r.state, 201_000, false);
    expect(r.state.phase).toBe('dodging');
    expect(types(typingAd(r.state, 210_000, false))).toEqual(['refresh']);
  });

  it('another ad in the same break stays covered too', () => {
    let r = typingAd(watching(), 2000, true, { time: 1, adDuration: 15 });
    r = typingAd(r.state, 14_000, false, { time: 13, adDuration: 15 });
    r = typingAd(r.state, 16_500, false, { time: 0.5, adDuration: 30 });
    expect(types(r)).toEqual([]);
    expect(r.state.phase).toBe('covering');
  });

  it('a half-written comment found while the page is scrolled down does the same, with no key pressed lately', () => {
    const draft = { ...cfg, cover: true, coverWhy: 'draft' as const };
    const first = typingAd(watching(), 2000, false, { scrolled: true });
    const r = step(first.state, sample({ now: 3000, adShowing: true, time: 3, scrolled: true }), draft, rand0);
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state).toMatchObject({ phase: 'covering', why: 'draft' });
    expect(types(typingAd(r.state, 9000, false))).toEqual([]); // sent, and scrolled back up: still covered
  });

  it('typing on the page after a refresh: no more refreshes for that ad, and the ones made still count', () => {
    const back: EpisodeState = { ...typingAd(dodgingMid().state, 2900, false).state };
    expect(back).toMatchObject({ phase: 'awaiting', reloads: 1 });
    const r = typingAd({ ...back, arrived: true }, 9000, true);
    expect(r.state).toMatchObject({ phase: 'covering', why: 'draft', reloads: 1 });
    expect(types(r)).not.toContain('refresh');
  });

  it('covered because the page was scrolled down: typing there keeps it covered, also once they scroll back up', () => {
    let r = typingAd(watching(), 2000, false, { scrolled: true });
    expect(r.state).toMatchObject({ phase: 'covering', why: 'scrolled' });
    r = typingAd(r.state, 3000, true, { scrolled: true });
    expect(r.effects).toEqual([{ type: 'mute' }, { type: 'announce', reloads: 0, kind: 'mid', cover: true }]); // the cover no longer promises a refresh
    expect(r.state.why).toBe('draft');
    expect(types(typingAd(r.state, 3150, true, { scrolled: true }))).toEqual([]); // said once
    r = typingAd(r.state, 30_000, false);
    expect(types(r)).toEqual([]);
    expect(r.state.phase).toBe('covering');
  });
});

describe('"mute and cover" mode: no refresh, ever', () => {
  const cover = { ...cfg, cover: true };
  const adC = (s: EpisodeState, now: number, o: Partial<Sample> = {}): StepResult =>
    step(s, sample({ now, adShowing: true, time: 2, ...o }), cover, rand0);
  const playC = (s: EpisodeState, now: number, time: number): StepResult =>
    step(s, sample({ now, time, playing: true }), cover, rand0);
  const watched = (): EpisodeState => playC(freshState(ID), 1000, 120.7).state;

  it('mutes and covers the ad, and says it is the covering kind', () => {
    const r = adC(watched(), 2000, { adDuration: 15 });
    expect(r.effects).toEqual([{ type: 'mute' }, { type: 'announce', reloads: 0, kind: 'mid', cover: true }]);
    expect(r.state).toMatchObject({ phase: 'covering', kind: 'mid', adSeconds: 15, episodeStart: 2000 });
  });

  it('never refreshes, however long the ad runs', () => {
    let r = adC(watched(), 2000);
    const all: string[] = [];
    for (let now = 2150; now < 200_000; now += 150) {
      r = adC(r.state, now);
      all.push(...types(r));
    }
    expect(all).toEqual([]);
    expect(r.state.phase).toBe('covering');
  });

  it('when the ad ends by itself: logs it as covered, not cleared, and un-mutes', () => {
    const r = playC(adC(watched(), 2000, { adDuration: 15 }).state, 17_000, 120.7);
    expect(r.effects).toEqual([
      { type: 'covered', reloads: 0, kind: 'mid', durationMs: 15_000, adSeconds: 15 },
      { type: 'restore-audio' },
    ]);
    expect(r.state.phase).toBe('idle');
    expect(types(r)).not.toContain('cleared');
  });

  it('picks up the ad length when it is only known a moment later', () => {
    const r = adC(adC(watched(), 2000).state, 2150, { adDuration: 20 });
    expect(r.state.adSeconds).toBe(20);
  });

  it('back-to-back ads with a gap between them: each is covered, and the sound is back in the gap', () => {
    let r = adC(watched(), 2000);
    r = playC(r.state, 17_000, 120.7); // first ad over
    expect(types(r)).toEqual(['covered', 'restore-audio']);
    r = adC(r.state, 17_150); // the second starts at once
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state.kind).toBe('mid');
    r = playC(r.state, 30_000, 121);
    expect(types(r)).toEqual(['covered', 'restore-audio']);
  });

  it('back-to-back ads with no gap seen (one ended and the next began between two ticks) are one covered stretch', () => {
    let r = adC(watched(), 2000, { adDuration: 15 });
    r = adC(r.state, 17_000, { adDuration: 6, time: 0.1 }); // already the second ad
    expect(types(r)).toEqual([]);
    r = playC(r.state, 23_000, 120.7);
    expect(r.effects[0]).toMatchObject({ type: 'covered', durationMs: 21_000, adSeconds: 15 });
  });

  it('an ad that came and went between two ticks is never acted on', () => {
    const a = playC(watched(), 2000, 121.7);
    const b = playC(a.state, 2150, 121.9);
    expect([...types(a), ...types(b)]).toEqual([]);
  });

  it('covers a pre-roll, and a post-roll too: with no reload there is nothing to lose at the end of a video', () => {
    expect(adC(freshState(ID), 100).state).toMatchObject({ phase: 'covering', kind: 'pre' });
    const atEnd = step(freshState(ID), sample({ now: 1000, time: 212.7, playing: true, duration: 213 }), cover, rand0);
    const post = adC(atEnd.state, 2000);
    expect(types(post)).toEqual(['mute', 'announce']);
    expect(post.state.phase).toBe('covering');
    const over = step(post.state, sample({ now: 9000, time: 213, duration: 213 }), cover, rand0); // video ended, not playing
    expect(types(over)).toEqual(['covered', 'restore-audio']);
  });

  it('"let this one play" uncovers and un-mutes, and is logged as that', () => {
    const covering = adC(watched(), 2000, { adDuration: 15 }).state;
    const r = letItPlay(covering);
    expect(r.effects).toEqual([
      { type: 'restore-audio' },
      { type: 'let-it-play', reloads: 0, kind: 'mid', adSeconds: 15, covered: true },
    ]);
    expect(r.state.phase).toBe('letting-play');
    expect(types(adC(r.state, 5000))).toEqual([]); // left alone for the rest of the ad
    const done = playC(r.state, 17_000, 120.7);
    expect(types(done)).toEqual(['restore-audio']);
    expect(done.state.phase).toBe('idle');
  });

  it('the popup\'s "let the next ad play" lets exactly that ad through, uncovered', () => {
    const r = adC(watched(), 2000, { skip: true });
    expect(types(r)).toEqual(['let-it-play']);
    expect(r.effects[0]).toMatchObject({ skipped: true });
    expect(r.state.phase).toBe('letting-play');
  });

  it('switching to another video mid-ad gives the sound back and forgets the ad', () => {
    const covering = adC(watched(), 2000).state;
    const r = step(covering, sample({ now: 3000, videoId: 'aaaaaaaaaaa' }), cover, rand0);
    expect(types(r)).toEqual(['restore-audio']);
    expect(r.state).toMatchObject({ phase: 'idle', videoId: 'aaaaaaaaaaa' });
  });

  it('switching the extension off mid-ad gives the sound back', () => {
    const r = resetEpisode(adC(watched(), 2000).state);
    expect(types(r)).toEqual(['restore-audio']);
    expect(r.state.phase).toBe('idle');
  });

  it('switched to "mute and cover" while a refresh was pending: the refresh is dropped, the ad stays covered', () => {
    const r = adC(dodgingMid().state, 2900); // the moment the refresh was due
    expect(r.effects).toEqual([{ type: 'announce', reloads: 0, kind: 'mid', cover: true }]);
    expect(r.state.phase).toBe('covering');
    expect(types(playC(r.state, 9000, 120.7))).toEqual(['covered', 'restore-audio']);
  });

  it('switched to "mute and cover" after a refresh, and the ad is back: it is covered, the refresh spent is kept on the record', () => {
    const r = adC(awaitingMid(), 4000);
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state).toMatchObject({ phase: 'covering', reloads: 1 });
    expect(playC(r.state, 9000, 120.7).effects[0]).toMatchObject({ type: 'covered', reloads: 1 });
  });

  it('switched to "mute and cover" after a refresh that worked: that one is still a dodge', () => {
    let r = playC(awaitingMid(), 3500, 120.2);
    r = playC(r.state, 3500 + cfg.clearAfterMs, 128.2);
    expect(types(r)).toEqual(['cleared', 'restore-audio']);
  });

  it('switched back to refreshing mid-ad: the ad being covered is seen out, with no refresh', () => {
    let r = adC(watched(), 2000);
    for (let now = 2150; now < 20_000; now += 150) {
      r = step(r.state, sample({ now, adShowing: true, time: 2 }), cfg, rand0);
      expect(types(r)).toEqual([]);
    }
    r = play(r.state, 20_000, 120.7);
    expect(types(r)).toEqual(['covered', 'restore-audio']);
    expect(types(adAt(r.state, 21_000))).toEqual(['mute', 'announce']); // the next ad is refreshed
    expect(adAt(r.state, 21_000).state.phase).toBe('dodging');
  });

  it('survives a save and load, and is not mistaken for anything else', () => {
    const covering = adC(watched(), 2000).state;
    expect(parseState(serializeState(covering))).toMatchObject({ phase: 'covering', kind: 'mid' });
  });
});

describe('the dodge is immediate', () => {
  it('reloads in the very step that spots the ad', () => {
    const watched = step(freshState(ID), sample({ now: 1000, time: 120.7, playing: true }), DEFAULT_CONFIG, rand0);
    const r = step(watched.state, sample({ now: 2000, adShowing: true, time: 1 }), DEFAULT_CONFIG, rand0);
    expect(types(r)).toEqual(['mute', 'announce', 'refresh']);
    expect(r.state.phase).toBe('awaiting');
  });

  it('adds nothing to the chosen wait on later tries', () => {
    let state = step(freshState(ID), sample({ now: 1000, time: 120.7, playing: true }), cfg, rand0).state;
    let now = 2000;
    for (let tries = 0; tries < 5; tries++) {
      const spotted = step(state, sample({ now, adShowing: true, time: 1 }), cfg, rand0);
      expect(spotted.state.refreshAt - now).toBe(900); // the same wait on every try, nothing added
      const sent = step(spotted.state, sample({ now: now + 900, adShowing: true, time: 1 }), cfg, rand0);
      expect(sent.effects.map((e) => e.type)).toContain('refresh');
      state = sent.state;
      now += 5000;
    }
    expect(DEFAULT_CONFIG.waitChoicesMs).toEqual([0]);
  });

  it('covers instead for someone who is typing', () => {
    const watched = step(freshState(ID), sample({ now: 1000, time: 120.7, playing: true }), DEFAULT_CONFIG, rand0);
    const r = step(watched.state, sample({ now: 2000, adShowing: true, time: 1, typing: true }), DEFAULT_CONFIG, rand0);
    expect(types(r)).toEqual(['mute', 'announce']);
    expect(r.state.phase).toBe('covering');
  });
});
