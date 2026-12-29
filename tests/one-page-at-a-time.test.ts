/** @vitest-environment jsdom */
// The layout of 26 December 2026: Settings one page at a time, the popup as one slip with the status on top,
// the card's choices beside the ways to send it, a box for each day, and a demo whose steps light up.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_EPISODES, type EpisodeRecord } from '../src/core/history';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountOptions, type PageDeps } from '../src/options/page';
import { mountPopup } from '../src/popup/page';
import { DEMO_STEP_MS, mountWelcome } from '../src/welcome/page';

const css = (f: string): string => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const OPTIONS = css('src/options/options.css');
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const STATS = { dodged: 74, refreshes: 210, secondsDodged: 3187, longestFight: 23, gaveUp: 0, covered: 4, since: 1 };
const ad = (over: Partial<EpisodeRecord> = {}): EpisodeRecord => ({ at: Date.now() - 1000, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 20_000, adSeconds: 15, resumeDeltaSec: null, ...over });

async function mount(data: Record<string, unknown> = { [KEYS.stats]: STATS, [KEYS.history]: [ad()] }, over: Partial<PageDeps> = {}) {
  document.body.innerHTML = '<main id="app"></main>';
  const canvas = document.createElement('canvas');
  canvas.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true })) as unknown as HTMLCanvasElement['getContext'];
  const store = memoryStore(data);
  await mountOptions(document, {
    incognito: { allowed: () => Promise.resolve(true), open: () => Promise.resolve() }, store, download: vi.fn(), copyImage: () => Promise.resolve(), copyText: () => Promise.resolve(), shareImage: () => Promise.resolve(), version: '9.9.9', browser: 'T', openUrl: vi.fn(), readFile: () => Promise.resolve('{}'), confirm: () => true, makeCanvas: () => canvas, ...over });
  return store;
}
const open = (): string[] => [...document.querySelectorAll('.content > section')].filter((s) => !s.hasAttribute('hidden')).map((s) => s.id);
const marked = (): (string | null)[] => [...document.querySelectorAll('.side a[aria-current="page"]')].map((a) => a.textContent);
const link = (id: string): HTMLAnchorElement => document.querySelector(`.side a[href="#${id}"]`) as HTMLAnchorElement;
beforeEach(() => window.history.replaceState(null, '', window.location.pathname));

describe('Settings, one page at a time', () => {
  it('starts on the first page, with only that one open and marked', async () => {
    await mount();
    expect(open()).toEqual(['overview']);
    expect(marked()).toEqual(['What It Does']);
  });
  it('the menu opens a page, marks it, puts it in the address and takes the keyboard there', async () => {
    await mount();
    link('history').click();
    expect(open()).toEqual(['history']);
    expect(marked()).toEqual(['Dodge History']);
    expect(window.location.hash).toBe('#history');
    expect(document.activeElement).toBe($('history').querySelector('h2'));
    expect(document.title).toBe('Dodge History, Nobody Asked settings');
  });
  it('the title the keyboard is taken to has no frame round it: it isn\'t something to press. Everything that is keeps its frame', () => {
    expect(OPTIONS).toMatch(/\nh2:focus-visible \{ outline: none; \}/);
    expect(OPTIONS).toMatch(/\n:focus-visible \{ outline: 2px solid var\(--accent\); outline-offset: 2px; \}/);
  });
  it('Back goes to the page before', async () => {
    await mount();
    link('roasts').click();
    link('about').click();
    window.history.back();
    await vi.waitFor(() => expect(open()).toEqual(['roasts']));
    expect(marked()).toEqual(['Roasts']);
  });
  it('an address with a page in it opens that page, and a made-up one opens the first', async () => {
    window.history.replaceState(null, '', '#stats');
    await mount();
    expect(open()).toEqual(['stats']);
    window.history.replaceState(null, '', '#status');
    await mount();
    expect(open()).toEqual(['overview']);
  });
  it('a click that asks for a new tab is left to the browser', async () => {
    await mount();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    link('stats').addEventListener('click', (e) => { expect(e.defaultPrevented).toBe(false); });
    document.querySelector('nav')!.parentElement!.addEventListener('click', (e) => { expect(e.defaultPrevented).toBe(false); e.preventDefault(); }, { once: true });
    link('stats').dispatchEvent(click);
    expect(open()).toEqual(['overview']);
  });
  it('the page that is already open is not put in the history again', async () => {
    await mount();
    link('stats').click();
    const before = window.history.length;
    link('stats').click();
    expect(window.history.length).toBe(before);
  });
  it('"find on page" can look inside the closed pages, and opens the one it finds something on', async () => {
    await mount();
    expect($('about').getAttribute('hidden')).toBe('until-found');
    $('about').dispatchEvent(new Event('beforematch', { bubbles: true }));
    expect(open()).toEqual(['about']);
    expect(marked()).toEqual(['About & Privacy']);
    // the browser is about to go to the words it found, so the keyboard isn't pulled to the heading
    expect(document.activeElement).not.toBe($('about').querySelector('h2'));
  });
  it('a closed page takes no room, whichever way the browser hides it', () => {
    expect(OPTIONS).toMatch(/section\[hidden\] \{ padding: 0;/);
  });
  it('what was typed into the pack editor is still there after a look at another page', async () => {
    await mount();
    link('roasts').click();
    const box = $<HTMLTextAreaElement>('cleared');
    box.value = 'my own words';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    link('stats').click();
    link('roasts').click();
    expect($<HTMLTextAreaElement>('cleared').value).toBe('my own words');
  });
  it('the popup can ask an open Settings for a page', async () => {
    const store = await mount();
    await store.set({ [KEYS.jump]: { section: 'stats', at: Date.now() } });
    expect(open()).toEqual(['stats']);
    await store.set({ [KEYS.jump]: { section: 'history', at: Date.now() - 60_000 } });
    expect(open()).toEqual(['stats']);
  });
  it('nothing that could be pressed or filled in before has gone', async () => {
    await mount();
    const ids = ['enabled', 'mode-refresh', 'mode-cover', 'fs-cover', 'fs-refresh', 'refresh-wait', 'max-reloads', 'theme-light', 'theme-dark', 'theme-auto', 'sound', 'work-private',
      'card-receipt', 'card-classic', 'card-minimal', 'card-date', 'card-ad-time', 'card-refreshes', 'card-longest', 'card-gave-up', 'card-roast', 'roast-on-card', 'roast-in-text', 'copy-card', 'share-image', 'download-card', 'copy-share-text', 'post-x', 'post-linkedin', 'post-reddit', 'reset-stats',
      'pack-custom', 'pack-name', 'add-tier', 'remove-tier-0', 'checking', 'cleared', 'gaveUp', 'save-pack', 'preview-line', 'start-mild', 'start-edgy', 'export-pack', 'import-btn', 'import-file',
      'show-more', 'export-history', 'copy-summary', 'clear-history', 'report-problem', 'replay-tour'];
    expect(ids.filter((id) => document.querySelectorAll(`#${id}`).length !== 1)).toEqual([]);
  });
});

// People may not see that the menu is for pressing (owner, 26 December 2026): a way on at the foot of every page
describe('Previous and Next', () => {
  const turns = (): (string | null)[] => [...document.querySelectorAll('.pager a:not([hidden])')].map((a) => a.textContent);
  const press = (which: 'previous' | 'next'): void => document.querySelector<HTMLElement>(`.pager .${which}`)?.click();
  it('name the pages on either side, and there is none before the first or after the last', async () => {
    await mount();
    expect(turns()).toEqual(['NextStats & Sharing']);
    link('roasts').click();
    expect(turns()).toEqual(['PreviousStats & Sharing', 'NextDodge History']);
    link('about').click();
    expect(turns()).toEqual(['PreviousDodge History']);
  });
  it('Next goes through all five, and Previous all the way back', async () => {
    await mount();
    const seen = [open()[0]];
    for (let i = 0; i < 4; i += 1) { press('next'); seen.push(open()[0]); }
    expect(seen).toEqual(['overview', 'stats', 'roasts', 'history', 'about']);
    for (let i = 0; i < 4; i += 1) press('previous');
    expect(open()).toEqual(['overview']);
  });
  it('they work like the menu: the address, the mark in it, the keyboard, and Back', async () => {
    await mount();
    press('next');
    expect(window.location.hash).toBe('#stats');
    expect(marked()).toEqual(['Stats & Sharing']);
    expect(document.activeElement).toBe($('stats').querySelector('h2'));
    window.history.back();
    await vi.waitFor(() => expect(open()).toEqual(['overview']));
    expect(turns()).toEqual(['NextStats & Sharing']);
  });
  it('they come after what is on the page, in reading order, and say what they are', async () => {
    await mount();
    link('stats').click();
    const pager = document.querySelector('.pager') as HTMLElement;
    expect(pager.tagName).toBe('NAV');
    expect(pager.getAttribute('aria-label')).toBe('Previous and next page');
    expect($('stats').compareDocumentPosition(pager) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect([...pager.querySelectorAll('a')].map((a) => a.className)).toEqual(['previous', 'next']);
  });
  it('they answer: a red edge and arrow when pointed at, solid red with white words while pressed', () => {
    expect(OPTIONS).toMatch(/\.pager a:hover, \.pager a:hover::after \{ border-color: var\(--accent\); \}/);
    expect(OPTIONS).toMatch(/\.pager a:active \{ background: var\(--accent-fill\); border-color: var\(--accent-fill\); \}/);
    expect(OPTIONS).toMatch(/\.pager a:active, \.pager a:active span \{ color: #fff; \}/);
  });
  it('Next is on the right, one alone is as wide as the boxes above it, and in a narrow window they stand in the order the keyboard takes them', () => {
    expect(OPTIONS).toMatch(/\.pager \.next \{ grid-column: 2; \}/);
    expect(OPTIONS).toMatch(/\.pager \[hidden\] \+ \.next, \.pager \.previous:has\(\+ \[hidden\]\) \{ grid-column: 1 \/ -1; \}/);
    expect(OPTIONS).toMatch(/@media \(max-width: 480px\) \{[\s\S]*?\.pager \.next \{ grid-column: 1; \}/);
    expect(OPTIONS).not.toMatch(/\.pager[^{]*\{[^}]*(?<!b)order:/);
  });
});

// found by the independent review of this build
describe('Settings, the corners', () => {
  it('Back takes the keyboard to the page it opens', async () => {
    await mount();
    link('roasts').click();
    link('about').click();
    window.history.back();
    await vi.waitFor(() => expect(open()).toEqual(['roasts']));
    expect(document.activeElement).toBe($('roasts').querySelector('h2'));
  });
  it('a page named in the address wins over what the popup asked for a moment ago', async () => {
    window.history.replaceState(null, '', '#roasts');
    await mount({ [KEYS.jump]: { section: 'stats', at: Date.now() } });
    expect(open()).toEqual(['roasts']);
  });
  it('closing a message after moving to another page keeps the keyboard on the open one', async () => {
    await mount();
    link('history').click();
    $('export-history').focus();
    $('export-history').click();
    link('about').click();
    document.querySelector<HTMLElement>('.status-close')?.click();
    expect(document.activeElement).toBe($('about').querySelector('h2'));
  });
  it('something hidden is really hidden, whatever else its class says', async () => {
    await mount({ [KEYS.stats]: { ...STATS, dodged: 0, secondsDodged: 0 } });
    expect($('time-hint').hidden).toBe(true);
    expect(OPTIONS).toMatch(/\[hidden\]:not\(\[hidden="until-found"\]\) \{ display: none !important; \}/);
  });
  it('an ad that only came back after midnight is no new ad for that day', async () => {
    await mount({ [KEYS.history]: [ad({ at: Date.now() - 26 * 3600e3 }), ad({ again: true })] });
    expect([...document.querySelectorAll('.day-count')].map((c) => c.textContent)).toEqual(['1 ad']);
  });
});

describe('the boxes', () => {
  it('no box lies in another box', async () => {
    await mount();
    expect(document.querySelectorAll(':is(.panel, .ledger, .told) :is(.panel, .ledger, .told)')).toHaveLength(0);
  });
  it('Stats: what is on the card beside sending it, and the numbers with their own small print and Reset', async () => {
    await mount();
    expect($('stats-filled').querySelector('.ledger')?.contains($('reset-stats'))).toBe(true);
    expect($('stats-filled').querySelector('.ledger')?.contains($('time-hint'))).toBe(true);
    const [choices, send] = [...document.querySelectorAll('#stats .pair > .panel')];
    expect(document.querySelectorAll('#stats .pair > .panel')).toHaveLength(2);
    expect(choices?.querySelector('h3')?.textContent).toBe("What's on It");
    expect(choices?.contains($('card-roast'))).toBe(true);
    expect(send?.querySelector('h3')?.textContent).toBe('Send It');
    for (const id of ['post-text', 'copy-share-text', 'post-reddit']) expect(send?.contains($(id)), id).toBe(true);
  });
  it('History: a box for each day, with how many ads it had', async () => {
    const day = (back: number, h: number): number => { const d = new Date(); d.setDate(d.getDate() - back); d.setHours(h, 0, 0, 0); return d.getTime(); };
    await mount({ [KEYS.history]: [ad({ at: day(2, 9) }), ad({ at: day(1, 10) }), ad({ at: day(1, 11) }), ad({ at: day(1, 11) + 5, again: true })] });
    expect(document.querySelectorAll('#history-list > ul.panel')).toHaveLength(2);
    // the same ad coming back is not another ad
    expect([...document.querySelectorAll('#history-list .day-count')].map((n) => n.textContent)).toEqual(['2 ads', '1 ad']);
  });
  it('a day counts all its ads, not only those on show, and the oldest says nothing once older ones have been dropped', async () => {
    const noon = new Date(2026, 0, 5, 12).getTime();
    await mount({ [KEYS.history]: Array.from({ length: 30 }, (_, i) => ad({ at: noon + i })) });
    expect(document.querySelectorAll('#history-list li')).toHaveLength(10);
    expect(document.querySelector('.day-count')?.textContent).toBe('30 ads');
    await mount({ [KEYS.history]: Array.from({ length: MAX_EPISODES }, (_, i) => ad({ at: noon + i })) });
    expect(document.querySelector('.day-count')).toBeNull();
  });
  it('History and About end in rows: a name, a few words and one button, which says what it does by itself too', async () => {
    await mount();
    for (const [id, name] of [['export-history', 'Export history'], ['copy-summary', 'Copy summary'], ['clear-history', 'Clear history'], ['report-problem', 'Copy report'], ['replay-tour', 'Open the welcome page again']] as const) {
      expect($(id).closest('.setting')?.querySelector('b')?.textContent, id).toBeTruthy();
      expect($(id).getAttribute('aria-label') ?? $(id).textContent, id).toBe(name);
    }
  });
  it('the pack editor is a box you open, and starts with something to start from', async () => {
    await mount();
    expect($('editor').className).toBe('panel');
    expect($('start-mild').compareDocumentPosition($('pack-name')) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
});

describe('the popup is one slip', () => {
  let stop = (): void => {};
  afterEach(() => stop());
  const popup = async (data: Record<string, unknown> = { [KEYS.stats]: STATS }) => {
    document.body.innerHTML = '<main id="app" class="popup"></main>';
    const store = memoryStore(data);
    stop = await mountPopup(document, { store, openOptions: vi.fn(), openWelcome: vi.fn(), version: '1' });
    return store;
  };
  const order = (...ids: string[]): boolean => ids.every((id, i) => i === 0 || ($(ids[i - 1] as string).compareDocumentPosition($(id)) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  it('says whether it works first, then the numbers, then the one button', async () => {
    await popup();
    const slip = document.querySelector('.slip');
    for (const id of ['status', 'count', 'skip-next']) expect(slip?.contains($(id)), id).toBe(true);
    expect(order('enabled', 'status', 'count', 'skip-next', 'pack')).toBe(true);
    expect(slip?.contains($('pack'))).toBe(false);
  });
  it('the line a screen reader follows stays the same one when the popup is drawn again', async () => {
    const store = await popup();
    const line = $('status');
    await store.set({ [KEYS.settings]: { enabled: false } });
    expect($('status')).toBe(line);
    expect(line.isConnected).toBe(true);
    expect($('turn-on').closest('.slip')).not.toBeNull();
  });
  it('before the first ad it is the same slip', async () => {
    await popup({});
    expect(document.querySelector('.slip')?.contains($('first-run'))).toBe(true);
  });
});

describe('the welcome demo lights up its steps', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const welcome = async (settings: Record<string, unknown> = {}) => {
    document.body.innerHTML = '<main id="app"></main>';
    await mountWelcome(document, { store: memoryStore({ [KEYS.settings]: settings }), openOptions: vi.fn(), closeTab: vi.fn() });
  };
  const lit = (): number[] => [...document.querySelectorAll('.steps li')].flatMap((li, i) => (li.getAttribute('aria-current') === 'step' ? [i + 1] : []));
  it.each([[{}], [{ mode: 'cover' }]])('one after the other, and none before or after (%o)', async (settings) => {
    await welcome(settings);
    expect(lit()).toEqual([]);
    $('demo').click();
    expect(lit()).toEqual([1]);
    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect(lit()).toEqual([2]);
    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect(lit()).toEqual([3]);
    vi.advanceTimersByTime(DEMO_STEP_MS * 3);
    expect(lit()).toEqual([]);
  });
  it.each([[{}], [{ mode: 'cover' }]])('played again straight away, the first step stays lit until the second (%o)', async (settings) => {
    await welcome(settings);
    $('demo').click();
    vi.advanceTimersByTime(DEMO_STEP_MS * 2);
    while ($('demo').hasAttribute('aria-disabled')) vi.advanceTimersByTime(100);
    vi.advanceTimersByTime(DEMO_STEP_MS / 2);
    $('demo').click();
    vi.advanceTimersByTime(DEMO_STEP_MS - 100);
    expect(lit()).toEqual([1]);
  });
  it('brings the steps into view as well as the ad, and the ad last, so that one always shows', async () => {
    const seen: string[] = [];
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) { seen.push(this.id || this.className); };
    await welcome();
    $('demo').click();
    expect(seen).toEqual(['steps', 'movie_player']);
  });
  it('the lit step can be told apart in high contrast', () => {
    expect(css('src/welcome/welcome.css')).toMatch(/@media \(forced-colors: active\) \{ \.steps li\[aria-current\] \{ border-top-color: Highlight; \} \}/);
  });
  it('step 3 is true at the moment it lights up: the ad has gone', async () => {
    await welcome();
    $('demo').click();
    vi.advanceTimersByTime(DEMO_STEP_MS * 2);
    expect(lit()).toEqual([3]);
    expect(document.querySelector<HTMLElement>('.fake-ad')?.hidden).toBe(true);
    expect(document.querySelectorAll('.steps li')[2]?.textContent).toMatch(/^Gone\?/);
  });
  it('stopping the demo puts the lights out', async () => {
    await welcome();
    $('demo').click();
    document.querySelector('#movie_player [id]')?.shadowRoot?.querySelector('button')?.click();
    expect(lit()).toEqual([]);
  });
  it('keeps every note from before, sorted under three names', async () => {
    await welcome();
    expect([...document.querySelectorAll('#good-to-know h3')].map((h) => h.textContent)).toEqual(['First Things', 'Make It Yours', 'Small Print']);
    expect(document.querySelectorAll('#good-to-know li')).toHaveLength(11); // (the tenth: full screen, since 0.17.0; the eleventh: what it keeps, since 0.17.3)
    await welcome({ mode: 'cover' });
    expect(document.querySelectorAll('#good-to-know li')).toHaveLength(11);
  });
});
