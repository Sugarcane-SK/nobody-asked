import { describe, expect, it, vi } from 'vitest';
import { createDomPlayerPort, MUTE_KEY } from '../src/content/detector';

const WATCH = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

/** A tiny sessionStorage. Share one between two fake pages to simulate a hard reload. */
function fakeStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

/** Just enough of a YouTube page for the adapter: #movie_player > video, plus location. */
function fakePage(href = WATCH, withPlayer = true, storage?: ReturnType<typeof fakeStorage>) {
  const classes = new Set<string>();
  const video = {
    currentTime: 0,
    duration: Number.NaN,
    paused: true,
    seeking: false,
    muted: false,
    playbackRate: 1,
    play: vi.fn(() => Promise.resolve()),
  };
  const player = {
    classList: { contains: (c: string) => classes.has(c) },
    querySelector: (sel: string) => (sel === 'video' ? video : null),
  };
  const location = { href, replace: vi.fn(), reload: vi.fn() };
  const win = {
    document: {
      getElementById: (id: string) => (withPlayer && id === 'movie_player' ? player : null),
      querySelector: () => null,
      getElementsByTagName: () => [],
      addEventListener: () => {},
      activeElement: null,
    },
    location,
    ...(storage === undefined ? {} : { sessionStorage: storage }),
  } as unknown as Window;
  return { win, classes, video, location };
}

describe('createDomPlayerPort.read', () => {
  it('reports an idle sample when the player is not there yet', () => {
    const { win } = fakePage(WATCH, false);
    expect(createDomPlayerPort(win).read(5)).toEqual({
      now: 5,
      videoId: 'dQw4w9WgXcQ',
      adShowing: false,
      time: 0,
      seeking: false,
      playing: false,
      adDuration: null,
      duration: null,
      typing: false,
    });
  });

  it('reports the main video length only while no ad shows (the element reports the ad\'s length during one)', () => {
    const { win, classes, video } = fakePage();
    const port = createDomPlayerPort(win);
    video.duration = 213;
    expect(port.read(1)).toMatchObject({ duration: 213, adDuration: null });
    classes.add('ad-showing');
    video.duration = 15;
    expect(port.read(1)).toMatchObject({ duration: null, adDuration: 15 });
  });

  it('has no main video length for a live stream or before metadata loads', () => {
    const { win, video } = fakePage();
    const port = createDomPlayerPort(win);
    video.duration = Number.POSITIVE_INFINITY; // live
    expect(port.read(1).duration).toBeNull();
    video.duration = Number.NaN; // not loaded
    expect(port.read(1).duration).toBeNull();
  });

  it('reads the ad length from the shared video element, only while an ad shows', () => {
    const { win, classes, video } = fakePage();
    const port = createDomPlayerPort(win);
    video.duration = 213; // the main video's length
    expect(port.read(1).adDuration).toBeNull();
    classes.add('ad-showing');
    video.duration = 30; // during an ad the element reports the ad's length
    expect(port.read(1).adDuration).toBe(30);
    video.duration = Number.NaN; // not known yet
    expect(port.read(1).adDuration).toBeNull();
    video.duration = Number.POSITIVE_INFINITY;
    expect(port.read(1).adDuration).toBeNull();
  });

  it('has no video id off the watch page', () => {
    const { win } = fakePage('https://www.youtube.com/');
    expect(createDomPlayerPort(win).read(1).videoId).toBeNull();
  });

  it('detects an ad from either class', () => {
    const { win, classes } = fakePage();
    const port = createDomPlayerPort(win);
    expect(port.read(1).adShowing).toBe(false);
    classes.add('ad-showing');
    expect(port.read(1).adShowing).toBe(true);
    classes.clear();
    classes.add('ad-interrupting');
    expect(port.read(1).adShowing).toBe(true);
  });

  it('reads playback time and playing state', () => {
    const { win, video } = fakePage();
    const port = createDomPlayerPort(win);
    video.currentTime = 42;
    video.paused = false;
    expect(port.read(1)).toMatchObject({ time: 42, playing: true });
    video.seeking = true;
    expect(port.read(1).playing).toBe(false);
  });

  it('reports the playback speed, so the engine need not assume 1x', () => {
    const { win, video } = fakePage();
    const port = createDomPlayerPort(win);
    expect(port.read(1).rate).toBe(1);
    video.playbackRate = 2;
    expect(port.read(1).rate).toBe(2);
    video.playbackRate = 0.25;
    expect(port.read(1).rate).toBe(0.25);
  });

  it('leaves the speed out when the page gives none that makes sense', () => {
    const { win, video } = fakePage();
    const port = createDomPlayerPort(win);
    for (const odd of [Number.NaN, Number.POSITIVE_INFINITY, undefined, '2']) {
      (video as { playbackRate: unknown }).playbackRate = odd;
      expect('rate' in port.read(1)).toBe(false);
    }
  });
});

describe('audio handling', () => {
  it('mutes, then restores to un-muted', () => {
    const { win, video } = fakePage();
    const port = createDomPlayerPort(win);
    port.mute();
    expect(video.muted).toBe(true);
    port.restoreAudio();
    expect(video.muted).toBe(false);
  });

  it('leaves audio muted if the user had it muted already', () => {
    const { win, video } = fakePage();
    video.muted = true;
    const port = createDomPlayerPort(win);
    port.mute();
    port.restoreAudio();
    expect(video.muted).toBe(true);
  });

  it('never touches audio it did not silence', () => {
    const { win, video } = fakePage();
    const port = createDomPlayerPort(win);
    video.muted = true; // user mutes by hand
    port.restoreAudio();
    expect(video.muted).toBe(true);
  });

  it('remembers the original state across repeated mute calls', () => {
    const { win, video } = fakePage();
    const port = createDomPlayerPort(win);
    port.mute();
    port.mute(); // second call must not record "muted" as the user's choice
    port.restoreAudio();
    expect(video.muted).toBe(false);
  });
});

describe('audio across a hard reload', () => {
  it('the new page undoes the mute the old page applied, even if the mute stuck', () => {
    const storage = fakeStorage();
    createDomPlayerPort(fakePage(WATCH, true, storage).win).mute();

    // reload: a brand-new page whose video came back muted (YouTube remembered our mute)
    const after = fakePage(WATCH, true, storage);
    after.video.muted = true;
    createDomPlayerPort(after.win).restoreAudio();
    expect(after.video.muted).toBe(false);
  });

  it('still leaves the user\'s own mute alone after a reload', () => {
    const storage = fakeStorage();
    const before = fakePage(WATCH, true, storage);
    before.video.muted = true; // the user had it muted
    createDomPlayerPort(before.win).mute();

    const after = fakePage(WATCH, true, storage);
    after.video.muted = true;
    createDomPlayerPort(after.win).restoreAudio();
    expect(after.video.muted).toBe(true);
  });

  it('a second mute on the new page does not mistake our mute for the user\'s', () => {
    const storage = fakeStorage();
    createDomPlayerPort(fakePage(WATCH, true, storage).win).mute();

    const after = fakePage(WATCH, true, storage);
    after.video.muted = true;
    const port = createDomPlayerPort(after.win);
    port.mute();
    port.restoreAudio();
    expect(after.video.muted).toBe(false);
  });

  it('restoring clears the flag, so later pages do nothing', () => {
    const storage = fakeStorage();
    const first = createDomPlayerPort(fakePage(WATCH, true, storage).win);
    first.mute();
    first.restoreAudio();
    expect(storage.getItem(MUTE_KEY)).toBeNull();

    const later = fakePage(WATCH, true, storage);
    later.video.muted = true; // the user mutes by hand afterwards
    createDomPlayerPort(later.win).restoreAudio();
    expect(later.video.muted).toBe(true);
  });

  it('keeps the flag when the video is not on the page yet', () => {
    const storage = fakeStorage();
    createDomPlayerPort(fakePage(WATCH, true, storage).win).mute();

    const loading = createDomPlayerPort(fakePage(WATCH, false, storage).win);
    loading.restoreAudio(); // no player yet: nothing to unmute, flag must survive
    expect(storage.getItem(MUTE_KEY)).not.toBeNull();
  });

  it('ignores a leftover flag from long ago and a corrupt one', () => {
    const storage = fakeStorage();
    storage.setItem(MUTE_KEY, JSON.stringify({ before: false, at: 0 }));
    const stale = fakePage(WATCH, true, storage);
    stale.video.muted = true;
    createDomPlayerPort(stale.win).restoreAudio();
    expect(stale.video.muted).toBe(true);

    storage.setItem(MUTE_KEY, '{nope');
    const corrupt = fakePage(WATCH, true, storage);
    corrupt.video.muted = true;
    createDomPlayerPort(corrupt.win).restoreAudio();
    expect(corrupt.video.muted).toBe(true);
  });
});

describe('actions', () => {
  it('seeks and nudges play', () => {
    const { win, video } = fakePage();
    const port = createDomPlayerPort(win);
    port.seek(120);
    expect(video.currentTime).toBe(120);
    port.play();
    expect(video.play).toHaveBeenCalled();
  });

  it('reloads in place when there is nothing to resume', () => {
    const { win, location } = fakePage();
    createDomPlayerPort(win).refresh(null);
    expect(location.reload).toHaveBeenCalled();
    expect(location.replace).not.toHaveBeenCalled();
  });

  it('replaces the URL with a ?t= resume point', () => {
    const { win, location } = fakePage();
    createDomPlayerPort(win).refresh(120);
    expect(location.replace).toHaveBeenCalledWith(`${WATCH}&t=120s`);
  });
});
