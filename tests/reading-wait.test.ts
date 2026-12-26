// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// The wait before a refresh is long enough to read the roast on the cover (owner, 2026-12-18): the line is picked
// before the ad is spotted, and the refresh waits as long as that line takes to read, between 3 and 5 seconds.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOverlay } from '../src/content/overlay';
import { withSeen, BUILT_IN_PACKS, DEFAULT_PACK, type RoastPack } from '../src/core/roasts';
import { readingMs } from '../src/core/reading-time';
import { DEFAULT_SETTINGS, parseSettings } from '../src/core/settings';
import { KEYS } from '../src/core/storage';

describe('the "Wait before refreshing" setting', () => {
  it('is long enough to read the roast unless the viewer picks a fixed wait', () => {
    expect(DEFAULT_SETTINGS.refreshWait).toBe('read');
    expect(parseSettings({}).refreshWait).toBe('read');
    expect(parseSettings({ refreshWait: 'test' }).refreshWait).toBe('read'); // the old "find the best" becomes the new default
    for (const ms of [0, 500, 1000, 2000]) expect(parseSettings({ refreshWait: ms }).refreshWait).toBe(ms);
    expect(parseSettings({ refreshWait: 3000 }).refreshWait).toBe('read');
  });
});

describe('the roast is picked first, so the wait can fit it', () => {
  const make = (pack: RoastPack) => {
    document.body.innerHTML = '<div id="movie_player"></div>';
    return createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
  };
  const base: RoastPack = { name: 't', spotted: [{ from: 0, lines: ['short one'] }, { from: 3, lines: ['one two three four five six'] }], checking: ['c'], cleared: ['d'], gaveUp: ['g'] };
  const line = (): string => document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.line')?.textContent ?? '';

  it('gives the reading time of the line it will show for that try, with the words under it, at least 3 s and at most 5 s', () => {
    expect(make(base).prepare(0)).toBe(3000); // two words, and six allowed for the small line, are read in 2.5 s: the floor
    expect(make(base).prepare(3)).toBe(3500); // six words + six
    expect(make({ ...base, spotted: [{ from: 0, lines: ['word '.repeat(30).trim()] }] }).prepare(0)).toBe(5000);
  });

  it('then shows exactly that line', () => {
    for (const { pack } of BUILT_IN_PACKS) {
      const overlay = make(pack);
      for (const tries of [0, 1, 3, 6]) {
        const ms = overlay.prepare(tries);
        overlay.spotted(tries, 'pre');
        expect(ms).toBe(Math.min(5000, Math.max(3000, readingMs(line(), 6))));
      }
    }
  });

  it('asking again for the same try gives the same line, and a new pick follows a change of pack', () => {
    const overlay = make(base);
    expect(overlay.prepare(0)).toBe(overlay.prepare(0));
    overlay.setPack({ ...base, spotted: [{ from: 0, lines: ['one two three four five six seven eight nine ten'] }] });
    expect(overlay.prepare(0)).toBe(4500); // ten words + six
  });

  it('the default pack waits 3 to 4.25 s, depending on the line', () => {
    const overlay = make(DEFAULT_PACK);
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      seen.add(overlay.prepare(0));
      overlay.spotted(0, 'pre');
    }
    for (const ms of seen) {
      expect(ms).toBeGreaterThanOrEqual(3000);
      expect(ms).toBeLessThanOrEqual(4250);
    }
  });
});

describe('the page waits for the roast before refreshing', () => {
  type Changes = Record<string, { newValue?: unknown }>;
  let player: HTMLElement;
  const phase = (): string | undefined => (JSON.parse(sessionStorage.getItem('nobody-asked:run:v1') ?? '{}') as { phase?: string }).phase;

  async function load(settings?: Record<string, unknown>) {
    const data: Record<string, unknown> = settings === undefined ? {} : { [KEYS.settings]: settings };
    const listeners = new Set<(c: Changes, a: string) => void>();
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: (keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
          set: (items: Record<string, unknown>) => {
            const changes: Changes = {};
            for (const [k, v] of Object.entries(items)) { data[k] = v; changes[k] = { newValue: v }; }
            for (const l of listeners) l(changes, 'local');
            return Promise.resolve();
          },
        },
        onChanged: { addListener: (f: (c: Changes, a: string) => void) => listeners.add(f), removeListener: (f: (c: Changes, a: string) => void) => listeners.delete(f) },
      },
    });
    document.body.innerHTML = '<div id="movie_player"><video></video></div>';
    player = document.getElementById('movie_player') as HTMLElement;
    const video = player.querySelector('video') as HTMLVideoElement;
    let muted = false;
    Object.defineProperties(video, {
      currentTime: { value: 100, writable: true, configurable: true },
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
    return { video, set: (items: Record<string, unknown>) => (chrome as unknown as { storage: { local: { set: (i: Record<string, unknown>) => Promise<void> } } }).storage.local.set(items) };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'debug').mockImplementation(() => {});
  });
  afterEach(() => {
    player?.classList.remove('ad-showing');
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The line on the cover and how long it takes to read, as the extension counts it. */
  const coverWait = (): number => {
    const root = document.getElementById('nobody-asked-overlay')?.shadowRoot;
    return Math.min(5000, Math.max(3000, readingMs(root?.querySelector('.line')?.textContent ?? '', 6)));
  };

  it('mutes at once and refreshes once the roast on the cover can be read', async () => {
    const { video } = await load();
    player.classList.add('ad-showing');
    await vi.advanceTimersByTimeAsync(100);
    expect(video.muted).toBe(true);
    const wait = coverWait();
    expect(wait).toBeGreaterThanOrEqual(3000);
    await vi.advanceTimersByTimeAsync(wait - 300);
    expect(phase()).toBe('dodging');
    await vi.advanceTimersByTimeAsync(500);
    expect(phase()).toBe('awaiting');
  });

  it('follows the line for another pack too', async () => {
    await load({ ...DEFAULT_SETTINGS, packChoice: 'american' });
    player.classList.add('ad-showing');
    await vi.advanceTimersByTimeAsync(100);
    const wait = coverWait();
    await vi.advanceTimersByTimeAsync(wait - 300);
    expect(phase()).toBe('dodging');
    await vi.advanceTimersByTimeAsync(500);
    expect(phase()).toBe('awaiting');
  });

  it('still honours a fixed wait the viewer picked', async () => {
    await load({ ...DEFAULT_SETTINGS, refreshWait: 500 });
    player.classList.add('ad-showing');
    await vi.advanceTimersByTimeAsync(800);
    expect(phase()).toBe('awaiting');
  });
});

describe('the cover and the small boxes', () => {
  const pack: RoastPack = { name: 't', spotted: [{ from: 0, lines: ['line A here', 'line B here'] }], checking: ['c'], cleared: ['d'], gaveUp: ['g'] };
  const root = (): ShadowRoot | null | undefined => document.getElementById('nobody-asked-overlay')?.shadowRoot;
  const text = (sel: string): string => root()?.querySelector(sel)?.textContent ?? '';
  const make = () => {
    document.body.innerHTML = '<div id="movie_player"></div>';
    return createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
  };
  beforeEach(() => sessionStorage.clear());

  it('the cover says a refresh is coming, and the covered modes say until when', () => {
    const overlay = make();
    overlay.spotted(0, 'pre');
    expect(text('.meta')).toBe("It'll refresh in a moment.");
    overlay.spotted(0, 'pre', true);
    expect(text('.meta')).toBe("It's muted and hidden until it's over.");
    overlay.spotted(0, 'pre', true, 'full-screen');
    expect(text('.meta')).toBe("It won't refresh in full screen. The ad stays hidden until it ends.");
  });

  it('the wait counts those words too, at most 5 s (YouTube offers Skip at 5 s)', () => {
    const overlay = make();
    expect(overlay.prepare(0)).toBe(Math.min(5000, Math.max(3000, readingMs('line A here', 6))));
    overlay.setPack({ ...pack, spotted: [{ from: 0, lines: ['word '.repeat(30).trim()] }] });
    expect(overlay.prepare(0)).toBe(5000);
  });

  it('the small boxes let clicks through to the player; only the cover takes them', () => {
    make().checking(1);
    const css = root()?.querySelector('style')?.textContent ?? '';
    // pointer-events is inherited: the card takes whatever its box takes
    expect(css).not.toMatch(/\.card \{[^}]*pointer-events/);
    expect(css).toMatch(/\.wrap \{[^}]*pointer-events: none/);
    expect(css).toMatch(/\.wrap\.cover \{[^}]*pointer-events: auto/);
  });

  it('why the refresh is waiting is announced even on a later try', () => {
    vi.useFakeTimers();
    const overlay = make();
    overlay.spotted(3, 'mid');
    vi.advanceTimersByTime(200);
    expect(text('.voice')).toBe('');
    overlay.held();
    vi.advanceTimersByTime(200);
    expect(text('.voice')).toContain("It won't refresh until");
    vi.useRealTimers();
  });

  it('the next page does not open with the roast the last page showed', () => {
    let seen: number[] = [];
    const page = () => createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay: () => {}, memory: { get: () => seen, add: (line, lines) => void (seen = withSeen(seen, line, lines)) } });
    const first = page();
    first.prepare(1);
    first.spotted(1, 'pre');
    const shown = text('.line');
    const next = page(); // the page after the refresh
    next.prepare(2);
    next.spotted(2, 'pre');
    expect(text('.line')).not.toBe(shown);
  });
});

describe('the cover keeps the line the wait was set for', () => {
  const pack: RoastPack = { name: 't', spotted: [{ from: 0, lines: ['first tier one', 'first tier two'] }, { from: 3, lines: ['later tier line'] }], checking: ['c'], cleared: ['d'], gaveUp: ['g'] };
  it('even when the try number changed in between (the episode was reset)', () => {
    document.body.innerHTML = '<div id="movie_player"></div>';
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.prepare(3);
    overlay.spotted(0, 'pre');
    expect(document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.line')?.textContent).toBe('later tier line');
  });

  it('the waiting message is only for the cover', () => {
    document.body.innerHTML = '<div id="movie_player"></div>';
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.checking(1);
    overlay.held(); // a toast, not the cover: nothing to say
    expect(document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.meta')?.textContent).not.toMatch(/waiting/i);
  });
});
