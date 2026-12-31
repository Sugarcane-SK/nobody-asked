// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// The same faults as in fixes-0174.test.ts, where they are the page script's or the cover's. The tests of a fault failed on 0.17.3.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import { DEFAULT_PACK } from '../src/core/roasts';
import { createSkipDesk, HELD_MS, parseSkipRequest, type SkipRequest } from '../src/core/skip-desk';
import { freshState, serializeState } from '../src/core/state-machine';
import { KEYS, memoryStore } from '../src/core/storage';

type Changes = Record<string, { newValue?: unknown }>;
const ID = 'dQw4w9WgXcQ';
let video: HTMLVideoElement;
let player: HTMLElement;
let data: Record<string, unknown>;

const buildPage = (): void => {
  document.body.innerHTML = '<div id="movie_player" tabindex="-1"><button id="own">Mute</button><video></video></div>';
  player = document.getElementById('movie_player') as HTMLElement;
  video = player.querySelector('video') as HTMLVideoElement;
  let muted = false;
  Object.defineProperties(player, { offsetWidth: { value: 800, configurable: true } });
  Object.defineProperties(video, {
    currentTime: { value: 100, writable: true, configurable: true },
    duration: { value: 600, writable: true, configurable: true },
    paused: { value: false, writable: true, configurable: true },
    seeking: { value: false, writable: true, configurable: true },
    muted: { get: () => muted, set: (v: boolean) => { muted = v; video.dispatchEvent(new Event('volumechange')); }, configurable: true },
  });
  video.play = () => { (video as { paused: boolean }).paused = false; return Promise.resolve(); };
};
const load = async (saved: Record<string, unknown> = {}): Promise<void> => {
  data = { ...saved };
  const listeners = new Set<(c: Changes, a: string) => void>();
  const set = (items: Record<string, unknown>): Promise<void> => {
    Object.assign(data, items);
    for (const l of listeners) l(Object.fromEntries(Object.entries(items).map(([k, newValue]) => [k, { newValue }])), 'local');
    return Promise.resolve();
  };
  const get = (keys: readonly string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])));
  const desk = createSkipDesk({ get, set });
  vi.stubGlobal('chrome', { runtime: { sendMessage: (r: SkipRequest) => desk(r) }, storage: { local: { get, set }, onChanged: { addListener: (f: never) => listeners.add(f), removeListener: (f: never) => listeners.delete(f) } } });
  delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
  vi.resetModules();
  await import('../src/content/index');
  await vi.advanceTimersByTimeAsync(400);
};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const ad = (on: boolean): void => {
  (video as { duration: number }).duration = on ? 15 : 600;
  video.currentTime = on ? 1 : 100;
  player.classList.toggle('ad-showing', on);
};
const root = (): ShadowRoot => document.getElementById(HOST_ID)?.shadowRoot as ShadowRoot;
const history = (): Record<string, unknown>[] => (data[KEYS.history] ?? []) as Record<string, unknown>[];
/** As the page before left it: refreshed twice, and this page is the second refresh landing. */
const refreshedTwice = (over = {}): void => sessionStorage.setItem('nobody-asked:run:v1', serializeState({ ...freshState(ID), phase: 'awaiting', kind: 'mid', reloads: 2, lastGoodTime: 100, mainDuration: 600, resumeTarget: 100, episodeStart: Date.now() - 9000, awaitingSince: Date.now() - 1000, waitMs: 3500, ...over }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  sessionStorage.clear();
  buildPage();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('after a refresh', () => {
  it('nothing is heard until it is known whether the ad is back, and the video has its sound at once', async () => {
    refreshedTwice();
    (video as { paused: boolean }).paused = true; // still loading
    video.currentTime = 0;
    await load();
    expect(video.muted).toBe(true);
    video.muted = false; // as YouTube does while it starts
    expect(video.muted).toBe(true);
    (video as { paused: boolean }).paused = false;
    video.currentTime = 100;
    await wait(200);
    expect(video.muted).toBe(false);
    video.muted = true; // from here on it is the viewer's
    await wait(1000);
    expect(video.muted).toBe(true);
  });
  it('in a background tab, where the timers are held back, the first sign of the video moving gives it its sound', async () => {
    refreshedTwice({ kind: 'pre', resumeTarget: null, lastGoodTime: 0 });
    (video as { paused: boolean }).paused = true;
    video.currentTime = 0;
    await load();
    expect(video.muted).toBe(true);
    (video as { paused: boolean }).paused = false;
    video.dispatchEvent(new Event('playing')); // still at 0:00
    expect(video.muted).toBe(true);
    video.currentTime = 0.2;
    video.dispatchEvent(new Event('timeupdate')); // no timer has run in between
    expect(video.muted).toBe(false);
  });
  // Found by the check of every two situations in a real Firefox, on a stream that starts from its own beginning
  it('a video that starts somewhere else than it should is heard too', async () => {
    refreshedTwice({ resumeTarget: 100 });
    video.currentTime = 0.3;
    Object.defineProperty(video, 'duration', { value: Infinity, configurable: true });
    Object.defineProperty(video, 'currentTime', { get: () => 0.3, set: () => {}, configurable: true }); // and won't be moved
    await load();
    await wait(300);
    expect(video.muted).toBe(false);
  });
  it('a viewer who had it muted keeps it so', async () => {
    refreshedTwice();
    sessionStorage.setItem('nobody-asked:mute:v1', JSON.stringify({ before: true, at: Date.now(), since: Date.now() }));
    await load();
    await wait(300);
    expect(video.muted).toBe(true);
  });
  it('a video that never starts gets its sound back all the same', async () => {
    refreshedTwice();
    (video as { paused: boolean }).paused = true;
    video.play = () => Promise.resolve();
    video.currentTime = 0;
    await load();
    expect(video.muted).toBe(true);
    await wait(31_000);
    expect(video.muted).toBe(false);
  });
});

describe('the log', () => {
  it('an ad cut short keeps the wait it had', async () => {
    refreshedTwice({ phase: 'dodging', landed: true });
    sessionStorage.setItem('nobody-asked:tab', JSON.stringify({ id: 7, front: 0 }));
    await load();
    await wait(300);
    expect(history()).toEqual([expect.objectContaining({ outcome: 'left', reloads: 2, waitMs: 3500 })]);
  });
  it('a copy of the tab leaves that to the tab it was copied from', async () => {
    refreshedTwice({ phase: 'dodging', landed: true });
    sessionStorage.setItem('nobody-asked:tab', JSON.stringify({ id: 0, front: 0 }));
    await load();
    await wait(300);
    expect(history()).toEqual([]);
    expect(data[KEYS.stats]).toBeUndefined();
  });
});

describe('the cover', () => {
  const press = (key: string, more = {}): void => void root().querySelector('button')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, ...more }));
  it('K starts a paused ad, also with the keyboard on our own button', async () => {
    await load();
    ad(true);
    await wait(600);
    (video as { paused: boolean }).paused = true;
    press('k');
    expect(video.paused).toBe(true); // it doesn't say so yet
    await wait(6000);
    expect(root().querySelector('.meta')?.textContent).toContain('Press K');
    press('k', { ctrlKey: true });
    expect(video.paused).toBe(true);
    press('K');
    expect(video.paused).toBe(false);
  });
  it('comes first in the player, so Tab reaches its button before the ones under it', async () => {
    await load();
    ad(true);
    await wait(200);
    expect(player.firstElementChild?.id).toBe(HOST_ID);
  });
  it('nothing pulses where nothing is being done, and nowhere for longer than five seconds', () => {
    const cover = createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay() {} });
    const state = () => root().querySelector('.card')?.getAttribute('data-state');
    cover.spotted(0, 'pre', true, 'mode');
    expect(state()).toBe('off');
    cover.spotted(0, 'pre');
    expect(state()).toBe('busy');
    cover.held(true);
    expect(state()).toBe('off');
    const css = root().querySelector('style')?.textContent ?? '';
    expect(css).not.toContain('infinite');
    expect(css).toMatch(/animation: pulse 1\.2s ease-in-out 4;/);
  });
  it('a very long line is marked, for the smallest players', () => {
    const say = (line: string) => {
      const cover = createOverlay({ doc: document, pack: { ...DEFAULT_PACK, spotted: [{ from: 0, lines: [line] }] }, onLetItPlay() {} });
      cover.spotted(0, 'pre', true, 'mode');
      return root().querySelector('.card')?.hasAttribute('data-long');
    };
    expect([say('Nobody asked.'), say('x'.repeat(120))]).toEqual([false, true]);
  });
});

describe('a press of "Let the next ad play" that a page took along when it went', () => {
  const NOW = 1_800_000_000_000;
  const desk = () => {
    const store = memoryStore({ [KEYS.skipNext]: NOW });
    const due: { fn: () => void; ms: number }[] = [];
    return { store, due, ask: createSkipDesk(store, () => NOW + 1000, (fn, ms) => due.push({ fn, ms })) };
  };
  const after = async (d: ReturnType<typeof desk>) => { d.due.forEach(({ fn }) => fn()); await vi.advanceTimersByTimeAsync(10); return d.store.data[KEYS.skipNext]; };
  it('is put back when nothing more is heard of it', async () => {
    const d = desk();
    await d.ask({ skip: 'take' });
    expect(d.due.map((x) => x.ms)).toEqual([HELD_MS]);
    expect(await after(d)).toBe(NOW);
  });
  it('and not when it was used, given back, or undone', async () => {
    const used = desk();
    await used.ask({ skip: 'take' });
    await used.ask({ skip: 'used', at: NOW });
    expect(await after(used)).toBe(false);
    const undone = desk();
    await undone.ask({ skip: 'take' });
    await undone.store.set({ [KEYS.skipNext]: 'undone' });
    expect(await after(undone)).toBe('undone');
  });
  it('only a request with a time in it counts', () => {
    expect(parseSkipRequest({ skip: 'used' })).toBeNull();
    expect(parseSkipRequest({ skip: 'used', at: 5 })).toEqual({ skip: 'used', at: 5 });
  });
});
