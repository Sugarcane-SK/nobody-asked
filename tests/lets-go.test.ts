// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// When something goes wrong underneath, the viewer is let go: no cover left up, no sound left off, no empty page
// (from a check against ordinary engineering practice, 26 December 2026).

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HOST_ID } from '../src/content/overlay';
import { KEYS } from '../src/core/storage';
import { mountOptions } from '../src/options/page';
import { mountPopup } from '../src/popup/page';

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

const covered = (): boolean => document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.wrap')?.className.includes('on') ?? false;
const ad = (on: boolean): void => {
  player.classList.toggle('ad-showing', on);
  Object.defineProperty(video, 'duration', { value: on ? 30 : 600, writable: true, configurable: true });
};
const start = async (settings: unknown): Promise<ReturnType<typeof stubChrome>> => {
  const chrome = stubChrome({ [KEYS.settings]: settings });
  await import('../src/content/index');
  await vi.advanceTimersByTimeAsync(500);
  return chrome;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  sessionStorage.clear();
  delete (window as unknown as Record<string, unknown>)['__nobodyAsked'];
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  buildPage();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('checks that keep failing during an ad lift the cover and give the sound back, and it carries on once they work', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await start({ mode: 'cover' });
  ad(true);
  await vi.advanceTimersByTimeAsync(600);
  expect([covered(), video.muted]).toEqual([true, true]);

  Object.defineProperty(player, 'classList', { get: () => { throw new Error('the page changed'); }, configurable: true });
  await vi.advanceTimersByTimeAsync(1000);
  expect([covered(), video.muted]).toEqual([true, true]); // one bad second is not a reason to let the ad through
  await vi.advanceTimersByTimeAsync(4000);
  expect([covered(), video.muted]).toEqual([false, false]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect([covered(), video.muted]).toEqual([false, false]);
  expect(warn.mock.calls.length).toBeLessThanOrEqual(25);

  delete (player as unknown as Record<string, unknown>)['classList'];
  ad(false);
  await vi.advanceTimersByTimeAsync(3000);
  ad(true);
  await vi.advanceTimersByTimeAsync(600);
  expect([covered(), video.muted]).toEqual([true, true]);
});

const breakPage = (): void => void Object.defineProperty(player, 'classList', { get: () => { throw new Error('the page changed'); }, configurable: true });
const mendPage = (): void => void delete (player as unknown as Record<string, unknown>)['classList'];

it('it is the time that counts, not the number of checks: a busy moment does not let an ad through', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await start({ mode: 'cover' });
  ad(true);
  await vi.advanceTimersByTimeAsync(600);
  breakPage();
  for (let i = 0; i < 60; i++) video.dispatchEvent(new Event('seeking'));
  expect([covered(), video.muted]).toEqual([true, true]);
});

it('checks that work again while the ad is still on put the cover back', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await start({ mode: 'cover' });
  ad(true);
  await vi.advanceTimersByTimeAsync(600);
  breakPage();
  await vi.advanceTimersByTimeAsync(5000);
  expect([covered(), video.muted]).toEqual([false, false]);
  mendPage();
  await vi.advanceTimersByTimeAsync(400);
  expect([covered(), video.muted]).toEqual([true, true]);
});

it('a Skip button that cannot be looked up does not cost a working cover', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await start({ mode: 'cover' });
  ad(true);
  await vi.advanceTimersByTimeAsync(600);
  const find = player.querySelectorAll.bind(player);
  const one = player.querySelector.bind(player);
  const no = (s: string): void => { if (/skip/i.test(s)) throw new Error('no such thing'); };
  Object.assign(player, { querySelectorAll: (s: string) => (no(s), find(s)), querySelector: (s: string) => (no(s), one(s)) });
  expect(() => player.querySelector('.ytp-skip-ad-button')).toThrow();
  await vi.advanceTimersByTimeAsync(6000);
  expect([covered(), video.muted]).toEqual([true, true]);
});

it('a page brought back with the Back button knows that "let the next ad play" was used elsewhere', async () => {
  const chrome = await start({ mode: 'cover' });
  await chrome.set({ [KEYS.skipNext]: Date.now() });
  chrome.data[KEYS.skipNext] = false;
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  await vi.advanceTimersByTimeAsync(300);
  ad(true);
  await vi.advanceTimersByTimeAsync(600);
  expect([covered(), video.muted]).toEqual([true, true]);
});

it('a page brought back with the Back button reads the settings again', async () => {
  const chrome = await start({});
  chrome.data[KEYS.settings] = { enabled: false }; // switched off elsewhere: a page that was put away hears nothing
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  await vi.advanceTimersByTimeAsync(300);
  ad(true);
  await vi.advanceTimersByTimeAsync(600);
  expect([covered(), video.muted]).toEqual([false, false]);
});

it.each([
  ['popup', mountPopup as unknown as (d: Document, x: unknown) => Promise<unknown>, "It can't read your settings. Close this and open it again."],
  ['Settings', mountOptions as unknown as (d: Document, x: unknown) => Promise<unknown>, "It can't read your settings. Refresh this page and it'll have another go."],
])('%s: storage that cannot be read gets a sentence, not an empty page', async (_name, mount, words) => {
  document.body.innerHTML = '<main id="app">Loading...</main>';
  await mount(document, { store: { get: () => Promise.reject(new Error('no storage')) } });
  expect(document.getElementById('app')?.textContent).toBe(words);
});
