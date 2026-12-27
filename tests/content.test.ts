// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// End-to-end wiring of the page script: the real content script, running against a stand-in page
// and a stand-in chrome.storage. It covers what unit tests of the parts cannot: that messages from
// the popup actually reach the engine.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSkipDesk, type SkipRequest } from '../src/core/skip-desk';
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
  const get = (keys: readonly string[]): Promise<Record<string, unknown>> => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])));
  const desk = createSkipDesk({ get, set }); // the background script's part
  vi.stubGlobal('chrome', {
    runtime: { sendMessage: (request: SkipRequest) => desk(request) },
    storage: {
      local: { get, set },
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
/** The page our refresh asked for: the old one is gone with its timers, a new one loads, with no ad on it. */
async function newPageArrives(stuck = false): Promise<void> {
  vi.clearAllTimers();
  delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
  vi.resetModules();
  buildPage();
  let from = 100;
  let since = Date.now();
  Object.defineProperty(video, 'currentTime', { get: () => from + (Date.now() - since) / 1000, set: (v: number) => { from = v; since = Date.now(); }, configurable: true });
  if (stuck) Object.defineProperties(video, { paused: { value: true, configurable: true }, currentTime: { value: 0, writable: true, configurable: true } });
  await import('../src/content/index');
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

describe('page script: popup messages reach the engine', () => {
  it('mutes and covers an ad by default', async () => {
    stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
  });

  it('"let the next ad play", armed while the page is open, skips exactly that ad and puts the flag away', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    await chrome.set({ [KEYS.skipNext]: Date.now() }); // the popup clicks the button

    ad(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
    expect(chrome.data[KEYS.skipNext]).toBe(false);
    expect((chrome.data[KEYS.history] as { outcome: string }[]).map((e) => e.outcome)).toEqual(['skipped']);

    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    ad(true); // the next one is dodged again
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
  });

  it('honours a flag that was armed before the page loaded', async () => {
    const chrome = stubChrome({ [KEYS.skipNext]: Date.now() });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(false);
    expect(chrome.data[KEYS.skipNext]).toBe(false);
  });

  it('"let this one play" stops a dodge in progress and gives the sound back', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);

    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: (chrome.data[KEYS.live] as { tab?: number } | undefined)?.tab } });
    await vi.advanceTimersByTimeAsync(5000); // well past when a refresh would have fired
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
  });

  it('a tab you are not looking at ignores "let this one play"', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: (chrome.data[KEYS.live] as { tab?: number } | undefined)?.tab } });
      expect(video.muted).toBe(true);
      expect(coverShowing()).toBe(true);
    } finally {
      delete (document as { hidden?: boolean }).hidden;
    }
  });

  it('ignores a stale command', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now() - 60_000, tab: (chrome.data[KEYS.live] as { tab?: number } | undefined)?.tab } });
    expect(video.muted).toBe(true);
  });

  it('publishes its status while dodging, for the popup', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'dodging', reloads: 0 });
  });

  it('switching off mid-dodge gives the sound back and stops', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.settings]: { enabled: false, packChoice: 'mild', sound: false } });
    expect(video.muted).toBe(false);
  });
});

describe('page script: timing around page loads and the switch', () => {
  it('mutes and covers an ad, without a reload, if the extension is switched on while it is already playing', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: false, packChoice: 'mild', sound: false } });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    await chrome.set({ [KEYS.settings]: { enabled: true, packChoice: 'mild', sound: false } });
    await vi.advanceTimersByTimeAsync(3000);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    expect(vi.mocked(console.debug).mock.calls.map((c) => c[1])).not.toContain('refresh');
    ad(false); // the video's length was never seen, so the marker has to stay away for half a second
    await vi.advanceTimersByTimeAsync(800);
    expect(video.muted).toBe(false);
  });

  const reloadedAfterClick = async (): Promise<void> => {
    stubChrome({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: 7 } });
    sessionStorage.setItem('nobody-asked:tab', '{"id":7}'); // handed on by the page before the refresh
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    sessionStorage.setItem(
      'nobody-asked:run:v1',
      JSON.stringify({
        videoId: 'dQw4w9WgXcQ', phase: 'awaiting', kind: 'mid', reloads: 1, episodeStart: Date.now() - 4000,
        lastGoodTime: 100, resumeTarget: 100, refreshAt: 0, awaitingSince: Date.now() - 2000,
      }),
    );
    vi.resetModules();
    await import('../src/content/index');
  };

  it('still lets the ad play when it only shows up a second after the new page starts', async () => {
    await reloadedAfterClick();
    await vi.advanceTimersByTimeAsync(1000);
    ad(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
  });

  it('goes back to dodging once that ad is over, or if none turns up', async () => {
    await reloadedAfterClick();
    await vi.advanceTimersByTimeAsync(12_000); // no ad came back
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
  });

  // Until 0.14.0 it stopped at once, so after an update every ad in a tab that was already open got through.
  it('left behind by an update, a reload or a removal: carries on until the page is next loaded', async () => {
    stubChrome({ [KEYS.settings]: { enabled: true, mode: 'cover', packChoice: 'mild', sound: false } });
    const runtime: { id?: string } = { id: 'abc' };
    (globalThis as unknown as { chrome: { runtime: unknown } }).chrome.runtime = runtime;
    await loadContentScript();
    delete runtime.id; // what Chrome does to a page script left behind
    await vi.advanceTimersByTimeAsync(60_000); // the viewer carries on watching
    ad(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
    ad(true); // and the one after it
    await vi.advanceTimersByTimeAsync(5000);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
  });

  it('an ad that has not started, in a tab opened in the background, is muted but not refreshed until it is looked at', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const refreshes = (): number => debug.mock.calls.filter((c) => c[1] === 'refresh').length;
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    stubChrome();
    await loadContentScript();
    const loaded = video.duration;
    const length = (value: number): void => void Object.defineProperty(video, 'duration', { value, writable: true, configurable: true });
    length(Number.NaN); // the browser loads nothing before the tab is opened
    ad(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(video.muted).toBe(true);
    expect(refreshes()).toBe(0);
    length(loaded);
    hidden.mockReturnValue(false); // the viewer opens the tab
    await vi.advanceTimersByTimeAsync(300);
    expect(refreshes()).toBe(0); // its whole wait starts now: time to read the cover, or to let it play
    await vi.advanceTimersByTimeAsync(5000);
    expect(refreshes()).toBe(1);
    hidden.mockRestore();
    debug.mockRestore();
  });

  it('an ad that is loaded in a background tab is refreshed there as usual, playing or not', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    stubChrome();
    await loadContentScript();
    (video as { currentTime: number }).currentTime = 0;
    ad(true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(debug.mock.calls.map((c) => c[1])).toContain('refresh');
    hidden.mockRestore();
    debug.mockRestore();
  });

  it('an ad after the end with the page scrolled down: covered, not refreshed', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const scroll = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(900);
    stubChrome();
    await loadContentScript();
    (video as { currentTime: number }).currentTime = video.duration;
    await vi.advanceTimersByTimeAsync(300);
    ad(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    expect(debug.mock.calls.map((c) => c[1])).not.toContain('refresh');
    scroll.mockRestore();
    debug.mockRestore();
  });

  /** jsdom lays nothing out: say how wide the player is, as a real page would. */
  const wide = (px: number): void => void Object.defineProperty(document.getElementById('movie_player'), 'offsetWidth', { value: px, configurable: true });

  it('an ad on a page whose address is not known, such as a channel\'s live page, is muted and covered', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    stubChrome();
    await loadContentScript();
    const path = window.location.pathname + window.location.search;
    history.pushState({}, '', '/@channel/live');
    wide(852);
    ad(true);
    await vi.advanceTimersByTimeAsync(8000);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    expect(debug.mock.calls.map((c) => c[1])).not.toContain('refresh');
    ad(false);
    await vi.advanceTimersByTimeAsync(800);
    wide(0); // a player left behind, hidden, on another page
    ad(true);
    await vi.advanceTimersByTimeAsync(800);
    expect(coverShowing()).toBe(false);
    history.pushState({}, '', path);
    debug.mockRestore();
  });

  it('"let the next ad play" is not used up by a tab nobody is looking at', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const chrome = stubChrome({ [KEYS.skipNext]: Date.now() });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(true);
    expect(chrome.data[KEYS.skipNext]).not.toBe(false);
    hidden.mockRestore();
  });

  it('an ad already there when the page script starts is muted at once, not at the next check', async () => {
    stubChrome();
    ad(true);
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    vi.resetModules();
    await import('../src/content/index');
    await vi.advanceTimersByTimeAsync(0);
    expect(video.muted).toBe(true);
  });

  it('what is left in YouTube\'s own tab storage does not hold the roast itself', async () => {
    stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    const shown = document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.line')?.textContent ?? '';
    expect(shown.length).toBeGreaterThan(3);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(shown);
  });

  it('at the refresh limit the cover stays up, says so, keeps its button, and the ad is counted once', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, mode: 'refresh', packChoice: 'mild', sound: false, maxReloads: 5, refreshWait: 0 } });
    sessionStorage.setItem('nobody-asked:run:v1', JSON.stringify({ videoId: 'dQw4w9WgXcQ', phase: 'awaiting', kind: 'mid', reloads: 5, episodeStart: Date.now() - 60_000, lastGoodTime: 100, resumeTarget: 100, refreshAt: 0, awaitingSince: Date.now() - 1000, mainDuration: 600 }));
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    vi.resetModules();
    await import('../src/content/index');
    ad(true);
    await vi.advanceTimersByTimeAsync(9000);
    const root = document.getElementById('nobody-asked-overlay')?.shadowRoot;
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    expect(root?.querySelector('.meta')?.textContent).toBe('Still here after five refreshes, so it stays hidden until it ends.');
    expect(root?.querySelector('button')?.hidden).toBe(false);
    ad(false);
    await vi.advanceTimersByTimeAsync(800);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
    expect((chrome.data[KEYS.history] as { outcome: string }[]).map((e) => e.outcome)).toEqual(['gave-up']);
    expect(chrome.data[KEYS.stats]).toMatchObject({ gaveUp: 1, covered: 0, dodged: 0 });
  });

  it('an old, forgotten "let the next ad play" has run out', async () => {
    stubChrome({ [KEYS.skipNext]: Date.now() - 31 * 60_000 });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(true);
  });

  it('it also runs out in a tab that has been open all along', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    await chrome.set({ [KEYS.skipNext]: Date.now() });
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(true);
    // 31 minutes of a page are about 12,400 looks: 1.5 s alone, over 5 s with the whole suite running at once (2026-12-22)
  }, 20_000);

  it('an ad in the miniplayer, on a page with no video address, is muted and covered, never refreshed', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    stubChrome();
    await loadContentScript();
    const path = window.location.pathname + window.location.search;
    const player = document.getElementById('movie_player') as HTMLElement;
    const home = player.parentElement as HTMLElement;
    history.pushState({}, '', '/');
    const mini = document.createElement('ytd-miniplayer');
    document.body.append(mini);
    mini.append(player);
    wide(400);
    ad(true);
    await vi.advanceTimersByTimeAsync(8000);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
    wide(0);
    home.append(player); // closed: the hidden player is nobody's business
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(false);
    expect(debug.mock.calls.map((c) => c[1])).not.toContain('refresh');
    debug.mockRestore();
    history.pushState({}, '', path);
  });

  it('left behind in the middle of an ad: still refreshes it away, which is what starts the new version', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    stubChrome();
    const runtime: { id?: string } = { id: 'abc' };
    (globalThis as unknown as { chrome: { runtime: unknown } }).chrome.runtime = runtime;
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    delete runtime.id;
    await vi.advanceTimersByTimeAsync(6000);
    expect(debug.mock.calls.map((c) => c[1])).toContain('refresh');
    debug.mockRestore();
  });

  it('honours a "let this one play" clicked while the page was reloading', async () => {
    stubChrome({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: 7 } });
    sessionStorage.setItem('nobody-asked:tab', '{"id":7}'); // handed on by the page before the refresh
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    sessionStorage.setItem(
      'nobody-asked:run:v1',
      JSON.stringify({
        videoId: 'dQw4w9WgXcQ', phase: 'awaiting', kind: 'mid', reloads: 1, episodeStart: Date.now() - 4000,
        lastGoodTime: 100, resumeTarget: 100, refreshAt: 0, awaitingSince: Date.now() - 2000,
      }),
    );
    vi.resetModules();
    await import('../src/content/index');
    ad(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
  });
});

describe('page script: the refresh count stays true', () => {
  const reloadedOnce = async (): Promise<ReturnType<typeof stubChrome>> => {
    const chrome = stubChrome();
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    sessionStorage.setItem(
      'nobody-asked:run:v1',
      JSON.stringify({
        videoId: 'dQw4w9WgXcQ', phase: 'awaiting', kind: 'mid', reloads: 1, episodeStart: Date.now() - 4000,
        lastGoodTime: 100, resumeTarget: 100, refreshAt: 0, awaitingSince: Date.now() - 2000, waitMs: 1000,
      }),
    );
    vi.resetModules();
    await slowDown();
    await import('../src/content/index');
    return chrome;
  };

  it('counts the refresh already spent when the ad that came back then ends by itself', async () => {
    const chrome = await reloadedOnce();
    ad(true); // the ad is back after the first refresh
    await vi.advanceTimersByTimeAsync(300);
    ad(false); // ...and ends before a second refresh goes out
    await vi.advanceTimersByTimeAsync(600);
    expect((chrome.data[KEYS.history] as { outcome: string; reloads: number }[])).toMatchObject([{ outcome: 'ad-ended', reloads: 1 }]);
    expect(chrome.data[KEYS.stats]).toMatchObject({ refreshes: 1, dodged: 0 });
  });

  it('counts the refresh already spent when the viewer then says "let this one play"', async () => {
    const chrome = await reloadedOnce();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: (chrome.data[KEYS.live] as { tab?: number } | undefined)?.tab } });
    await vi.advanceTimersByTimeAsync(600);
    expect(chrome.data[KEYS.stats]).toMatchObject({ refreshes: 1, dodged: 0 });
  });
});

describe('page script: no way to keep count', () => {
  it('covers ads when tab storage is blocked, rather than reload without limit', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    stubChrome();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    expect(debug.mock.calls.map((c) => c[1])).not.toContain('refresh');
    debug.mockRestore();
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
  });
});

describe('page script: "mute and cover" mode', () => {
  const COVER = { enabled: true, mode: 'cover', packChoice: 'mild', sound: false };
  const runState = (): { phase?: string; reloads?: number } => JSON.parse(sessionStorage.getItem('nobody-asked:run:v1') ?? '{}');
  const outcomes = (chrome: ReturnType<typeof stubChrome>): string[] =>
    ((chrome.data[KEYS.history] as { outcome: string }[] | undefined) ?? []).map((e) => e.outcome);
  const metaText = (): string =>
    document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.meta')?.textContent ?? '';

  it('mutes and covers the ad until it ends, then un-mutes: no reload, and not counted as dodged', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    expect(metaText()).toBe("It's muted and hidden until it's over.");
    expect(chrome.data[KEYS.live]).toMatchObject({ phase: 'covering' });

    await vi.advanceTimersByTimeAsync(30_000); // far longer than any refresh delay
    expect(runState().phase).toBe('covering');
    expect(runState().reloads).toBe(0);
    expect(video.muted).toBe(true);

    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
    expect(outcomes(chrome)).toEqual(['covered']);
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 0, covered: 1, refreshes: 0, secondsDodged: 0 });
  });

  it('keeps the viewer\'s own mute: a video they had muted stays muted afterwards', async () => {
    stubChrome({ [KEYS.settings]: COVER });
    await loadContentScript();
    video.muted = true;
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
  });

  it('"Let this one play" on the cover uncovers and un-mutes, and is logged as that', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    const button = document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('button') as HTMLButtonElement;
    button.click();
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
    expect(outcomes(chrome)).toEqual(['uncovered']);
    await vi.advanceTimersByTimeAsync(5000); // and it is not covered again while that ad runs
    expect(coverShowing()).toBe(false);
    expect(video.muted).toBe(false);
  });

  it('the popup\'s "Let this one play" does the same', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: (chrome.data[KEYS.live] as { tab?: number } | undefined)?.tab } });
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
  });

  it('the popup\'s "let the next ad play" lets one ad through untouched, then covers the next', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.skipNext]: Date.now() });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
    expect(chrome.data[KEYS.skipNext]).toBe(false);
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
  });

  it('back-to-back ads: each is covered, the sound is back between them and after them', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    await loadContentScript();
    for (let i = 0; i < 3; i++) {
      ad(true);
      await vi.advanceTimersByTimeAsync(300);
      expect(video.muted).toBe(true);
      ad(false);
      await vi.advanceTimersByTimeAsync(300);
      expect(video.muted).toBe(false);
    }
    expect(outcomes(chrome)).toEqual(['covered', 'covered', 'covered']);
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 0, covered: 3 });
  });

  it('switching the extension off mid-ad lifts the cover and gives the sound back', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.settings]: { ...COVER, enabled: false } });
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(video.muted).toBe(false);
  });

  it('switching to "mute and cover" while a refresh is pending stops the refresh; the ad stays covered', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(0); // spotted by the class observer; the refresh is moments away
    expect(runState().phase).toBe('dodging');
    await chrome.set({ [KEYS.settings]: COVER });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runState().phase).toBe('covering');
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    expect(metaText()).toBe("It's muted and hidden until it's over.");
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
    expect(outcomes(chrome)).toEqual(['covered']);
  });

  it('switching back to refreshing mid-ad sees that ad out under the cover', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.settings]: { ...COVER, mode: 'refresh' } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runState().phase).toBe('covering');
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
  });

  it('works where tab storage is blocked, since it never needs to count reloads', async () => {
    stubChrome({ [KEYS.settings]: COVER });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
  });

  it('...and if the mode is switched back to refreshing there, the ad stays covered to its end and is not left muted', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.settings]: { ...COVER, mode: 'refresh' } });
    await vi.advanceTimersByTimeAsync(300);
    expect(coverShowing()).toBe(true);
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
  });
});

describe('page script: no refresh for an ad that shows while the viewer is typing', () => {
  const runState = (): { phase?: string; reloads?: number } => JSON.parse(sessionStorage.getItem('nobody-asked:run:v1') ?? '{}');
  const typeInto = (box: HTMLTextAreaElement, value: string): void => {
    box.value = value;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const commentBox = (): HTMLTextAreaElement => {
    const box = document.createElement('textarea');
    document.body.append(box);
    box.focus();
    return box;
  };

  it('keeps the ad muted and covered while a comment is being typed, and after they click away', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    const box = commentBox();
    typeInto(box, 'this bit at 1:40 is');
    ad(true);
    for (let i = 0; i < 20; i++) {
      await vi.advanceTimersByTimeAsync(1000); // long past the refresh delay
      typeInto(box, `${box.value} x`);
    }
    expect(runState()).toMatchObject({ phase: 'covering', reloads: 0 });
    expect(video.muted).toBe(true);
    expect(coverShowing()).toBe(true);
    expect(document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.meta')?.textContent).toBe("It won't refresh while something's half written. The ad stays hidden until it ends.");

    box.blur(); // they click away
    await vi.advanceTimersByTimeAsync(20_000);
    expect(runState()).toMatchObject({ phase: 'covering', reloads: 0 });
    ad(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
    expect(chrome.data[KEYS.history]).toMatchObject([{ outcome: 'covered', why: 'draft', reloads: 0 }]);
  });

  const searchBox = (): HTMLInputElement => {
    const box = document.createElement('input');
    box.type = 'search';
    document.body.append(box);
    box.focus();
    return box;
  };

  it('a search too, also when it starts during the wait, and also once they have stopped for a while', async () => {
    stubChrome();
    await loadContentScript();
    const box = searchBox();
    ad(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(runState().phase).toBe('dodging'); // an empty box is no reason
    box.value = 'lofi';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(300);
    expect(runState()).toMatchObject({ phase: 'covering', reloads: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runState()).toMatchObject({ phase: 'covering', reloads: 0 });
    expect(box.value).toBe('lofi');
  });

  it('an old search left in the box does not stop it', async () => {
    stubChrome();
    await loadContentScript();
    const box = searchBox();
    box.value = 'lofi';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(11_000); // the cursor is still in it
    ad(true);
    await vi.advanceTimersByTimeAsync(5500);
    expect(runState()).toMatchObject({ phase: 'awaiting', reloads: 1 });
  });

  it('does nothing more if the ad ends while they are still typing', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    const box = commentBox();
    typeInto(box, 'hello');
    ad(true);
    await vi.advanceTimersByTimeAsync(4000);
    typeInto(box, 'hello there');
    ad(false);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(runState()).toMatchObject({ phase: 'idle', reloads: 0 });
    expect(video.muted).toBe(false);
    expect(coverShowing()).toBe(false);
    expect(box.value).toBe('hello there');
    expect((chrome.data[KEYS.history] as { outcome: string }[]).map((e) => e.outcome)).toEqual(['covered']);
  });

  it('an empty box holds nothing up', async () => {
    stubChrome();
    await loadContentScript();
    const box = commentBox();
    typeInto(box, '');
    ad(true);
    await vi.advanceTimersByTimeAsync(5500); // past the longest possible roast wait (5 s)
    expect(runState().phase).toBe('awaiting');
  });
});

describe('page script: started before the player exists', () => {
  it('mutes an ad as soon as the player turns up with one', async () => {
    stubChrome();
    const later = document.body.innerHTML;
    document.body.innerHTML = '';
    await loadContentScript();
    document.body.innerHTML = later;
    player = document.getElementById('movie_player') as HTMLElement;
    const fresh = player.querySelector('video') as HTMLVideoElement;
    Object.defineProperties(fresh, {
      currentTime: { value: 0, writable: true, configurable: true },
      duration: { value: 30, writable: true, configurable: true },
      paused: { value: false, writable: true, configurable: true },
      seeking: { value: false, writable: true, configurable: true },
    });
    ad(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(fresh.muted).toBe(true);
    expect(coverShowing()).toBe(true);
  });
});

describe('page script: YouTube switching the sound back on during an ad', () => {
  // Seen on a real ad (0.13.10, 2 s wait): the extension muted the video, and about a tenth of a second
  // later YouTube set muted back to false. With no wait the page reloaded first and nobody heard it.
  const youtubeUnmutes = async (): Promise<void> => {
    video.muted = false;
    await vi.advanceTimersByTimeAsync(300);
  };

  it('keeps a refreshed ad muted through the wait', async () => {
    stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 2000 } });
    await loadContentScript(true);
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
    await youtubeUnmutes();
    expect(video.muted).toBe(true);
    await youtubeUnmutes();
    expect(video.muted).toBe(true);
  });

  it('undoes it at once when the page says the volume changed, even after the refresh has gone out', async () => {
    stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 0 } });
    await loadContentScript(true);
    ad(true);
    await vi.advanceTimersByTimeAsync(100); // muted, and the refresh is already out: no more checks run for a while
    expect(JSON.parse(sessionStorage.getItem('nobody-asked:run:v1') ?? '{}')).toMatchObject({ phase: 'awaiting', reloads: 1 });
    video.muted = false;
    video.dispatchEvent(new Event('volumechange'));
    expect(video.muted).toBe(true); // no timers advanced: it was the event, not a check
  });

  it('keeps a covered ad muted too', async () => {
    stubChrome({ [KEYS.settings]: { enabled: true, mode: 'cover' } });
    await loadContentScript(true);
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await youtubeUnmutes();
    expect(video.muted).toBe(true);
  });

  it('stops once the viewer chose to let the ad play, and gives back their own mute choice', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 2000 } });
    video.muted = true; // the viewer had the video muted themselves
    await loadContentScript(true);
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: (chrome.data[KEYS.live] as { tab?: number } | undefined)?.tab } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.muted).toBe(true);
    video.muted = false; // the viewer chooses to hear the ad
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.muted).toBe(false);
  });

  it('stops when the ad ends by itself', async () => {
    stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 2000 } });
    await loadContentScript(true);
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    ad(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(video.muted).toBe(false);
    video.muted = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.muted).toBe(false);
  });
});

describe('page script: the wait before refreshing', () => {
  const phase = (): string | undefined => (JSON.parse(sessionStorage.getItem('nobody-asked:run:v1') ?? '{}') as { phase?: string }).phase;

  it('mutes at once, reloads only after the chosen wait, and logs which wait it was', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 1000 } });
    await loadContentScript(true);
    advancingTime();
    ad(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(video.muted).toBe(true);
    expect(phase()).toBe('dodging');
    await vi.advanceTimersByTimeAsync(800);
    expect(phase()).toBe('dodging');
    await vi.advanceTimersByTimeAsync(500);
    expect(phase()).toBe('awaiting');
    await newPageArrives();
    await vi.advanceTimersByTimeAsync(8000);
    expect(chrome.data[KEYS.history]).toMatchObject([{ outcome: 'cleared', reloads: 1, waitMs: 1000 }]);
    expect(chrome.data[KEYS.history]).not.toMatchObject([{ drawn: true }]); // chosen by hand
  });

  it('by default waits for the roast to be read, and logs that wait (no random draw any more)', async () => {
    const chrome = stubChrome();
    await loadContentScript(true);
    advancingTime();
    ad(true);
    await vi.advanceTimersByTimeAsync(4200); // the roast is read and the refresh is out
    expect(JSON.parse(sessionStorage.getItem('nobody-asked:run:v1') ?? '{}')).toMatchObject({ phase: 'awaiting' });
    await newPageArrives();
    await vi.advanceTimersByTimeAsync(8000);
    const [entry] = chrome.data[KEYS.history] as { outcome: string; waitMs: number; drawn?: boolean }[];
    expect(entry).toMatchObject({ outcome: 'cleared' });
    expect(entry?.waitMs).toBeGreaterThanOrEqual(2000);
    expect(entry?.waitMs).toBeLessThanOrEqual(4000);
    expect(entry).not.toHaveProperty('drawn');
  });

  it('notes the wait too when the ad ends during a later wait, so those refreshes are not lost', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 2000 } });
    await loadContentScript(true);
    ad(true);
    await vi.advanceTimersByTimeAsync(2500);
    expect(phase()).toBe('awaiting');
    for (let i = 0; i < 350 && phase() !== 'dodging'; i++) await vi.advanceTimersByTimeAsync(200);
    expect(phase()).toBe('dodging');
    ad(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(chrome.data[KEYS.history]).toMatchObject([{ outcome: 'ad-ended', reloads: 1, waitMs: 2000 }]);
  });

  it('with no wait chosen, sends the reload the moment the ad is spotted', async () => {
    stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 0 } });
    await loadContentScript(true);
    ad(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(video.muted).toBe(true);
    expect((JSON.parse(sessionStorage.getItem('nobody-asked:run:v1') ?? '{}') as { phase?: string }).phase).toBe('awaiting');
  });
});

describe('page script: an ad that comes back after "dodged"', () => {
  it('is not counted as a second ad dodged, and its history row says it is the same ad', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 0 } });
    await loadContentScript(true);
    advancingTime();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    await newPageArrives();
    await vi.advanceTimersByTimeAsync(6000);
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 1, refreshes: 1 });
    ad(true); // the same ad, back
    await vi.advanceTimersByTimeAsync(300);
    await newPageArrives();
    await vi.advanceTimersByTimeAsync(6000);
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 1, refreshes: 2 });
    const rows = chrome.data[KEYS.history] as { outcome: string; again?: boolean }[];
    expect(rows.map((r) => [r.outcome, r.again === true])).toEqual([['cleared', false], ['cleared', true]]);
  });
});

// Found by breaking lines on purpose (2026-12-24): no test noticed when the sound came back only after the check.
// (Two other breaks went unnoticed because the same thing is done twice: the un-mute when switched off, and lifting
// the cover when a refresh times out, where "restore-audio" lifts it as well.)
describe('page script: sound and cover, when things end another way', () => {
  const arriveAfterRefresh = async (): Promise<ReturnType<typeof stubChrome>> => {
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    sessionStorage.clear();
    vi.resetModules();
    sessionStorage.setItem('nobody-asked:mute:v1', JSON.stringify({ before: false, at: Date.now() - 1000, since: Date.now() - 4000 }));
    sessionStorage.setItem('nobody-asked:run:v1', JSON.stringify({ videoId: 'dQw4w9WgXcQ', phase: 'awaiting', kind: 'mid', reloads: 1, episodeStart: Date.now() - 4000, lastGoodTime: 100, resumeTarget: 100, refreshAt: 0, awaitingSince: Date.now() - 1000, mainDuration: 600 }));
    const chrome = stubChrome();
    video.muted = true;
    advancingTime();
    await import('../src/content/index');
    await vi.advanceTimersByTimeAsync(900);
    return chrome;
  };

  it('the sound is back when the video is, not only after the check', async () => {
    const chrome = await arriveAfterRefresh();
    expect(video.muted).toBe(false);
    expect(chrome.data[KEYS.history]).toBeUndefined(); // the check is still going on
  });

  it('a viewer who mutes during the check stays muted when it ends in "dodged"', async () => {
    const chrome = await arriveAfterRefresh();
    video.muted = true;
    await vi.advanceTimersByTimeAsync(6000);
    expect((chrome.data[KEYS.history] as { outcome: string }[]).map((e) => e.outcome)).toEqual(['cleared']);
    expect(video.muted).toBe(true);
  });

  it('a refresh that never happens does not leave the cover up for good', async () => {
    const chrome = stubChrome();
    await loadContentScript(); // (nothing here really navigates)
    ad(true);
    await vi.advanceTimersByTimeAsync(8000);
    expect(JSON.parse(sessionStorage.getItem('nobody-asked:run:v1') ?? '{}')).toMatchObject({ phase: 'awaiting', reloads: 1 });
    expect(coverShowing()).toBe(true);
    ad(false);
    Object.defineProperty(video, 'paused', { value: true, configurable: true });
    Object.defineProperty(video, 'currentTime', { value: 0, writable: true, configurable: true });
    await vi.advanceTimersByTimeAsync(120_000);
    expect((chrome.data[KEYS.history] as { outcome: string }[]).map((e) => e.outcome)).toEqual(['ad-ended']); // it was over first: not dodged, and nothing was lost
    expect(coverShowing()).toBe(false);
    expect(video.muted).toBe(false);
  });

  it('a refreshed page whose video never plays is given up on after half a minute: noted, uncovered, sound back', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(8000);
    await newPageArrives(true);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(chrome.data[KEYS.history]).toMatchObject([{ outcome: 'timed-out', reloads: 1 }]);
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 0, refreshes: 1 });
    expect(coverShowing()).toBe(false);
    expect(video.muted).toBe(false);
  });
});

// The owner's second laptop, 2026-12-24.
// Edge and Chrome, tried 2026-12-24: a video muted since before its first sound is stopped as its tab is left, or as a clip starts in a
// hidden tab. That was taken for the viewer's own pause, and nothing went on until the tab was looked at again.
describe('page script: another tab is opened during an ad', () => {
  let hidden: { mockReturnValue(v: boolean): unknown };
  let play: ReturnType<typeof vi.fn>;
  const set = (over: { currentTime?: number; paused?: boolean }): void => void Object.assign(video, over);
  const stop = (): void => { set({ paused: true }); video.dispatchEvent(new Event('pause')); };
  const leave = (): void => { hidden.mockReturnValue(true); document.dispatchEvent(new Event('visibilitychange')); };
  const sent = (): unknown[] => vi.mocked(console.debug).mock.calls.map((c) => c[1]);
  /** An ad that has played for a moment; the wait before the refresh is running. */
  const start = async (settings: object = {}): Promise<void> => {
    hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    play = vi.fn(() => { set({ paused: false }); return Promise.resolve(); });
    Object.defineProperty(video, 'play', { value: play, configurable: true });
    stubChrome({ [KEYS.settings]: { refreshWait: 2000, ...settings } });
    await loadContentScript();
    set({ currentTime: 0.8 });
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(sent()).not.toContain('refresh');
  };

  it('the ad the browser stops goes on, and is refreshed away in the background', async () => {
    await start();
    leave();
    stop();
    expect(play).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(sent()).toContain('refresh');
    expect(sent()).not.toContain('held');
  });
  it('so does one that is only covered: it ends by itself, and the sound comes back', async () => {
    await start({ mode: 'cover' });
    leave();
    stop();
    expect(video.paused).toBe(false);
    set({ currentTime: 0 }); // the next ad of the break is stopped as it starts, long after the tab was left
    await vi.advanceTimersByTimeAsync(20_000);
    stop();
    expect(play).toHaveBeenCalledTimes(2);
    expect(sent()).not.toContain('refresh');
    ad(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.muted).toBe(false);
  });
  it('an ad the viewer paused before leaving stays paused', async () => {
    await start();
    stop();
    leave();
    await vi.advanceTimersByTimeAsync(6000);
    expect(play).not.toHaveBeenCalled();
    expect(sent()).toContain('held');
    expect(sent()).not.toContain('refresh');
  });
  it('and so does one paused later from elsewhere (a media key), in the middle of it', async () => {
    await start({ mode: 'cover' });
    leave();
    set({ currentTime: 6 });
    await vi.advanceTimersByTimeAsync(5000);
    stop();
    expect(play).not.toHaveBeenCalled();
  });
  it('a video whose ad is not held (switched off) is left alone', async () => {
    await start({ enabled: false });
    leave();
    stop();
    expect(play).not.toHaveBeenCalled();
    set({ paused: false });
  });
  it('a page that keeps stopping it is not fought over for ever', async () => {
    await start({ mode: 'cover' });
    leave();
    let n = 0;
    play.mockImplementation(() => { if (n++ < 200) queueMicrotask(stop); return Promise.resolve(); });
    stop();
    await vi.advanceTimersByTimeAsync(900);
    expect(play.mock.calls.length).toBeLessThanOrEqual(20);
  });
  // the rest: found by the independent review
  it('the next ad of the break, stopped right after the first one, goes on too', async () => {
    await start({ mode: 'cover' });
    leave();
    stop();
    set({ currentTime: 0 });
    await vi.advanceTimersByTimeAsync(300);
    stop();
    expect(play).toHaveBeenCalledTimes(2);
  });
  it('and the video itself, coming back in the middle while it is still held silent', async () => {
    await start({ mode: 'cover' });
    leave();
    await vi.advanceTimersByTimeAsync(20_000);
    set({ currentTime: 100 });
    video.dispatchEvent(new Event('loadedmetadata'));
    stop();
    expect(play).toHaveBeenCalledTimes(1);
  });
  it('a clock that is set back changes nothing: a pause in the middle still counts', async () => {
    await start({ mode: 'cover' });
    leave();
    set({ currentTime: 6 });
    await vi.advanceTimersByTimeAsync(5000);
    vi.setSystemTime(Date.now() - 3_600_000);
    stop();
    expect(play).not.toHaveBeenCalled();
  });
  it('nothing is started in a tab being looked at, after the end, once the ad was let play, or for another video on the page', async () => {
    await start({ mode: 'cover' });
    set({ currentTime: 0.2 });
    stop(); // looked at
    leave();
    Object.defineProperty(video, 'ended', { value: true, configurable: true });
    stop();
    Object.defineProperty(video, 'ended', { value: false, configurable: true });
    const other = document.body.appendChild(document.createElement('video'));
    other.dispatchEvent(new Event('pause'));
    (document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('button') as HTMLElement).click();
    expect(video.muted).toBe(false);
    stop();
    expect(play).not.toHaveBeenCalled();
  });
});

describe('page script: the moment after an ad, in a background tab', () => {
  // Browsers look at a hidden, silent tab as rarely as once a minute; the video's own events keep coming.
  it('gives the sound back by the video itself, without waiting for the next look', async () => {
    stubChrome();
    ad(true); // an ad before the video: its length is not known yet
    await loadContentScript();
    await vi.advanceTimersByTimeAsync(300);
    expect(video.muted).toBe(true);
    ad(false);
    video.dispatchEvent(new Event('playing'));
    expect(video.muted).toBe(true); // the next ad may follow
    vi.setSystemTime(Date.now() + 550); // time passes, no timer runs
    video.dispatchEvent(new Event('timeupdate'));
    expect(video.muted).toBe(false);
  });
});

describe('page script: covered because the page is scrolled, and told so', () => {
  const meta = (): string => document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.meta')?.textContent ?? '';
  it('says why, notes why, and refreshes after all once the viewer is back at the video', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const sent = (): unknown[] => debug.mock.calls.map((c) => c[1]);
    const scroll = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(900);
    const chrome = stubChrome();
    await loadContentScript();
    await vi.advanceTimersByTimeAsync(600);
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(meta()).toBe('It refreshes when you scroll back up.');
    ad(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(chrome.data[KEYS.history]).toMatchObject([{ outcome: 'covered', why: 'scrolled' }]);

    ad(true);
    await vi.advanceTimersByTimeAsync(8000);
    expect(sent()).not.toContain('refresh');
    scroll.mockReturnValue(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(meta()).toContain("It'll refresh in a moment.");
    expect(video.muted).toBe(true);
    await vi.advanceTimersByTimeAsync(5500);
    expect(sent()).toContain('refresh');
    scroll.mockRestore();
    debug.mockRestore();
  });

  it('"let this one play" on such a cover is logged with the reason too', async () => {
    const scroll = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(900);
    const chrome = stubChrome();
    await loadContentScript();
    await vi.advanceTimersByTimeAsync(600);
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('button')?.click();
    await vi.advanceTimersByTimeAsync(100);
    expect(chrome.data[KEYS.history]).toMatchObject([{ outcome: 'uncovered', why: 'scrolled' }]);
    scroll.mockRestore();
  });

  it('an ad that was refreshed away has no such reason', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    ad(false);
    await vi.advanceTimersByTimeAsync(700);
    expect(chrome.data[KEYS.history]).toMatchObject([{ outcome: 'ad-ended' }]);
    expect((chrome.data[KEYS.history] as object[])[0]).not.toHaveProperty('why');
  });
});

describe('page script: answers the popup', () => {
  it('in the tab being looked at, also when the extension has nothing to do there', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    await chrome.set({ [KEYS.ping]: 12345 });
    expect(chrome.data[KEYS.ping]).toBe(0);
  });
  it('not from a tab in the background', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await chrome.set({ [KEYS.ping]: 12345 });
    expect(chrome.data[KEYS.ping]).toBe(12345);
    hidden.mockRestore();
  });
});
