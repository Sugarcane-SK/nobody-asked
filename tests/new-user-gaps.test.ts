// @vitest-environment jsdom
// Things that worked but told nobody, found by walking through every screen as a first-time user (2026-12-25, 0.15.4).
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseFlag, SKIP_MAX_AGE_MS } from '../src/core/live';
import { DEFAULT_SETTINGS, parseSettings } from '../src/core/settings';
import { EMPTY_STATS } from '../src/core/stats';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountOptions, type PageDeps } from '../src/options/page';
import { receiptLines, shareText } from '../src/options/stats-card';
import { mountPopup } from '../src/popup/page';
import { mountWelcome } from '../src/welcome/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const change = (id: string, set: (n: HTMLInputElement) => void): void => {
  set($<HTMLInputElement>(id));
  $(id).dispatchEvent(new Event('change', { bubbles: true }));
};
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const guide = (name: string): string => readFileSync(`docs/${name}.md`, 'utf8').replace(/\s+/g, ' ');
const stats = { ...EMPTY_STATS, dodged: 28, refreshes: 61, longestFight: 6, gaveUp: 1, since: 1 };
const episode = (i: number) => ({ at: 1_790_000_000_000 + i * 60_000, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 5000, adSeconds: 15, resumeDeltaSec: null });

beforeEach(() => void (document.body.innerHTML = '<main id="app"></main>'));
afterEach(() => vi.useRealTimers());

async function options(stored: Record<string, unknown> = {}, over: Partial<PageDeps> = {}) {
  const store = memoryStore({ [KEYS.stats]: stats, ...stored });
  const copied: string[] = [];
  const opened: string[] = [];
  await mountOptions(document, {
    store, version: '1', browser: 'test', download: () => {}, copyImage: async () => {}, copyText: async (t: string) => void copied.push(t),
    openUrl: (u: string) => void opened.push(u), readFile: async () => '', confirm: () => true,
    makeCanvas: () => Object.assign(document.createElement('canvas'), { getContext: () => null, toBlob: (done: (b: Blob) => void) => done(new Blob(['png'])) }),
    ...over,
  } as unknown as PageDeps);
  return { store, copied, opened };
}

describe('1. the words of the post are on the page before anything is posted', () => {
  const shown = (): string => $('post-text').textContent ?? '';
  it('they are exactly what Copy text copies and what a post button opens', async () => {
    const { copied, opened } = await options({ [KEYS.settings]: { cardRoast: 'Nice try.' } });
    expect(shown()).toBe(shareText(stats, 'Nice try.'));
    $('copy-share-text').click();
    $('post-x').click();
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(copied).toEqual([shown()]);
    expect(new URL(opened[0] ?? '').searchParams.get('text')).toBe(shown());
  });
  it('they follow the roast, its box and the count', async () => {
    const { store } = await options({ [KEYS.settings]: { cardRoast: 'Nice try.' } });
    change('roast-in-text', (n) => (n.checked = false));
    expect(shown()).toBe("I've dodged 28 YouTube ads. Nobody asked.");
    change('roast-in-text', (n) => (n.checked = true));
    expect(shown()).toContain('Nice try.');
    change('card-roast', (n) => (n.value = ''));
    expect(shown()).not.toContain('Nice try.');
    await store.set({ [KEYS.stats]: { ...stats, dodged: 29 } });
    expect(shown()).toContain("I've dodged 29");
  });
  it('a screen reader hears them on every button that takes them away', async () => {
    await options();
    for (const id of ['copy-share-text', 'post-x', 'post-linkedin', 'post-reddit']) expect($(id).getAttribute('aria-describedby'), id).toBe('post-text');
  });
  it('a roast is shown as plain text', async () => {
    await options({ [KEYS.settings]: { cardRoast: '<img src=x>' } });
    expect($('post-text').querySelector('img')).toBeNull();
    expect(shown()).toContain('<img src=x>');
  });
});

describe('2. "Times surrendered" can be taken off the receipt like the other lines', () => {
  it('is there unless switched off', () => {
    expect(parseSettings({}).cardGaveUp).toBe(true);
    expect(parseSettings({ cardGaveUp: false }).cardGaveUp).toBe(false);
    expect(receiptLines(stats).map(([l]) => l)).toContain('Times surrendered');
    expect(receiptLines(stats, { gaveUp: false }).map(([l]) => l)).not.toContain('Times surrendered');
  });
  it('has a box, which is saved', async () => {
    const { store } = await options();
    expect($<HTMLInputElement>('card-gave-up').checked).toBe(true);
    expect($('card-gave-up').closest('label')?.textContent).toBe('Times surrendered');
    change('card-gave-up', (n) => (n.checked = false));
    await settle();
    expect(store.data[KEYS.settings]).toEqual({ ...DEFAULT_SETTINGS, cardGaveUp: false });
  });
  it('the box is only there for the card that has the line', async () => {
    await options({ [KEYS.settings]: { cardStyle: 'classic' } });
    const box = $('card-gave-up').closest('label') as HTMLElement;
    expect(box.hidden).toBe(true);
    change('card-receipt', (n) => (n.checked = true));
    expect(box.hidden).toBe(false);
    change('card-minimal', (n) => (n.checked = true));
    expect(box.hidden).toBe(true);
  });
  it('hidden means gone on the real page too: the stylesheet lays boxes out itself, which beats "hidden"', () => {
    expect(readFileSync('src/options/options.css', 'utf8')).toContain('[hidden]:not([hidden="until-found"]) { display: none !important; }');
  });
});

it('3. Incognito: says the browser has to allow it first, and where', async () => {
  await options({}, { incognito: { allowed: () => Promise.resolve(false), open: () => Promise.resolve() } });
  const help = $('work-private').closest('.setting')?.querySelector('.help')?.textContent ?? '';
  expect(help).toContain('Only your browser can change this');
  expect(help).toContain('"Allow in Incognito"');
});

describe('4. "Let the next ad play" says when it runs out', () => {
  it('with the time, which is the moment it really stops counting', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 25, 14, 5, 0) });
    const store = memoryStore();
    const stop = await mountPopup(document, { store, version: '1', openOptions: () => {}, openWelcome: () => {} } as Parameters<typeof mountPopup>[1]);
    expect($('skip-next').textContent).toBe('Let the next ad play');
    $('skip-next').click();
    const until = new Date(2026, 11, 25, 14, 35, 0);
    const time = until.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    expect($('skip-next').textContent).toBe(`The next ad will play if it turns up before ${time}. Undo`);
    expect(parseFlag(store.data[KEYS.skipNext], until.getTime())).toBe(true);
    expect(parseFlag(store.data[KEYS.skipNext], until.getTime() + 1)).toBe(false);
    expect(SKIP_MAX_AGE_MS).toBe(30 * 60_000);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect($('skip-next').textContent).toContain(time); // still true ten minutes later
    $('skip-next').click();
    expect($('skip-next').textContent).toBe('Let the next ad play');
    stop();
  });
});

describe('5. the history says when it shows only part of the log', () => {
  it.each([[10, true], [11, false], [100, false]])('%i ads logged', async (many, hidden) => {
    await options({ [KEYS.history]: Array.from({ length: many }, (_, i) => episode(i)) });
    expect(document.querySelectorAll('#history-list li')).toHaveLength(10);
    expect($('history-more').hidden).toBe(hidden);
    if (!hidden) expect($('history-shown').textContent).toBe('These are the newest 10. Export history has them all.');
  });
});

describe('6. light or dark is mentioned where a new user looks', () => {
  it('on the welcome page', async () => {
    await mountWelcome(document, { store: memoryStore(), openOptions: () => {}, closeTab: () => {} });
    expect($('good-to-know').textContent).toContain('Light or dark? Pick one in Settings');
  });
  it.each(['install-chrome', 'install-firefox', 'test-by-hand'])('in %s', (name) => expect(guide(name)).toContain('"Light or dark"'));
});

it('7. says that removing the extension deletes everything, and what can be kept', async () => {
  await options();
  expect($('about').textContent).toContain('Settings, stats, history and your own roasts live in this browser only. Removing the extension deletes them.');
  expect($('about').textContent).toContain('You can save your history and your roasts as files, but only the roasts can be loaded again.');
});

describe('8. the guides say how to open the popup without a mouse', () => {
  it('Chrome: its own shortcuts page', () => {
    for (const name of ['install-chrome', 'test-by-hand']) expect(guide(name)).toMatch(/chrome:\/\/extensions\/shortcuts.{0,60}"Activate the extension"/);
  });
  it('Firefox lists only add-ons with shortcuts of their own there, so: through the toolbar', () => {
    for (const name of ['install-firefox', 'test-by-hand']) expect(guide(name)).toMatch(/Ctrl\+L.{0,20}Tab.{0,60}arrow keys/);
  });
});
