// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=zqxjk-VID01&list=PLzqxjkLIST&t=5s"}
//
// "No video titles, links or ids in extension storage", checked on the real page script rather
// than promised. The page is full of recognisable markers (the video id and playlist in the
// address, the title, the channel link, what the viewer typed). The script is driven through a
// dodge, a let-it-play and a covered ad, and every single write to chrome.storage.local, under
// any key, is searched for them.
//
// The tab's own sessionStorage is allowed to hold the current video id while dodging (it never
// leaves the tab and is how the engine recognises its own reload); that is checked too, so this
// test would notice if the marker search itself stopped working.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSkipDesk, type SkipRequest } from '../src/core/skip-desk';
import { KEYS } from '../src/core/storage';

type Changes = Record<string, { newValue?: unknown }>;

/** Every marker on the page contains this, whatever its case. */
const MARK = /zqxjk/i;
const VIDEO_ID = 'zqxjk-VID01';
const RUN_KEY = 'nobody-asked:run:v1';
const COVER = { enabled: true, mode: 'cover', packChoice: 'mild', sound: false };

/** chrome.storage.local that keeps a copy of everything ever written to it, and of what is sent to the background script. */
function stubChrome(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const writes: string[] = [];
  const sent: SkipRequest[] = [];
  const listeners = new Set<(changes: Changes, area: string) => void>();
  const set = (items: Record<string, unknown>): Promise<void> => {
    writes.push(JSON.stringify(items));
    const changes: Changes = {};
    for (const [k, v] of Object.entries(items)) {
      data[k] = v;
      changes[k] = { newValue: v };
    }
    for (const l of listeners) l(changes, 'local');
    return Promise.resolve();
  };
  const get = (keys: readonly string[]): Promise<Record<string, unknown>> => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])));
  const desk = createSkipDesk({ get, set });
  const sendMessage = (request: SkipRequest): Promise<number | null> => {
    writes.push(JSON.stringify(request));
    sent.push(request);
    return desk(request);
  };
  vi.stubGlobal('chrome', {
    runtime: { sendMessage },
    storage: {
      local: { get, set },
      onChanged: {
        addListener: (f: (c: Changes, a: string) => void) => listeners.add(f),
        removeListener: (f: (c: Changes, a: string) => void) => listeners.delete(f),
      },
    },
  });
  return { data, set, writes, sent };
}

let video: HTMLVideoElement;
let player: HTMLElement;
let comment: HTMLTextAreaElement;

/** A watch page with the markers everywhere a real one has something private. */
function buildPage(): void {
  document.title = 'zqxjkTITLE of the film - YouTube';
  document.body.innerHTML =
    '<div id="movie_player" data-video-id="zqxjk-VID01" aria-label="zqxjkTITLE"><video src="https://www.youtube.com/zqxjkSRC"></video>' +
    '<a class="ytp-title-link" href="https://www.youtube.com/watch?v=zqxjk-VID01">zqxjkTITLE of the film</a></div>' +
    '<h1>zqxjkTITLE of the film</h1><a id="owner" href="/@zqxjkCHANNEL">zqxjkCHANNEL</a>' +
    '<link rel="canonical" href="https://www.youtube.com/watch?v=zqxjk-VID01"><textarea id="comment"></textarea>';
  player = document.getElementById('movie_player') as HTMLElement;
  video = player.querySelector('video') as HTMLVideoElement;
  comment = document.getElementById('comment') as HTMLTextAreaElement;
  let muted = false;
  Object.defineProperties(video, {
    currentTime: { value: 100, writable: true, configurable: true },
    duration: { value: 600, writable: true, configurable: true },
    paused: { value: false, writable: true, configurable: true },
    seeking: { value: false, writable: true, configurable: true },
    muted: { get: () => muted, set: (v: boolean) => void (muted = v), configurable: true },
  });
}

/** Start the page script on the page as it stands; sessionStorage is kept, as across a reload. */
async function loadContentScript(): Promise<void> {
  delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
  vi.resetModules();
  await import('../src/content/index');
  await vi.advanceTimersByTimeAsync(400);
}

/**
 * The engine's refresh lands: the old page and its script are gone (its timers with it), a new
 * page is there, and the script starts again with the same tab storage.
 */
async function nextPage(withAd: boolean): Promise<void> {
  vi.clearAllTimers();
  buildPage();
  ad(withAd);
  await loadContentScript();
}

const ad = (on: boolean): void => void player.classList.toggle('ad-showing', on);

/** A playing video's position moves with the clock (the fake one stands still unless a test asks for this). */
function advancingTime(): void {
  const t0 = Date.now();
  Object.defineProperty(video, 'currentTime', { get: () => 100 + (Date.now() - t0) / 1000, configurable: true });
}
const typeComment = (text: string): void => {
  comment.focus();
  comment.value = text;
  comment.dispatchEvent(new Event('input', { bubbles: true }));
};
const outcomes = (data: Record<string, unknown>): string[] =>
  ((data[KEYS.history] as { outcome: string }[] | undefined) ?? []).map((e) => e.outcome);
const keysWritten = (writes: string[]): string[] =>
  [...new Set(writes.flatMap((w) => Object.keys(JSON.parse(w) as Record<string, unknown>)))].sort();

/** The check itself: nothing that went to extension storage carries a marker. */
function expectNoMarkers(chrome: ReturnType<typeof stubChrome>): void {
  expect(chrome.writes.length).toBeGreaterThan(0);
  expect(chrome.writes.filter((w) => MARK.test(w))).toEqual([]);
  expect(MARK.test(JSON.stringify(chrome.data))).toBe(false);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0); // the wait before a refresh is drawn at random: 0 is "no wait"
  sessionStorage.clear();
  buildPage();
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('privacy: nothing about the video or the viewer reaches extension storage', () => {
  it('the markers really are on the page, in the address and in what the engine reads', async () => {
    expect(location.href).toMatch(MARK);
    expect(document.title).toMatch(MARK);
    const { createDomPlayerPort } = await import('../src/content/detector');
    typeComment('zqxjkTYPED words');
    expect(createDomPlayerPort(window).read(Date.now()).videoId).toBe(VIDEO_ID);
  });

  it('a covered ad while typing, then a dodge: the page is refreshed, the video comes back clean', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, refreshWait: 0 } });
    await loadContentScript();
    typeComment('zqxjkTYPED words');
    ad(true);
    await vi.advanceTimersByTimeAsync(600); // covered: the viewer is typing
    expect((JSON.parse(sessionStorage.getItem(RUN_KEY) ?? '{}') as { phase?: string }).phase).toBe('covering');
    ad(false);
    await vi.advanceTimersByTimeAsync(2000);
    comment.blur();
    ad(true);
    await vi.advanceTimersByTimeAsync(600); // the refresh goes out
    const run = sessionStorage.getItem(RUN_KEY) ?? '';
    expect((JSON.parse(run) as { phase?: string }).phase).toBe('awaiting');
    expect(run).toContain(VIDEO_ID); // allowed: the tab's own storage, and proof the search can find a marker

    // the page after the refresh: same tab storage, no ad, the video playing
    await nextPage(false);
    advancingTime();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(outcomes(chrome.data)).toEqual(['covered', 'cleared']);
    expect(chrome.data[KEYS.stats]).toMatchObject({ dodged: 1, refreshes: 1 });
    expect(keysWritten(chrome.writes)).toEqual([KEYS.history, KEYS.live, KEYS.seen, KEYS.stats].sort());
    expect((chrome.data[KEYS.seen] as unknown[]).every(Number.isInteger)).toBe(true); // which jokes were shown: numbers, no words
    expectNoMarkers(chrome);
  });

  it('a stubborn ad that outlasts the refresh limit', async () => {
    const chrome = stubChrome({ [KEYS.settings]: { enabled: true, mode: 'refresh', maxReloads: 5, packChoice: 'mild', sound: false, refreshWait: 0 } });
    await loadContentScript();
    ad(true);
    for (let page = 0; page < 8; page++) {
      await vi.advanceTimersByTimeAsync(300);
      await nextPage(true); // and the ad is on it again
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(outcomes(chrome.data)).toContain('gave-up');
    expectNoMarkers(chrome);
  });

  it('"let the next ad play" and "let this one play"', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER, [KEYS.skipNext]: Date.now() });
    await loadContentScript();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    ad(false);
    await vi.advanceTimersByTimeAsync(600);

    ad(true); // the next one is covered; the viewer presses the button on the cover
    await vi.advanceTimersByTimeAsync(300);
    (document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('button') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(300);
    ad(false);
    await vi.advanceTimersByTimeAsync(600);

    ad(true); // and the one after that is let through from the popup
    await vi.advanceTimersByTimeAsync(300);
    await chrome.set({ [KEYS.command]: { kind: 'let-it-play', at: Date.now(), tab: (chrome.data[KEYS.live] as { tab?: number } | undefined)?.tab } });
    await vi.advanceTimersByTimeAsync(600);
    ad(false);
    await vi.advanceTimersByTimeAsync(600);

    expect(outcomes(chrome.data)).toEqual(['skipped', 'uncovered', 'uncovered']);
    expect(chrome.sent).toEqual([{ skip: 'take' }, { skip: 'used', at: expect.any(Number) }]); // the only things a page ever sends
    expect(chrome.data[KEYS.skipNext]).toBe(false);
    expectNoMarkers(chrome);
  });

  it('a covered ad, with a comment being typed all the while', async () => {
    const chrome = stubChrome({ [KEYS.settings]: COVER });
    await loadContentScript();
    typeComment('zqxjkTYPED words');
    ad(true);
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(1500);
      typeComment(`${comment.value} zqxjk`);
    }
    ad(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(outcomes(chrome.data)).toEqual(['covered']);
    expect(chrome.data[KEYS.stats]).toMatchObject({ covered: 1 });
    expect(comment.value).toMatch(MARK); // the text is still there, and still only there
    expectNoMarkers(chrome);
  });

  it('an ad in the last seconds of the video', async () => {
    const chrome = stubChrome();
    await loadContentScript();
    (video as { currentTime: number }).currentTime = 598; // inside the last few seconds: a post-roll
    await vi.advanceTimersByTimeAsync(300);
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    ad(false);
    await vi.advanceTimersByTimeAsync(600);
    expect((chrome.data[KEYS.history] as { kind: string }[]).map((e) => e.kind)).toEqual(['post']);
    expectNoMarkers(chrome);
  });

  it('the search has teeth: a write that did carry the id would be caught', async () => {
    const chrome = stubChrome();
    await chrome.set({ [KEYS.live]: { phase: 'dodging', videoId: VIDEO_ID } });
    expect(() => expectNoMarkers(chrome)).toThrow();
  });
});
