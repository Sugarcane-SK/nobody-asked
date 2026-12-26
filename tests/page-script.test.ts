// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// The real page script against a stand-in page and a stand-in chrome.storage, for two things the
// other page-script tests do not reach: an un-mute that had to wait for the video on a page that
// no longer ticks (switched off, or tab storage blocked), and the cross-tab lock around the stat
// and history updates.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshState, serializeState } from '../src/core/state-machine';
import { KEYS } from '../src/core/storage';

type Changes = Record<string, { newValue?: unknown }>;

const RUN_KEY = 'nobody-asked:run:v1';
const MUTE_KEY = 'nobody-asked:mute:v1';
const ID = 'dQw4w9WgXcQ';
const OFF = { enabled: false, mode: 'refresh', packChoice: 'mild', sound: false };
const COVER = { enabled: true, mode: 'cover', packChoice: 'mild', sound: false };

function stubChrome(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const listeners = new Set<(changes: Changes, area: string) => void>();
  const set = vi.fn((items: Record<string, unknown>): Promise<void> => {
    const changes: Changes = {};
    for (const [k, v] of Object.entries(items)) {
      data[k] = v;
      changes[k] = { newValue: v };
    }
    for (const l of listeners) l(changes, 'local');
    return Promise.resolve();
  });
  const get = vi.fn((keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))));
  const api = {
    storage: {
      local: { get, set },
      onChanged: {
        addListener: (f: (c: Changes, a: string) => void) => listeners.add(f),
        removeListener: (f: (c: Changes, a: string) => void) => listeners.delete(f),
      },
    },
  };
  vi.stubGlobal('chrome', api);
  return { data, set, get, api };
}

/** #movie_player with a playing video; `muted` true is a page that kept our mute. */
function buildPage(muted = false): HTMLVideoElement {
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  const video = document.querySelector('video') as HTMLVideoElement;
  let m = muted;
  Object.defineProperties(video, {
    currentTime: { value: 100, writable: true, configurable: true },
    duration: { value: 600, writable: true, configurable: true },
    paused: { value: false, writable: true, configurable: true },
    seeking: { value: false, writable: true, configurable: true },
    muted: { get: () => m, set: (v: boolean) => void (m = v), configurable: true },
  });
  return video;
}

/** What the page before left behind when it sent a refresh: the run state and the mute note. */
function midDodge(): void {
  const t = Date.now();
  sessionStorage.setItem(
    RUN_KEY,
    serializeState({ ...freshState(ID), phase: 'awaiting', kind: 'mid', reloads: 1, episodeStart: t - 2000, awaitingSince: t - 500, lastGoodTime: 100, resumeTarget: 100 }),
  );
  sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: false, at: t - 500 }));
}

async function loadContentScript(): Promise<void> {
  delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
  vi.resetModules();
  await import('../src/content/index');
  await vi.advanceTimersByTimeAsync(400);
}

const ad = (on: boolean): void => void document.getElementById('movie_player')?.classList.toggle('ad-showing', on);
const runPhase = (): unknown => (JSON.parse(sessionStorage.getItem(RUN_KEY) ?? '{}') as { phase?: string }).phase;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0); // the wait before a refresh is drawn at random: 0 is "no wait"
  sessionStorage.clear();
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('page script: the sound comes back on a page that has stopped ticking', () => {
  it('switched off between two pages of a dodge: the new page un-mutes once it has a video', async () => {
    stubChrome({ [KEYS.settings]: OFF });
    midDodge();
    document.body.innerHTML = ''; // document_start: no player yet
    await loadContentScript();
    expect(runPhase()).toBe('idle'); // the episode was dropped at once

    const video = buildPage(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
    expect(sessionStorage.getItem(MUTE_KEY)).toBeNull();
  });

  it('...and leaves the viewer\'s own mute alone there', async () => {
    stubChrome({ [KEYS.settings]: OFF });
    midDodge();
    sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: true, at: Date.now() - 500 }));
    document.body.innerHTML = '';
    await loadContentScript();
    const video = buildPage(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
  });

  it('switched off, with nothing waiting, it touches nothing: a video the viewer mutes stays muted, an ad is left alone', async () => {
    const chrome = stubChrome({ [KEYS.settings]: OFF });
    const video = buildPage(false);
    await loadContentScript();
    const writes = chrome.set.mock.calls.length;
    video.muted = true; // the viewer's own choice
    ad(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(video.muted).toBe(true);
    ad(false);
    video.muted = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(video.muted).toBe(false);
    expect(runPhase()).toBeUndefined(); // nothing was ever saved
    expect(chrome.set.mock.calls.length).toBe(writes);
  });

  it('tab storage blocked: an un-mute that found no video is finished when the video is back', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const video = buildPage(false);
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);

    const player = document.getElementById('movie_player') as HTMLElement;
    video.remove(); // the page is swapping its video element
    await chrome.set({ [KEYS.settings]: { ...COVER, enabled: false } }); // switched off: ticks stop here
    player.append(video);
    expect(video.muted).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
  });

  it('extension removed while the un-mute was waiting: it is still finished', async () => {
    const chrome = stubChrome();
    const runtime: { id?: string } = { id: 'abc' };
    (chrome.api as unknown as { runtime: unknown }).runtime = runtime;
    midDodge();
    document.body.innerHTML = '';
    await loadContentScript();
    delete runtime.id; // what Chrome does to a page script left behind
    await vi.advanceTimersByTimeAsync(600);

    const video = buildPage(true);
    (video as { paused: boolean }).paused = true; // it never starts, so the wait for it runs out
    await vi.advanceTimersByTimeAsync(40_000);
    expect(video.muted).toBe(false);
  });
});

describe('page script: found by the last review before the release', () => {
  it('a cover left behind by the script it replaces is taken away at once, whether there is an ad or not', async () => {
    stubChrome();
    buildPage(false);
    const old = document.createElement('div');
    old.id = 'nobody-asked-overlay';
    document.getElementById('movie_player')?.append(old);
    await loadContentScript();
    expect(old.isConnected).toBe(false);
  });
  it('storage that fills up once the page is going: the ad is covered, and the page is not refreshed for ever', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, maxReloads: 5 } });
    buildPage(false);
    await loadContentScript();
    await vi.advanceTimersByTimeAsync(300);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    ad(true);
    await vi.advanceTimersByTimeAsync(20_000);
    ad(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect((chrome.data[KEYS.history] as { outcome: string; why?: string }[]).at(-1)).toMatchObject({ outcome: 'covered', why: 'no-storage', reloads: 0 });
  });
  it('...and once there is room again, the next ad is refreshed as usual', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 0 } });
    buildPage(false);
    await loadContentScript();
    await vi.advanceTimersByTimeAsync(300);
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    ad(false);
    await vi.advanceTimersByTimeAsync(1500);
    full.mockRestore();
    await vi.advanceTimersByTimeAsync(6000);
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(JSON.parse(sessionStorage.getItem(RUN_KEY) ?? '{}')).toMatchObject({ reloads: 1 });
    expect(chrome.data[KEYS.history]).toHaveLength(1);
  });
});

describe('page script: the lock around stat and history updates', () => {
  const stubLocks = (request: (name: string, run: () => Promise<void>, signal?: AbortSignal) => Promise<unknown>) => {
    const spy = vi.fn((name: string, options: { signal?: AbortSignal }, run: () => Promise<void>) => request(name, run, options.signal));
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: spy } });
    return spy;
  };
  afterEach(() => {
    delete (navigator as { locks?: unknown }).locks;
  });

  /** One covered ad from start to finish: one stats update and one history update. */
  const coveredAd = async (): Promise<void> => {
    buildPage(false);
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    ad(false);
    await vi.advanceTimersByTimeAsync(600);
  };
  const outcomes = (data: Record<string, unknown>): string[] =>
    ((data[KEYS.history] as { outcome: string }[] | undefined) ?? []).map((e) => e.outcome);
  const writesTo = (chrome: ReturnType<typeof stubChrome>, key: string): number =>
    chrome.set.mock.calls.filter(([items]) => key in items).length;

  // YouTube's page shares these locks, so a page (or another extension on it) could hold one for ever
  it('waits two seconds for a lock that is never let go, and then counts the ad without it', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    stubLocks((_name, _run, signal) => new Promise((_ok, no) => signal?.addEventListener('abort', () => no(new Error('gave up')))));
    await coveredAd();
    expect(outcomes(chrome.data)).toEqual([]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(outcomes(chrome.data)).toEqual(['covered']);
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 1 });
  });

  it('takes the lock, one per key, and does the update inside it', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    const request = stubLocks((_name, run) => run());
    await coveredAd();
    expect(request.mock.calls.map(([name]) => name).sort()).toEqual(['nobody-asked:history', 'nobody-asked:seen', 'nobody-asked:stats']);
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 1 });
    expect(outcomes(chrome.data)).toEqual(['covered']);
  });

  it('a lock request that is refused does not lose the update: it is done without the lock', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    const request = stubLocks(() => Promise.reject(new DOMException('refused', 'SecurityError')));
    await coveredAd();
    expect(request).toHaveBeenCalled();
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 1 });
    expect(outcomes(chrome.data)).toEqual(['covered']);
    expect(writesTo(chrome, KEYS.stats)).toBe(1);
    expect(writesTo(chrome, KEYS.history)).toBe(1);
  });

  it('...nor does a lock request that throws on the spot', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    stubLocks(() => {
      throw new DOMException('refused', 'SecurityError');
    });
    await coveredAd();
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 1 });
    expect(outcomes(chrome.data)).toEqual(['covered']);
  });

  it('an update that ran inside the lock is never run a second time, even if the lock then reports failure', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    stubLocks(async (_name, run) => {
      await run();
      throw new Error('lock went wrong after the work was done');
    });
    await coveredAd();
    expect(writesTo(chrome, KEYS.stats)).toBe(1);
    expect(writesTo(chrome, KEYS.history)).toBe(1);
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 1 });
    expect(outcomes(chrome.data)).toEqual(['covered']);
  });

  it('one failed update does not stop the next one', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    let first = true;
    stubLocks((_name, run) => {
      if (first) {
        first = false;
        return Promise.reject(new Error('once'));
      }
      return run();
    });
    await coveredAd();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    ad(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 2 });
    expect(outcomes(chrome.data)).toEqual(['covered', 'covered']);
  });
});
