// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// What the page script does with what its parts tell it: the lines that join them. Each test here fails when its line is taken out.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYS } from '../src/core/storage';

type Changes = Record<string, { newValue?: unknown }>;

/** chrome.storage.local with change events, as the content script sees it. */
function stubChrome(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const listeners = new Set<(changes: Changes, area: string) => void>();
  const set = (items: Record<string, unknown>): Promise<void> => {
    const changes: Changes = {};
    for (const [k, v] of Object.entries(items)) {
      data[k] = v;
      changes[k] = { newValue: v };
    }
    for (const l of listeners) l(changes, 'local');
    return Promise.resolve();
  };
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: (keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
        set,
      },
      onChanged: {
        addListener: (f: (c: Changes, a: string) => void) => listeners.add(f),
        removeListener: (f: (c: Changes, a: string) => void) => listeners.delete(f),
      },
    },
  });
  return { data, set };
}

let video: HTMLVideoElement;
let player: HTMLElement;

/** A minimal YouTube page: #movie_player with a playing video. */
function buildPage(): void {
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  player = document.getElementById('movie_player') as HTMLElement;
  video = player.querySelector('video') as HTMLVideoElement;
  let muted = false;
  Object.defineProperties(video, {
    currentTime: { value: 100, writable: true, configurable: true },
    duration: { value: 600, writable: true, configurable: true },
    paused: { value: false, writable: true, configurable: true },
    seeking: { value: false, writable: true, configurable: true },
    muted: { get: () => muted, set: (v: boolean) => void (muted = v), configurable: true },
  });
}

async function slowDown(): Promise<void> {
  // the default setting draws one of none, 0.5, 1 or 2 s at random: 0.5 picks 1 s
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
}

/**
 * Most tests act inside the pause before a reload. The extension ships with none, so unless a test
 * asks for the real timing, one is set here.
 */
async function loadContentScript(realTiming = false): Promise<void> {
  delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
  sessionStorage.clear();
  vi.resetModules();
  if (!realTiming) await slowDown();
  await import('../src/content/index');
  await vi.advanceTimersByTimeAsync(400); // settings load, then a couple of ticks
}

const ad = (on: boolean): void => {
  // the one <video> has the ad's length during an ad, unless a test has set another
  const v = player.querySelector('video') as { duration: number } | null;
  if (v !== null && v.duration === (on ? 600 : 15)) v.duration = on ? 15 : 600;
  player.classList.toggle('ad-showing', on);
};

/** A playing video's position moves with the clock (the fake one stands still unless a test asks for this). */
function advancingTime(): void {
  const t0 = Date.now();
  Object.defineProperty(video, 'currentTime', { get: () => 100 + (Date.now() - t0) / 1000, configurable: true });
}
const coverShowing = (): boolean =>
  document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.wrap')?.className.includes('cover on') ?? false;

// Every player port listens on the shared test document; in the extension there is one per page. Take each
// listener off again after its test, so an earlier test's port cannot act on a later test's video.
const listening: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
const realAdd = document.addEventListener.bind(document);
document.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
  listening.push([type, fn, opts]);
  realAdd(type, fn, opts);
}) as typeof document.addEventListener;
afterEach(() => {
  for (const [type, fn, opts] of listening.splice(0)) document.removeEventListener(type, fn, opts);
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0); // the wait before a refresh is drawn at random: 0 is "no wait"
  buildPage();
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});
afterEach(() => {
  ad(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});



/** The page our own refresh loaded: one refresh behind it, the video due back at 1:40, no ad on it. */
async function loadAfterRefresh(kind: 'pre' | 'mid' = 'mid'): Promise<void> {
  delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
  sessionStorage.clear();
  vi.resetModules();
  sessionStorage.setItem('nobody-asked:mute:v1', JSON.stringify({ before: false, at: Date.now() - 1000, since: Date.now() - 4000 }));
  sessionStorage.setItem('nobody-asked:run:v1', JSON.stringify({ videoId: 'dQw4w9WgXcQ', phase: 'awaiting', kind, reloads: 1, episodeStart: Date.now() - 4000, lastGoodTime: 100, resumeTarget: 100, refreshAt: 0, awaitingSince: Date.now() - 1000, mainDuration: 600 }));
  video.muted = true;
  advancingTime();
  await import('../src/content/index');
}

describe('what the page script does with what its parts tell it', () => {
  const sentBy = (debug: ReturnType<typeof vi.spyOn>): unknown[] => debug.mock.calls.map((c: unknown[]) => c[1]);

  it('with the video in a picture-in-picture window, the ad is covered and not refreshed, and the log says why', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    Object.defineProperty(document, 'pictureInPictureElement', { value: video, configurable: true });
    try {
      const chrome = stubChrome();
      await loadContentScript();
      ad(true);
      await vi.advanceTimersByTimeAsync(8000);
      expect(sentBy(debug)).not.toContain('refresh');
      expect(video.muted).toBe(true);
      expect(coverShowing()).toBe(true);
      ad(false);
      await vi.advanceTimersByTimeAsync(300);
      expect(chrome.data[KEYS.history]).toMatchObject([{ outcome: 'covered', why: 'small-window' }]);
    } finally {
      Object.defineProperty(document, 'pictureInPictureElement', { value: null, configurable: true });
    }
  });

  it('the same ad back after "dodged", then let play: the dodge is taken off the count again', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 2000 } });
    await loadAfterRefresh();
    await vi.advanceTimersByTimeAsync(6000);
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 1 });
    ad(true); // the same ad, back
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: (chrome.data[KEYS.live] as { tab?: number } | undefined)?.tab } });
    await vi.advanceTimersByTimeAsync(600);
    const rows = chrome.data[KEYS.history] as { outcome: string; again?: boolean }[];
    expect(rows.map((r) => [r.outcome, r.again === true])).toEqual([['cleared', false], ['let-it-play', true]]);
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 0 });
  });

  it('after a dodge the address is moved on to where the video now is, so a reload by hand does not go back', async () => {
    try {
      history.replaceState(null, '', '/watch?v=dQw4w9WgXcQ&t=100s');
      const chrome = stubChrome();
      await loadAfterRefresh();
      await vi.advanceTimersByTimeAsync(90_000);
      expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 1 });
      const t = Number.parseFloat(new URL(location.href).searchParams.get('t') ?? '');
      expect(t).toBeGreaterThanOrEqual(160); // a minute and a half on: a reload by hand lands past 2:40, not back at 1:40
    } finally {
      history.replaceState(null, '', '/watch?v=dQw4w9WgXcQ');
    }
  });

  for (const sound of [false, true]) {
    it(`the chirp after a dodge ${sound ? 'plays when it is switched on' : 'stays silent when it is switched off'}`, async () => {
      let made = 0;
      class FakeCtx {
        currentTime = 0;
        destination = {};
        constructor() { made++; }
        createOscillator() { return { type: '', frequency: { value: 0 }, connect() {}, start() {}, stop() {} }; }
        createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
      }
      vi.stubGlobal('AudioContext', FakeCtx);
      const chrome = stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 0, sound } });
      await loadAfterRefresh();
      await vi.advanceTimersByTimeAsync(6000);
      expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 1 });
      expect(made).toBe(sound ? 1 : 0);
    });
  }
  it('switched on while an ad is already playing: muted and covered, and really without a reload', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const chrome = stubChrome({ [KEYS.settings]: { enabled: false, packChoice: 'mild', sound: false } });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    await chrome.set({ [KEYS.settings]: { enabled: true, packChoice: 'mild', sound: false } });
    await vi.advanceTimersByTimeAsync(3000);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    await vi.advanceTimersByTimeAsync(8000);
    expect(sentBy(debug)).not.toContain('refresh');
  });
});
