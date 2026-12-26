import { describe, expect, it } from 'vitest';
import {
  createRunner,
  MAX_EPISODE_AGE_MS,
  NAVIGATION_GRACE_MS,
  type PlayerPort,
  type Runner,
  type StatePort,
} from '../src/core/runner';
import { DEFAULT_CONFIG, parseState, serializeState, freshState, type Effect } from '../src/core/state-machine';

const ID = 'dQw4w9WgXcQ';

/** These tests act inside the pause before a reload. The extension ships with none, so they set one. */
const SLOW = { ...DEFAULT_CONFIG, waitChoicesMs: [900] };

describe('a tab whose storage has just filled up', () => {
  it('is not refreshed: the next page could not know how many refreshes there had been', () => {
    let full = false;
    const store: StatePort = { load: () => null, save: () => !full };
    let sample = { now: 1000, videoId: ID, adShowing: false, time: 300, seeking: false, playing: true, adDuration: null as number | null, duration: 600 as number | null };
    let refreshed = 0;
    const player = { read: () => sample, mute() {}, restoreAudio() {}, play() {}, pause() {}, seek() {}, refresh: () => void (refreshed += 1) } as unknown as PlayerPort;
    let now = 1000;
    const runner = createRunner({ player, store, config: SLOW, now: () => now, rand: () => 0 } as Parameters<typeof createRunner>[0]);
    runner.tick();
    full = true;
    for (; now < 6000; now += 150) { sample = { ...sample, now, adShowing: true, time: (now - 1000) / 1000, adDuration: 15, duration: null }; runner.tick(); }
    expect(refreshed).toBe(0);
    expect(runner.getState().reloads).toBe(0); // and none is counted that never went out
  });
});

/** A fake YouTube tab. `store` outlives a "reload"; the runner does not. */
function makeWorld() {
  const clock = { now: 1000 };
  const store: StatePort & { raw: string | null; saves: number } = {
    raw: null,
    saves: 0,
    load() {
      return this.raw;
    },
    save(raw) {
      this.raw = raw;
      this.saves++;
    },
  };
  const page = {
    videoId: ID as string | null,
    adShowing: false,
    time: 0,
    playing: false,
    duration: null as number | null,
  };
  const calls: string[] = [];
  const effects: Effect[] = [];
  let storedAtRefresh: string | null = null;

  const player: PlayerPort = {
    read: (now) => ({
      now,
      videoId: page.videoId,
      adShowing: page.adShowing,
      time: page.time,
      seeking: false,
      playing: page.playing,
      adDuration: page.adShowing ? 30 : null,
      duration: page.adShowing ? null : page.duration,
    }),
    mute: () => calls.push('mute'),
    restoreAudio: () => calls.push('restore'),
    play: () => calls.push('play'),
    pause: () => calls.push('pause'),
    seek: (s) => calls.push(`seek:${s}`),
    refresh: (r) => {
      calls.push(`refresh:${r}`);
      storedAtRefresh = store.raw; // what a freshly loaded page would find
    },
  };

  /** Start a runner like a newly loaded content script. */
  const boot = (skipNext?: () => boolean): Runner =>
    createRunner({ player, store, config: SLOW, rand: () => 0, now: () => clock.now, onEffect: (e) => effects.push(e), skipNext });
  const advance = (runner: Runner, ms: number): void => {
    clock.now += ms;
    runner.tick();
  };
  return { clock, store, page, calls, effects, boot, advance, storedAtRefresh: () => storedAtRefresh };
}

describe('runner across a hard reload', () => {
  it('saves state before the refresh fires, so the next page load can resume', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    w.page.time = 120.7;
    w.advance(a, 150);

    w.page.adShowing = true; // an ad interrupts
    w.advance(a, 150);
    expect(w.calls).toEqual(['mute']);
    w.advance(a, 1000); // past the 900ms wait
    expect(w.calls).toEqual(['mute', 'refresh:120']);

    const seen = parseState(w.storedAtRefresh());
    expect(seen).toMatchObject({ phase: 'awaiting', reloads: 1, resumeTarget: 120, videoId: ID });
  });

  it('ignores the dying page while the refresh is in flight, so the saved state stays "awaiting"', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    w.page.time = 120.7;
    w.advance(a, 150);
    w.page.adShowing = true;
    w.advance(a, 150);
    w.advance(a, 1000);
    expect(w.calls).toEqual(['mute', 'refresh:120']);

    // The old document is still alive and still shows the ad for a few ticks before it is replaced.
    for (let i = 0; i < 5; i++) w.advance(a, 150);
    expect(w.calls).toEqual(['mute', 'refresh:120']);
    expect(a.getState()).toMatchObject({ phase: 'awaiting', reloads: 1 });
    expect(parseState(w.store.raw)).toMatchObject({ phase: 'awaiting', reloads: 1 });
    expect(w.effects.filter((e) => e.type === 'announce')).toHaveLength(1);
  });

  it('tries again if the navigation never happened', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    w.page.time = 120.7;
    w.advance(a, 150);
    w.page.adShowing = true;
    w.advance(a, 150);
    w.advance(a, 1000);

    w.advance(a, NAVIGATION_GRACE_MS); // the page is still here: the reload did not go through
    expect(a.getState().phase).toBe('dodging');
    w.advance(a, 6000);
    expect(w.calls.filter((c) => c.startsWith('refresh'))).toHaveLength(2);
  });

  it('a second runner picks up the episode and clears it after 8s of clean playback', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    w.page.time = 120.7;
    w.advance(a, 150);
    w.page.adShowing = true;
    w.advance(a, 150);
    w.advance(a, 1000);

    // --- page reloads: old runner is gone, a new one starts from storage ---
    w.page.adShowing = false;
    w.page.time = 120.2;
    w.page.playing = true;
    const b = w.boot();
    expect(b.getState().phase).toBe('awaiting');
    w.advance(b, 200);
    w.page.time = 128.2; // eight seconds on: a playing video moves
    w.advance(b, 8000);

    const cleared = w.effects.find((e) => e.type === 'cleared');
    expect(cleared).toMatchObject({
      type: 'cleared',
      reloads: 1,
      kind: 'mid',
      resumeDeltaSec: 0.2,
      adSeconds: 30, // measured before the reload, carried across it through storage
    });
    expect(w.calls.at(-1)).toBe('restore');
    expect(b.getState().phase).toBe('idle');
  });

  it('keeps dodging across reloads when the next ad is also there', () => {
    const w = makeWorld();
    let runner = w.boot();
    w.page.playing = true;
    w.page.time = 50;
    w.advance(runner, 150);

    w.page.adShowing = true;
    for (let reload = 1; reload <= 3; reload++) {
      w.advance(runner, 150); // spot it
      w.advance(runner, 2500); // wait out the (growing) delay
      expect(w.calls.filter((c) => c.startsWith('refresh')).length).toBe(reload);
      runner = w.boot(); // reload; the ad is still showing
    }
    expect(runner.getState().reloads).toBe(3);
  });

  it('starts fresh when stored state is corrupt or belongs to another video', () => {
    const w = makeWorld();
    w.store.raw = '{broken';
    expect(w.boot().getState()).toEqual(freshState(null));

    w.store.raw = serializeState({ ...freshState('aaaaaaaaaaa'), phase: 'awaiting', reloads: 3 });
    const r = w.boot();
    w.page.playing = true;
    w.page.time = 5;
    w.advance(r, 100);
    expect(r.getState()).toMatchObject({ videoId: ID, phase: 'idle', reloads: 0 });
  });

  it('discards a leftover episode from a restored tab instead of resuming it', () => {
    const w = makeWorld();
    w.store.raw = serializeState({
      ...freshState(ID),
      phase: 'awaiting',
      reloads: 2,
      episodeStart: w.clock.now - MAX_EPISODE_AGE_MS - 1,
      awaitingSince: w.clock.now - MAX_EPISODE_AGE_MS - 1, // last refresh was also long ago
    });
    expect(w.boot().getState().phase).toBe('idle');

    // ...but a recent one is resumed
    w.store.raw = serializeState({ ...freshState(ID), phase: 'awaiting', reloads: 2, episodeStart: w.clock.now - 5000 });
    expect(w.boot().getState()).toMatchObject({ phase: 'awaiting', reloads: 2 });
  });

  it('gives back the audio it muted when it throws away a leftover episode', () => {
    const w = makeWorld();
    w.store.raw = serializeState({
      ...freshState(ID),
      phase: 'awaiting',
      reloads: 1,
      episodeStart: w.clock.now - MAX_EPISODE_AGE_MS - 5000,
      awaitingSince: w.clock.now - MAX_EPISODE_AGE_MS - 1, // the laptop slept through the reload
    });
    w.boot();
    expect(w.calls).toEqual(['restore']); // a no-op for an adapter that did not mute anything
  });

  it('does not write storage on every tick while a video just plays', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    for (let i = 0; i < 100; i++) {
      w.page.time = 10 + i * 0.15;
      w.advance(a, 150); // 15 seconds of playback
    }
    expect(w.store.saves).toBeLessThanOrEqual(5);
    expect(parseState(w.store.raw)?.lastGoodTime).toBeGreaterThan(10); // the position is still kept
  });

  it('still saves the position in the same write as a refresh', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    w.page.time = 120.7;
    w.advance(a, 150);
    w.page.time = 123.2; // moved on since the last position write
    w.advance(a, 150);
    w.page.adShowing = true;
    w.advance(a, 150);
    w.advance(a, 1000);
    expect(parseState(w.storedAtRefresh())).toMatchObject({ phase: 'awaiting', lastGoodTime: 123.2 });
  });

  it('keeps a slow multi-refresh episode alive past ten minutes in total', () => {
    const w = makeWorld();
    w.store.raw = serializeState({
      ...freshState(ID),
      phase: 'awaiting',
      reloads: 9,
      episodeStart: w.clock.now - MAX_EPISODE_AGE_MS - 60_000,
      awaitingSince: w.clock.now - 5_000, // refreshed just now
    });
    expect(w.boot().getState()).toMatchObject({ phase: 'awaiting', reloads: 9 });
  });

  it('refreshes a post-roll away, landing on the last seconds, and saves it as an episode to resume', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    w.page.duration = 213;
    w.page.time = 212.7; // the video has just finished
    w.advance(a, 150);

    w.page.adShowing = true; // the post-roll starts
    w.advance(a, 150);
    w.advance(a, 1000);
    expect(w.calls).toEqual(['mute', 'refresh:210']);
    expect(parseState(w.storedAtRefresh())).toMatchObject({ phase: 'awaiting', kind: 'post', resumeTarget: 210, mainDuration: 213 });
  });

  it('keeps the video length across a reload, so a mid-roll resume is still judged correctly', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    w.page.duration = 213;
    w.page.time = 120.7;
    w.advance(a, 150);
    w.page.adShowing = true;
    w.advance(a, 150);
    w.advance(a, 1000);
    expect(parseState(w.storedAtRefresh())?.mainDuration).toBe(213);
  });

  it('honours the popup\'s one-shot "let the next ad play" for exactly one ad', () => {
    const w = makeWorld();
    let armed = true;
    const a = w.boot(() => armed);
    w.page.playing = true;
    w.page.time = 120.7;
    w.advance(a, 150);

    w.page.adShowing = true; // the first ad
    w.advance(a, 150);
    w.advance(a, 5000);
    expect(w.calls).toEqual([]); // no mute, no refresh
    const used = w.effects.find((e) => e.type === 'let-it-play');
    expect(used).toMatchObject({ type: 'let-it-play', skipped: true });
    armed = false; // the page script puts the flag away when it sees that effect

    w.page.adShowing = false; // it ends
    w.advance(a, 150);
    expect(a.getState().phase).toBe('idle');

    w.page.adShowing = true; // the next ad is dodged as usual
    w.advance(a, 150);
    expect(w.calls).toEqual(['restore', 'mute']);
  });

  it('lets an ad play when the user asks, without refreshing', () => {
    const w = makeWorld();
    const r = w.boot();
    w.page.adShowing = true;
    w.advance(r, 100);
    r.letItPlay();
    w.advance(r, 5000);
    expect(w.calls).toEqual(['mute', 'restore']);
  });
});

describe('runner: found by the back-end review', () => {
  it('still carries out the rest of the effects when a listener throws (a broken toast must not leave the tab muted)', () => {
    const w = makeWorld();
    const runner = createRunner({
      player: {
        read: (now) => ({
          now, videoId: ID, adShowing: w.page.adShowing, time: w.page.time, seeking: false,
          playing: w.page.playing, adDuration: null, duration: null,
        }),
        mute: () => w.calls.push('mute'),
        restoreAudio: () => w.calls.push('restore'),
        play: () => {},
        pause: () => {},
        seek: () => {},
        refresh: (r) => w.calls.push(`refresh:${r}`),
      },
      store: w.store,
      config: SLOW,
      rand: () => 0,
      now: () => w.clock.now,
      onEffect: (e) => {
        if (e.type === 'ad-ended') throw new Error('the overlay broke');
      },
    });
    w.page.playing = true;
    w.page.time = 50;
    w.advance(runner, 150);
    w.page.adShowing = true;
    w.advance(runner, 150);
    expect(w.calls).toEqual(['mute']);
    w.page.adShowing = false; // the ad ends by itself: 'ad-ended', then 'restore-audio'
    expect(() => w.advance(runner, 150)).toThrow('the overlay broke'); // still reported to the caller
    expect(w.calls).toEqual(['mute', 'restore']);
  });

  it('does not write storage on every tick on a live stream, whose length keeps growing', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    for (let i = 0; i < 100; i++) {
      w.page.time = 7000 + i * 0.15;
      w.page.duration = 7218 + i * 0.15;
      w.advance(a, 150); // 15 seconds of a live stream
    }
    expect(w.store.saves).toBeLessThanOrEqual(5);
    expect(parseState(w.store.raw)?.mainDuration).toBeGreaterThan(7218); // the length is still kept
  });

  it('a finished video that is loaded again gets its pre-roll dodged, not waved through as a post-roll', () => {
    const w = makeWorld();
    const a = w.boot();
    w.page.playing = true;
    w.page.duration = 213;
    w.page.time = 212.7; // watched to the end
    w.advance(a, 150);

    // the viewer reloads the page to watch it again: a new page script, the same tab storage
    w.page.time = 0;
    w.page.playing = false;
    w.clock.now += 60_000;
    const b = w.boot();
    w.page.adShowing = true; // a pre-roll, before the video has played at all
    w.advance(b, 150);
    w.advance(b, 1000);
    expect(w.effects.map((e) => ('kind' in e ? e.kind : ''))).not.toContain('post');
    // ('restore': a page that starts from a stored idle state asks for the sound back, in case the page
    // before could not; it does nothing unless the tab carries a mute of ours)
    expect(w.calls).toEqual(['restore', 'mute', 'refresh:null']);
  });
});

describe('runner: a page load that is not the engine\'s own refresh', () => {
  /** Watch to `seconds`, long enough for the position to be written to tab storage. */
  const watchTo = (w: ReturnType<typeof makeWorld>, seconds: number): Runner => {
    const a = w.boot();
    w.page.playing = true;
    w.page.duration = 900;
    w.page.time = seconds - 10;
    w.advance(a, 150);
    w.page.time = seconds;
    w.advance(a, 6000);
    expect(parseState(w.store.raw)?.lastGoodTime).toBe(seconds);
    return a;
  };

  it('does not send the viewer back to a remembered position when they reloaded the page themselves', () => {
    const w = makeWorld();
    watchTo(w, 500);

    // the viewer reloads, or opens the same video at another t=: a new page script, the same tab storage
    w.page.time = 0;
    w.page.playing = false;
    w.clock.now += 3000;
    const b = w.boot();
    w.page.adShowing = true; // an ad before the video has played at all on this page
    w.advance(b, 150);
    w.advance(b, 1000);
    // null = reload the address exactly as it is, so the viewer's own t= (or none) decides
    // ('restore': a page that starts from a stored idle state asks for the sound back, in case the page
    // before could not; it does nothing unless the tab carries a mute of ours)
    expect(w.calls).toEqual(['restore', 'mute', 'refresh:null']);
  });

  it('uses the position seen on the new page once the video has played there', () => {
    const w = makeWorld();
    watchTo(w, 500);

    w.page.time = 30; // opened again at t=30
    w.clock.now += 3000;
    const b = w.boot();
    w.advance(b, 150);
    w.page.time = 42;
    w.advance(b, 150);
    w.page.adShowing = true;
    w.advance(b, 150);
    w.advance(b, 1000);
    // ('restore': a page that starts from a stored idle state asks for the sound back, in case the page
    // before could not; it does nothing unless the tab carries a mute of ours)
    expect(w.calls).toEqual(['restore', 'mute', 'refresh:42']);
  });

  it('starts clean, and gives the sound back, when the viewer reloads while an ad was being dodged', () => {
    const w = makeWorld();
    const a = watchTo(w, 500);
    w.page.adShowing = true;
    w.advance(a, 150); // muted, refresh not yet sent
    expect(parseState(w.store.raw)).toMatchObject({ phase: 'dodging', reloads: 0 });

    w.page.adShowing = false; // the viewer reloads first, at another place
    w.page.time = 30;
    w.clock.now += 3000;
    w.calls.length = 0;
    w.effects.length = 0;
    const b = w.boot();
    expect(w.calls).toEqual(['restore']);
    expect(b.getState()).toMatchObject({ phase: 'idle', lastGoodTime: 0 });
    expect(parseState(w.store.raw)).toMatchObject({ phase: 'idle', lastGoodTime: 0 });
    w.advance(b, 150);
    expect(w.effects).toEqual([]); // not logged as an ad that ended: this page never saw one
  });

  it('still resumes where the ad interrupted after its own refresh', () => {
    const w = makeWorld();
    const a = watchTo(w, 500);
    w.page.adShowing = true;
    w.advance(a, 150);
    w.advance(a, 1000);
    expect(w.calls).toEqual(['mute', 'refresh:500']);

    w.page.time = 0; // the ad is back on the new page
    const b = w.boot();
    w.advance(b, 150);
    w.advance(b, 2500);
    expect(w.calls).toEqual(['mute', 'refresh:500', 'mute', 'refresh:500']);
  });

  it('keeps the refresh count when a slow refresh of its own lands late, so the ceiling still holds', () => {
    const w = makeWorld();
    w.store.raw = serializeState({ ...freshState(ID), phase: 'dodging', kind: 'mid', reloads: 3, episodeStart: w.clock.now - 20_000, lastGoodTime: 500 });
    // what the old page was about to do next is over: this page is where a refresh has just landed
    expect(w.boot().getState()).toMatchObject({ phase: 'awaiting', reloads: 3, lastGoodTime: 500, kind: 'mid' });
  });
});

describe('runner: "mute and cover" mode end to end', () => {
  const coverWorld = () => {
    const w = makeWorld();
    const config = { ...SLOW, cover: true };
    const boot = (): Runner =>
      createRunner({
        player: {
          read: (now) => ({ now, videoId: w.page.videoId, adShowing: w.page.adShowing, time: w.page.time, seeking: false, playing: w.page.playing, adDuration: w.page.adShowing ? 30 : null, duration: w.page.adShowing ? null : w.page.duration }),
          mute: () => w.calls.push('mute'),
          restoreAudio: () => w.calls.push('restore'),
          play: () => w.calls.push('play'),
          pause: () => w.calls.push('pause'),
          seek: (s) => w.calls.push(`seek:${s}`),
          refresh: (r) => w.calls.push(`refresh:${r}`),
        },
        store: w.store,
        config,
        rand: () => 0,
        now: () => w.clock.now,
        onEffect: (e) => w.effects.push(e),
      });
    return { w, config, boot };
  };

  it('mutes, waits for the ad to end, un-mutes: the page is never reloaded and nothing is logged as a dodge', () => {
    const { w, boot } = coverWorld();
    const a = boot();
    w.page.playing = true;
    w.page.time = 120.7;
    w.advance(a, 150);
    w.page.adShowing = true;
    w.advance(a, 150);
    for (let i = 0; i < 200; i++) w.advance(a, 150); // a 30 second ad
    expect(w.calls).toEqual(['mute']);
    w.page.adShowing = false;
    w.advance(a, 150);
    expect(w.calls).toEqual(['mute', 'restore']);
    expect(w.effects.map((e) => e.type)).toEqual(['mute', 'announce', 'covered', 'restore-audio']);
    expect(a.getState().phase).toBe('idle');
  });

  it('a page the viewer reloads mid-ad starts clean and gives the sound back', () => {
    const { w, boot } = coverWorld();
    const a = boot();
    w.page.adShowing = true;
    w.advance(a, 150);
    expect(parseState(w.store.raw)?.phase).toBe('covering');
    w.page.adShowing = false;
    w.calls.length = 0;
    const b = boot();
    expect(w.calls).toEqual(['restore']);
    expect(b.getState().phase).toBe('idle');
  });

  it('changing mode mid-ad is picked up on the next tick, in both directions, and never reloads that ad', () => {
    const { w, config, boot } = coverWorld();
    config.cover = false;
    const a = boot();
    w.page.playing = true;
    w.page.time = 50;
    w.advance(a, 150);
    w.page.adShowing = true;
    w.advance(a, 150); // refresh pending
    config.cover = true;
    w.advance(a, 5000);
    expect(a.getState().phase).toBe('covering');
    config.cover = false;
    w.advance(a, 5000);
    w.advance(a, 5000);
    expect(w.calls).toEqual(['mute']);
    w.page.adShowing = false;
    w.advance(a, 150);
    expect(w.calls).toEqual(['mute', 'restore']);
  });
});
