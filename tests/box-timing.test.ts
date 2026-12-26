// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// The "checking" and "dodged" boxes stay as long as they take to read, and the "dodged" box says how long the
// video took to come back, not that plus the check afterwards.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import { readingMs } from '../src/core/reading-time';
import type { RoastPack } from '../src/core/roasts';
import { freshState, serializeState } from '../src/core/state-machine';
import { KEYS } from '../src/core/storage';
import { spokenTime } from '../src/core/stats';

describe('readingMs', () => {
  it('is half a second plus a quarter of a second a word, between 2 and 8 seconds', () => {
    expect(readingMs('Gone. Like it never happened.', 'dodged in 8s · 2 refreshes')).toBe(3000); // 5 + 5 words
    expect(readingMs('one', '')).toBe(2000);
    expect(readingMs('', '')).toBe(2000);
    expect(readingMs('word '.repeat(60), '')).toBe(8000);
  });

  it('does not count the dots between figures', () => {
    expect(readingMs('a b', '· · ·')).toBe(2000);
    expect(readingMs('a b c d e f g h', '·')).toBe(2500);
  });
});

describe('the boxes', () => {
  const pack: RoastPack = { name: 't', spotted: [{ from: 0, lines: ['getting old'] }], checking: ['Refreshed. Is it gone?'], cleared: ['Gone. Like it never happened.'], gaveUp: ['we give up'] };
  const wrap = (): string => document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.wrap')?.className ?? '';
  const shown = (): boolean => /\bon\b/.test(wrap());
  const make = (custom: RoastPack = pack) => {
    const player = document.createElement('div');
    player.id = 'movie_player';
    document.body.append(player);
    return createOverlay({ doc: document, pack: custom, rand: () => 0, onLetItPlay: () => {} });
  };
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('"checking" tells the page how long the check lasts (its reading time, at least 3 s) and stays up for all of it', () => {
    const overlay = make();
    expect(overlay.checking(3)).toBe(3000); // 4 + 4 words read in 2.5 s: the floor
    vi.advanceTimersByTime(3400);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(200); // half a second after the check, in case it is held up
    expect(shown()).toBe(false);
  });

  it('showing "checking" again keeps the same line and is not announced again to screen readers', () => {
    const overlay = make({ ...pack, checking: ['first line here', 'second line here', 'third line here'] });
    const root = (): ShadowRoot | null | undefined => document.getElementById(HOST_ID)?.shadowRoot; // mounted on first show
    const text = (sel: string): string => root()?.querySelector(sel)?.textContent ?? '';
    overlay.checking(3);
    const line = text('.line');
    vi.advanceTimersByTime(200);
    expect(text('.voice')).toContain(line);
    const voice = root()?.querySelector('.voice') as Element;
    voice.textContent = ''; // so that being filled again would show
    for (let i = 0; i < 4; i++) {
      overlay.checking(3, true);
      vi.advanceTimersByTime(200);
      expect(text('.line')).toBe(line);
      expect(voice.textContent).toBe('');
    }
    expect(shown()).toBe(true);
  });

  it('"dodged" takes over from "checking" at once', () => {
    const overlay = make();
    overlay.checking(3);
    vi.advanceTimersByTime(3000);
    overlay.cleared(3, 2000);
    expect(shown()).toBe(true);
    expect(document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.meta')?.textContent).toMatch(/^Gone in \d+ seconds, after three refreshes\.$/);
    vi.advanceTimersByTime(3700); // its own timer, not the old one
    expect(shown()).toBe(false);
  });

  it('"dodged" stays as long as its two lines take to read', () => {
    const overlay = make();
    overlay.cleared(2, 8000); // 5 + 7 words: 3.5 s
    vi.advanceTimersByTime(3400);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(200);
    expect(shown()).toBe(false);
  });

  it('a long line of your own stays longer', () => {
    const overlay = make({ ...pack, cleared: ['one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'] });
    overlay.cleared(1, 4000); // 20 + 7 words: 7.25 s
    vi.advanceTimersByTime(7200);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(100);
    expect(shown()).toBe(false);
  });

  it('a very long line of your own sets the check, but never above 4 s', () => {
    const overlay = make({ ...pack, checking: ['word '.repeat(40).trim()] });
    expect(overlay.checking(3)).toBe(4000);
    vi.advanceTimersByTime(4400);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(200);
    expect(shown()).toBe(false);
  });

  it('a line of 10 words sets a check of 3.25 s, and 14 words reach the 4 s cap', () => {
    const long = make({ ...pack, checking: ['one two three four five six seven eight nine ten'] }); // 10 + 4 words: 4 s
    expect(long.checking(3)).toBe(4000);
    const shorter = make({ ...pack, checking: ['one two three four five six seven'] }); // 7 + 4 words: 3.25 s
    expect(shorter.checking(3)).toBe(3250);
  });

  it('"gave up" is a cover now: it stays until the ad is over, however long that takes', () => {
    const overlay = make();
    overlay.gaveUp(40);
    vi.advanceTimersByTime(600_000);
    expect(shown()).toBe(true);
    overlay.endCover();
    expect(shown()).toBe(false);
  });
});

describe('the "checking" box after a reload', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A page just reloaded in the middle of a dodge (3 refreshes so far), with a video that is not playing yet. */
  async function reloadedPage() {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    vi.stubGlobal('chrome', { storage: { local: { get: () => Promise.resolve({}), set: () => Promise.resolve() }, onChanged: { addListener: () => {}, removeListener: () => {} } } });
    document.body.innerHTML = '<div id="movie_player"><video></video></div>';
    const video = document.querySelector('video') as HTMLVideoElement;
    let paused = true;
    let frozen = false;
    let position = 0;
    let since = Date.now();
    const here = (): number => (paused ? position : frozen ? position : position + (Date.now() - since) / 1000);
    Object.defineProperties(video, {
      currentTime: { get: here, configurable: true },
      duration: { value: 600, writable: true, configurable: true },
      paused: { get: () => paused, configurable: true },
      seeking: { value: false, writable: true, configurable: true },
      muted: { value: false, writable: true, configurable: true },
    });
    video.play = () => Promise.resolve();
    const now = Date.now();
    sessionStorage.clear();
    sessionStorage.setItem('nobody-asked:run:v1', serializeState({ ...freshState('dQw4w9WgXcQ'), phase: 'awaiting', reloads: 3, awaitingSince: now, episodeStart: now - 2000 }));
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    vi.resetModules();
    await import('../src/content/index');
    const root = (): ShadowRoot | null | undefined => document.getElementById(HOST_ID)?.shadowRoot;
    return {
      shown: (): boolean => /\bon\b/.test(root()?.querySelector('.wrap')?.className ?? ''),
      meta: (): string => root()?.querySelector('.meta')?.textContent ?? '',
      line: (): string => root()?.querySelector('.line')?.textContent ?? '',
      voice: (): Element | null => root()?.querySelector('.voice') ?? null,
      /** Start or stop the video; it starts from 5 s, and keeps its place when paused. */
      play: (on: boolean): void => {
        if (!on) position = here();
        else { if (position === 0) position = 5; since = Date.now(); }
        paused = !on;
      },
      /** The video is not paused but its position stands still, as while it buffers. */
      buffer: (on: boolean): void => {
        if (on) position = here();
        else since = Date.now();
        frozen = on;
      },
    };
  }
  const advance = async (ms: number): Promise<void> => void (await vi.advanceTimersByTimeAsync(ms));

  it('waits for the video to be playing before it shows, so a slow reload does not lose it', async () => {
    const page = await reloadedPage();
    await advance(2000); // a slow reload: no video yet
    expect(page.shown()).toBe(false);
    page.play(true);
    await advance(400);
    expect(page.shown()).toBe(true);
    expect(page.meta()).toBe("That's three refreshes. Let's see if it worked.");
  });

  it('hands over to "dodged" with no moment in between where nothing is shown', async () => {
    const page = await reloadedPage();
    await advance(2000);
    page.play(true);
    const seen: boolean[] = [];
    let dodgedAfter: number | null = null;
    for (let t = 100; t <= 6000; t += 100) {
      await advance(100);
      seen.push(page.shown());
      if (/^Gone in/.test(page.meta())) {
        dodgedAfter = t;
        break;
      }
    }
    expect(dodgedAfter).not.toBeNull();
    expect(dodgedAfter as number).toBeLessThanOrEqual(3600); // the check is 3 s, plus a check or two
    const first = seen.indexOf(true);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(seen.slice(first).every(Boolean)).toBe(true); // never blank from the first box to "dodged"
  });

  it('keeps the box up while the video buffers, and hands over to "dodged" once it moves', async () => {
    const page = await reloadedPage();
    await advance(2000);
    page.play(true);
    await advance(500);
    const firstLine = page.line();
    const voice = page.voice() as Element;
    expect(voice.textContent).toContain(firstLine); // the first box is announced
    voice.textContent = '';
    page.buffer(true);
    const seen: boolean[] = [];
    for (let t = 0; t < 8000; t += 100) {
      await advance(100);
      seen.push(page.shown());
    }
    expect(seen.every(Boolean)).toBe(true); // 8 s of buffering, and never a blank moment
    expect(voice.textContent).toBe(''); // the re-shows are not announced again
    expect(page.line()).toBe(firstLine); // and keep the line
    page.buffer(false);
    let dodged = false;
    for (let t = 0; t < 3000 && !dodged; t += 100) {
      await advance(100);
      seen.push(page.shown());
      dodged = /^Gone in/.test(page.meta());
    }
    expect(dodged).toBe(true);
    expect(seen.every(Boolean)).toBe(true);
  });

  it('stops re-showing it after 30 s of a stuck video, so it cannot sit there for ever', async () => {
    const page = await reloadedPage();
    await advance(2000);
    page.play(true);
    await advance(500);
    page.buffer(true);
    await advance(40_000);
    expect(page.shown()).toBe(false);
  });

  it('shows the box again when a pause restarts the check, so the gap does not come back', async () => {
    const page = await reloadedPage();
    await advance(2000);
    page.play(true);
    await advance(1000);
    expect(page.shown()).toBe(true);
    page.play(false); // the viewer pauses: the check starts over
    await advance(5000);
    expect(page.shown()).toBe(false); // the old box has gone, nothing is being checked
    page.play(true);
    await advance(300);
    expect(page.shown()).toBe(true);
    expect(page.meta()).toBe("That's three refreshes. Let's see if it worked.");
    let dodged = false;
    for (let t = 0; t < 4000 && !dodged; t += 100) {
      await advance(100);
      dodged = /^Gone in/.test(page.meta());
    }
    expect(dodged).toBe(true);
  });
});

describe('the time on the "dodged" box', () => {
  type Changes = Record<string, { newValue?: unknown }>;
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is how long the video took to come back, without the check after it', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    const data: Record<string, unknown> = { [KEYS.settings]: { enabled: true, refreshWait: 0 } };
    const listeners = new Set<(c: Changes, a: string) => void>();
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: (keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
          set: (items: Record<string, unknown>) => { Object.assign(data, items); return Promise.resolve(); },
        },
        onChanged: { addListener: (f: (c: Changes, a: string) => void) => listeners.add(f), removeListener: (f: (c: Changes, a: string) => void) => listeners.delete(f) },
      },
    });
    document.body.innerHTML = '<div id="movie_player"><video></video></div>';
    const player = document.getElementById('movie_player') as HTMLElement;
    const video = player.querySelector('video') as HTMLVideoElement;
    let muted = false;
    const startedAt = Date.now();
    Object.defineProperties(video, {
      currentTime: { get: () => 100 + (Date.now() - startedAt) / 1000, configurable: true }, // a playing video moves
      duration: { value: 600, writable: true, configurable: true },
      paused: { value: false, writable: true, configurable: true },
      seeking: { value: false, writable: true, configurable: true },
      muted: { get: () => muted, set: (v: boolean) => void (muted = v), configurable: true },
    });
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    sessionStorage.clear();
    vi.resetModules();
    await import('../src/content/index');
    await vi.advanceTimersByTimeAsync(400);
    player.classList.add('ad-showing');
    await vi.advanceTimersByTimeAsync(300);
    // the page our refresh asked for: the old one is gone with its timers, and this one has no ad
    vi.clearAllTimers();
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    vi.resetModules();
    player.classList.remove('ad-showing');
    await import('../src/content/index');
    await vi.advanceTimersByTimeAsync(8000);
    const entry = (data[KEYS.history] as { durationMs: number; backMs: number }[])[0];
    if (entry === undefined) throw new Error('no dodge was logged');
    // the check followed the "checking" box (3 s), not the engine's fallback of 8 s
    expect(entry.durationMs - entry.backMs).toBeGreaterThanOrEqual(3000);
    expect(entry.durationMs - entry.backMs).toBeLessThan(8000);
    const meta = document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.meta')?.textContent ?? '';
    expect(meta).toMatch(new RegExp(`^Gone in ${spokenTime(Math.max(1, entry.backMs / 1000))}, after `));
  });
});
