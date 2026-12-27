// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// The real page script against a stand-in page and a stand-in chrome.storage, for two things the
// other page-script tests do not reach: an un-mute that had to wait for the video on a page that
// no longer ticks (switched off, or tab storage blocked), and the cross-tab lock around the stat
// and history updates.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYS } from '../src/core/storage';
import { clearedKey } from '../src/core/cleared';

type Changes = Record<string, { newValue?: unknown }>;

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


async function loadContentScript(): Promise<void> {
  delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
  vi.resetModules();
  await import('../src/content/index');
  await vi.advanceTimersByTimeAsync(400);
}

const ad = (on: boolean): void => void document.getElementById('movie_player')?.classList.toggle('ad-showing', on);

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


// Each script is taken down after its test: one left running would mute the next one's ad.
const heard: [EventTarget, string, EventListenerOrEventListenerObject, unknown][] = [];
const watchers: MutationObserver[] = [];
for (const target of [window, document] as EventTarget[]) {
  const add = target.addEventListener.bind(target);
  target.addEventListener = (type: string, fn: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => { heard.push([target, type, fn, options]); add(type, fn, options); };
}
const Watcher = MutationObserver;
globalThis.MutationObserver = window.MutationObserver = class extends Watcher { constructor(told: MutationCallback) { super(told); watchers.push(this); } };
const takeDown = (): void => {
  vi.clearAllTimers();
  for (const w of watchers.splice(0)) w.disconnect();
  for (const [target, type, fn, options] of heard.splice(0)) target.removeEventListener(type, fn, options as boolean);
};
afterEach(takeDown);

// Found by a reviewer after 0.16.0 came out: Settings can't share a lock with YouTube's page, so what was cleared came back
describe('page script: what you clear stays cleared', () => {
  const YESTERDAY = Date.now() - 86_400_000;
  const OLD_ADS = [{ at: YESTERDAY, kind: 'pre', outcome: 'cleared', reloads: 2, durationMs: 9000, adSeconds: 15, resumeDeltaSec: null }];
  const OLD_STATS = { dodged: 74, refreshes: 210, secondsDodged: 3187, longestFight: 23, gaveUp: 0, covered: 4, since: YESTERDAY };
  const covered = async (): Promise<void> => {
    buildPage(false);
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    ad(false);
    await vi.advanceTimersByTimeAsync(3000);
  };
  /** Press Clear or Reset right after the page has read `key`, before it writes. */
  const clearDuring = (chrome: ReturnType<typeof stubChrome>, key: string, empty: unknown): void => {
    const get = chrome.get.getMockImplementation() as (keys: string[]) => Promise<Record<string, unknown>>;
    let done = false;
    chrome.get.mockImplementation(async (keys: string[]) => {
      const got = structuredClone(await get(keys));
      if (keys.includes(key) && !done) {
        done = true;
        await new Promise((r) => setTimeout(r, 5));
        await chrome.set({ [key]: empty, [clearedKey(key)]: Date.now() });
      }
      return got;
    });
  };
  const ats = (chrome: ReturnType<typeof stubChrome>): number[] => (chrome.data[KEYS.history] as { at: number }[]).map((e) => e.at);

  it('history cleared while an ad is being saved', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.history]: OLD_ADS });
    clearDuring(chrome, KEYS.history, []);
    await covered();
    expect(ats(chrome)).not.toContain(YESTERDAY);
  });
  /** Every save waits its turn until let go, as when many tabs save at once. */
  const queued = (): (() => void) => {
    const turns: (() => void)[] = [];
    let wait = true;
    const request = async (_name: string, _options: unknown, save: () => Promise<void>): Promise<void> => {
      if (wait) await new Promise<void>((r) => turns.push(r));
      return save();
    };
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as object, { locks: { request } }));
    return () => { wait = false; turns.splice(0).forEach((r) => r()); };
  };
  const clearNow = (): Record<string, unknown> => ({ [KEYS.history]: [], [KEYS.stats]: null, [KEYS.historyCleared]: Date.now(), [KEYS.statsCleared]: Date.now() });
  it('an ad that was over before Clear was pressed, and saved only after it, stays out as well', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.history]: OLD_ADS, [KEYS.stats]: OLD_STATS });
    const go = queued();
    await covered();
    await chrome.set(clearNow());
    await vi.advanceTimersByTimeAsync(500);
    go();
    await vi.advanceTimersByTimeAsync(500);
    expect(ats(chrome)).toEqual([]);
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 0, since: null });
  });
  it('...also where numbers have been counted since the reset', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    const go = queued();
    await covered();
    const since = Date.now() + 100;
    await chrome.set({ [KEYS.stats]: { ...OLD_STATS, dodged: 0, covered: 1, since }, [KEYS.statsCleared]: Date.now() });
    await vi.advanceTimersByTimeAsync(500);
    go();
    await vi.advanceTimersByTimeAsync(500);
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 1, since });
  });
  it('an ad saved late carries the time it was over', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    const go = queued();
    await covered();
    const over = Date.now();
    await vi.advanceTimersByTimeAsync(1500);
    go();
    await vi.advanceTimersByTimeAsync(500);
    expect(ats(chrome)).toHaveLength(1);
    expect(ats(chrome)[0]).toBeLessThanOrEqual(over);
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 1, since: ats(chrome)[0] });
  });
  it('stats reset while an ad is being counted', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.stats]: OLD_STATS });
    clearDuring(chrome, KEYS.stats, null);
    await covered();
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 0, refreshes: 0 });
  });
  it('should any of it be back all the same, the next ad saved throws it out', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.history]: OLD_ADS, [KEYS.stats]: OLD_STATS, [KEYS.historyCleared]: YESTERDAY + 1000, [KEYS.statsCleared]: YESTERDAY + 1000 });
    await covered();
    expect(ats(chrome)).toHaveLength(1);
    expect(ats(chrome)).not.toContain(YESTERDAY);
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 0, covered: 1 });
  });
  it('cleared again while a note from a clock that was ahead is being thrown out', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.history]: OLD_ADS, [KEYS.historyCleared]: Date.now() + 3_600_000 });
    clearDuring(chrome, KEYS.history, []);
    await covered();
    expect(ats(chrome)).not.toContain(YESTERDAY);
    expect(chrome.data[KEYS.historyCleared]).toBeGreaterThan(0);
  });
  // Found in a real Firefox with two windows, 2026-12-27: its lock had never held, and one of two ads saved together was lost.
  // There the page's side may touch neither a function nor a promise of ours, unless it is handed over.
  it('in Firefox the lock is held until the saving is done, and a failed save lets go of it', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    class PagePromise<T> extends Promise<T> {}
    const page = window as unknown as { Promise: unknown };
    const before = page.Promise;
    const handedOver = new WeakSet<object>();
    vi.stubGlobal('exportFunction', <F extends (...args: never[]) => unknown>(f: F): F => { const g = ((...args: never[]) => f(...args)) as F; handedOver.add(g); return g; });
    // saving takes a moment, or a lock let go at once would look just as good
    const quick = chrome.set.getMockImplementation() as (items: Record<string, unknown>) => Promise<void>;
    chrome.set.mockImplementation(async (items: Record<string, unknown>) => { await new Promise((r) => setTimeout(r, 50)); await quick(items); });
    const told: string[] = [];
    const request = async (name: string, _options: unknown, save: () => unknown): Promise<void> => {
      if (!handedOver.has(save)) throw new Error('Permission denied to access property "then"');
      const held = save();
      if (!(held instanceof PagePromise)) throw new Error('Permission denied to access property "then"');
      await held;
      told.push(`${name} let go, ${(chrome.data[name.replace('nobody-asked:', '')] === undefined ? 'nothing saved' : 'saved')}`);
    };
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as object, { locks: { request } }));
    try {
      page.Promise = PagePromise;
      await covered();
      expect(ats(chrome)).toHaveLength(1); // once, not twice
      expect(told).toContain('nobody-asked:history let go, saved');
      expect(told).toContain('nobody-asked:stats let go, saved');
      told.length = 0;
      const { set } = chrome.api.storage.local;
      chrome.api.storage.local.set = vi.fn(() => Promise.reject(new Error('full')));
      ad(true);
      await vi.advanceTimersByTimeAsync(300);
      ad(false);
      await vi.advanceTimersByTimeAsync(3000);
      expect(told.filter((t) => t.includes('history'))).toHaveLength(1);
      chrome.api.storage.local.set = set;
    } finally {
      page.Promise = before;
    }
  });
  it('in Chrome too the lock is held until the saving is done', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    const quick = chrome.set.getMockImplementation() as (items: Record<string, unknown>) => Promise<void>;
    chrome.set.mockImplementation(async (items: Record<string, unknown>) => { await new Promise((r) => setTimeout(r, 50)); await quick(items); });
    let savedWhenLetGo: unknown = null;
    const request = async (name: string, _options: unknown, save: () => Promise<void>): Promise<void> => { await save(); if (name.endsWith(':history')) savedWhenLetGo = structuredClone(chrome.data[KEYS.history]); };
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as object, { locks: { request } }));
    await covered();
    expect(savedWhenLetGo).toHaveLength(1);
  });
  it('clearing one leaves the other alone, and with nothing ever cleared nothing goes', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.history]: OLD_ADS, [KEYS.stats]: OLD_STATS, [KEYS.historyCleared]: YESTERDAY + 1000 });
    await covered();
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 74, covered: 5 });
    takeDown();
    const never = stubChrome({ [KEYS.settings]: COVER, [KEYS.history]: OLD_ADS, [KEYS.stats]: OLD_STATS });
    await covered();
    expect(ats(never)).toContain(YESTERDAY);
  });
  it('a clock that was ahead when Clear was pressed never costs an ad saved later', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.history]: [], [KEYS.historyCleared]: Date.now() + 3_600_000, [KEYS.statsCleared]: Date.now() + 3_600_000 });
    await covered();
    expect(ats(chrome)).toHaveLength(1);
    vi.setSystemTime(Date.now() + 2 * 3_600_000); // the clock has passed that time now
    await vi.advanceTimersByTimeAsync(300);
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    ad(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(ats(chrome)).toHaveLength(2);
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 2 });
  });
  it.each(['x', null, {}, 'yesterday', Number.NaN, -1])('a damaged note about clearing (%j) clears nothing', async (note) => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.history]: OLD_ADS, [KEYS.historyCleared]: note });
    await covered();
    expect(ats(chrome)).toContain(YESTERDAY);
  });
});

describe('page script: "Let this one play" from the popup is for one tab', () => {
  const playing = async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    const video = buildPage(false);
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    return { chrome, video, tab: (chrome.data[KEYS.live] as { tab: number }).tab };
  };
  it('the tab it names lets its ad play', async () => {
    const { chrome, video, tab } = await playing();
    expect(video.muted).toBe(true);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab } });
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(false);
  });
  it.each([2, 0, undefined])('one meant for another (%s) changes nothing here', async (other) => {
    const { chrome, video } = await playing();
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: other } });
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(true);
  });
  const nextPage = async (random: number) => {
    const time = Date.now();
    takeDown(); // (sets the pretend clock back as well)
    vi.setSystemTime(time);
    vi.spyOn(Math, 'random').mockReturnValue(random);
    const video = buildPage(false);
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    return video;
  };
  it('a press on its way during the refresh still reaches the page that comes next', async () => {
    const { chrome, tab } = await playing();
    window.dispatchEvent(new Event('pagehide'));
    const video = await nextPage(0.5);
    expect((chrome.data[KEYS.live] as { tab: number }).tab).not.toBe(tab);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab } });
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(false);
  });
  it('...and soon after no longer does', async () => {
    const { chrome, tab } = await playing();
    window.dispatchEvent(new Event('pagehide'));
    const video = await nextPage(0.5);
    await vi.advanceTimersByTimeAsync(11_000);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab } });
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(true);
  });
  it('a duplicated tab copies the note but never answers for the first one', async () => {
    const { chrome, tab } = await playing(); // still open: nothing handed on
    const video = await nextPage(0.5);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab } });
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(true);
  });
  const other = (over: Record<string, unknown> = {}) => ({ phase: 'awaiting', reloads: 1, at: Date.now(), tab: 99, front: Date.now() + 5000, ...over });
  it('never writes over a window that was in front later: that one may be between two pages', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { chrome } = await playing();
    const theirs = other();
    await chrome.set({ [KEYS.live]: theirs });
    await vi.advanceTimersByTimeAsync(11_000); // two of its own turns to speak
    expect(chrome.data[KEYS.live]).toEqual(theirs);
    await chrome.set({ [KEYS.live]: other({ phase: 'idle' }) }); // that one is done
    await vi.advanceTimersByTimeAsync(5000);
    expect(chrome.data[KEYS.live]).toMatchObject({ tab: 1, phase: 'covering' });
  });
  it('one that fell silent does not keep it quiet for ever', async () => {
    const { chrome } = await playing();
    await chrome.set({ [KEYS.live]: other() });
    await vi.advanceTimersByTimeAsync(26_000);
    expect(chrome.data[KEYS.live]).toMatchObject({ tab: 1 });
  });
  it('coming to the front, it says so at once', async () => {
    const { chrome } = await playing();
    await chrome.set({ [KEYS.live]: other({ front: Date.now() + 100 }) });
    await vi.advanceTimersByTimeAsync(300);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(10);
    expect(chrome.data[KEYS.live]).toMatchObject({ tab: 1 });
  });
  const hide = (hidden: boolean): void => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  };
  afterEach(() => { delete (document as { hidden?: boolean }).hidden; });
  it('no longer looked at, it says so, and speaks up again when it is', async () => {
    const { chrome } = await playing();
    hide(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'idle', tab: 1 });
    hide(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'covering', tab: 1 });
  });
  it('...but never for another tab', async () => {
    const { chrome } = await playing();
    const theirs = other();
    await chrome.set({ [KEYS.live]: theirs });
    hide(true);
    window.dispatchEvent(new Event('pagehide'));
    expect(chrome.data[KEYS.live]).toEqual(theirs);
  });
  it('left for another site, it says so', async () => {
    const { chrome } = await playing();
    window.dispatchEvent(new Event('pagehide'));
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'idle', tab: 1 });
  });
  it('while it refreshes itself it keeps its word: the popup may be open over it', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 1000 } });
    buildPage(false);
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'awaiting' });
    window.dispatchEvent(new Event('pagehide'));
    hide(true); // browsers say this too, on the way out
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'awaiting' });
  });
  it('an ad that is over is over, also when the window comes to the front at that moment', async () => {
    const { chrome } = await playing();
    document.querySelector('.ad-showing')?.classList.remove('ad-showing');
    hide(true);
    await vi.advanceTimersByTimeAsync(3000);
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(3000);
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'idle' });
  });
  it.each([Date.now() + 3_600_000 * 24 * 365, 1.5, 'x', -4, 1234567890123456, 5])('a time in the note that cannot be right (%s) is not passed on', async (front) => {
    sessionStorage.setItem('nobody-asked:tab', JSON.stringify({ id: 0, front }));
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { chrome } = await playing();
    expect(chrome.data[KEYS.live]).toMatchObject({ front: 0 });
  });
  it('when it was last in front stays through a refresh; opened in front, it counts from there', async () => {
    const earlier = Date.now() - 60_000;
    sessionStorage.setItem('nobody-asked:tab', JSON.stringify({ id: 0, front: earlier }));
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { chrome } = await playing();
    expect(chrome.data[KEYS.live]).toMatchObject({ front: earlier });
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    window.dispatchEvent(new Event('pagehide'));
    await nextPage(0.5);
    expect((chrome.data[KEYS.live] as { front: number }).front).toBeGreaterThan(earlier);
  });
  it('a window already in front of this one is heard from the first moment', async () => {
    const theirs = other();
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.live]: theirs });
    buildPage(false);
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(chrome.data[KEYS.live]).toEqual(theirs);
  });
  it.each([[7, false], [8, true]])('a press left waiting for tab %s, with this page the one after tab 7: still muted %s', async (to, muted) => {
    stubChrome({ [KEYS.settings]: COVER, [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: to } });
    sessionStorage.setItem('nobody-asked:tab', '{"id":7}');
    sessionStorage.setItem('nobody-asked:run:v1', JSON.stringify({ videoId: 'dQw4w9WgXcQ', phase: 'awaiting', kind: 'mid', reloads: 1, episodeStart: Date.now() - 4000, lastGoodTime: 100, resumeTarget: 100, refreshAt: 0, awaitingSince: Date.now() - 2000 }));
    const video = buildPage(false);
    ad(true);
    await loadContentScript();
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.muted).toBe(muted);
  });
  it('switched off just as the popup asks: the ad is still reported as over', async () => {
    const { chrome } = await playing();
    await chrome.set({ [KEYS.settings]: { ...COVER, enabled: false } });
    await chrome.set({ [KEYS.ping]: Date.now() });
    await vi.advanceTimersByTimeAsync(600);
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'idle' });
  });
  const quiet = async (initial: Record<string, unknown> = {}) => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, ...initial });
    buildPage(false);
    await loadContentScript();
    chrome.set.mockClear();
    return chrome;
  };
  it('with no ad on, it says so when the popup asks, and only then', async () => {
    const chrome = await quiet();
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(6000);
    expect(chrome.set).not.toHaveBeenCalled();
    await chrome.set({ [KEYS.ping]: Date.now() });
    await vi.advanceTimersByTimeAsync(10);
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'idle', tab: 1, front: expect.any(Number) as number });
  });
  it('...but not over a window in front of it with an ad on', async () => {
    const theirs = other();
    const chrome = await quiet({ [KEYS.live]: theirs });
    await chrome.set({ [KEYS.ping]: Date.now() });
    await vi.advanceTimersByTimeAsync(10);
    expect(chrome.data[KEYS.live]).toEqual(theirs);
  });
  it('keeps count of being in front, also where nothing tells it so: a click into the live chat', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { chrome } = await playing();
    await vi.advanceTimersByTimeAsync(20_000);
    focus.mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(5000);
    focus.mockReturnValue(false);
    const left = Date.now();
    await vi.advanceTimersByTimeAsync(8000);
    const { front } = chrome.data[KEYS.live] as { front: number };
    expect(front).toBeGreaterThan(left - 600);
    expect(front).toBeLessThanOrEqual(left);
  });
  it('a new tab counts as in front from when it was opened, not from when it had loaded', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const opened = Date.now() - 2500;
    vi.spyOn(performance, 'timeOrigin', 'get').mockReturnValue(opened + 0.4);
    const { chrome } = await playing();
    expect(chrome.data[KEYS.live]).toMatchObject({ front: opened });
  });
  it('being in front is handed on to the page after a refresh, and the number only once', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { chrome } = await playing();
    await vi.advanceTimersByTimeAsync(5000);
    focus.mockReturnValue(false);
    const left = Date.now();
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(1500);
    await nextPage(0.5);
    const { front } = chrome.data[KEYS.live] as { front: number };
    expect(front).toBeGreaterThan(left - 600);
    expect(front).toBeLessThanOrEqual(left);
    expect(JSON.parse(sessionStorage.getItem('nobody-asked:tab') ?? '{}')).toMatchObject({ id: 0 }); // a copy of this tab gets none
  });
  it.each(['focus', 'visibilitychange'])('%s puts it in front at once', async (type) => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { chrome } = await playing();
    await vi.advanceTimersByTimeAsync(9000);
    window.dispatchEvent(new Event(type));
    expect(chrome.data[KEYS.live]).toMatchObject({ front: Date.now() });
  });
  it('says what is going on before it says that it is there', async () => {
    const { chrome } = await playing();
    chrome.set.mockClear();
    await chrome.set({ [KEYS.ping]: Date.now() });
    expect(chrome.set.mock.calls.slice(1).map(([items]) => Object.keys(items)[0])).toEqual([KEYS.live, KEYS.ping]);
  });
  it('asked whether anybody is there, it says again what it is doing', async () => {
    const { chrome } = await playing();
    delete chrome.data[KEYS.live];
    await chrome.set({ [KEYS.ping]: Date.now() });
    await vi.advanceTimersByTimeAsync(10);
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'covering' });
  });
});

