// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// Ads in Incognito and private windows are dodged like any other, but leave nothing behind.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings } from '../src/core/settings';
import { KEYS } from '../src/core/storage';

type Changes = Record<string, { newValue?: unknown }>;

function stubChrome(opts: { private: boolean; firefox?: boolean; settings?: Record<string, unknown> }) {
  const data: Record<string, unknown> = { [KEYS.settings]: { ...DEFAULT_SETTINGS, mode: 'cover', ...opts.settings } };
  const written: string[] = [];
  const listeners = new Set<(changes: Changes, area: string) => void>();
  vi.stubGlobal('chrome', {
    extension: { inIncognitoContext: opts.private },
    runtime: { getURL: () => (opts.firefox === true ? 'moz-extension://abc/' : 'chrome-extension://abc/') },
    storage: {
      local: {
        get: (keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
        set: (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) {
            data[k] = v;
            written.push(k);
          }
          return Promise.resolve();
        },
      },
      onChanged: {
        addListener: (f: (c: Changes, a: string) => void) => listeners.add(f),
        removeListener: (f: (c: Changes, a: string) => void) => listeners.delete(f),
      },
    },
  });
  return { data, written };
}

let video: HTMLVideoElement;
let player: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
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
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});
afterEach(() => {
  player.classList.remove('ad-showing');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** One whole ad, covered from start to finish, so there is something to count. */
async function oneAd(): Promise<void> {
  delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
  sessionStorage.clear();
  vi.resetModules();
  await import('../src/content/index');
  await vi.advanceTimersByTimeAsync(400);
  player.classList.add('ad-showing');
  await vi.advanceTimersByTimeAsync(600);
  expect(video.muted).toBe(true); // dealt with, whatever is or is not counted
  player.classList.remove('ad-showing');
  await vi.advanceTimersByTimeAsync(3000);
  expect(video.muted).toBe(false);
}

const recorded = (written: string[]): string[] => [...new Set(written)].filter((k) => [KEYS.stats, KEYS.history, KEYS.live, KEYS.seen].includes(k as typeof KEYS.stats));

// Until 0.16.3 Chrome had a setting to count them. The owner, 27 December 2026: one switch keeps it simple.
describe('counting private windows is not a setting', () => {
  it('and one saved by an older version is forgotten', () => {
    expect(DEFAULT_SETTINGS).not.toHaveProperty('countPrivate');
    expect(parseSettings({ enabled: true, countPrivate: true })).not.toHaveProperty('countPrivate');
  });
});

describe('what an ad leaves behind', () => {
  it('a normal window: counted and logged, as before', async () => {
    const chrome = stubChrome({ private: false });
    await oneAd();
    expect(recorded(chrome.written).sort()).toEqual([KEYS.history, KEYS.live, KEYS.seen, KEYS.stats].sort());
  });

  it('a private window: the ad is dealt with and nothing is counted or logged', async () => {
    const chrome = stubChrome({ private: true });
    await oneAd();
    expect(recorded(chrome.written)).toEqual([]);
  });

  it('a private window where an older version was told to count: nothing either', async () => {
    const chrome = stubChrome({ private: true, settings: { countPrivate: true } });
    await oneAd();
    expect(recorded(chrome.written)).toEqual([]);
  });

  it('a Firefox private window: the same', async () => {
    const chrome = stubChrome({ private: true, firefox: true, settings: { countPrivate: true } });
    await oneAd();
    expect(recorded(chrome.written)).toEqual([]);
  });
});
