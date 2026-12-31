// @vitest-environment jsdom
// What a tester found by trying to break Settings, the popup and the welcome page of 0.17.0 before it went out
//: double clicks, two tabs at once, slow storage, and things that change meanwhile.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PACK } from '../src/core/roasts';
import { KEYS, memoryStore, type KeyValueStore } from '../src/core/storage';
import { mountOptions, STATUS_MS } from '../src/options/page';
import { mountPopup } from '../src/popup/page';
import { DEMO_STEP_MS, mountWelcome } from '../src/welcome/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const stats = { dodged: 77, refreshes: 216, secondsDodged: 2214, longestFight: 23, gaveUp: 0, covered: 4, since: 5 };
const settled = (): Promise<void> => new Promise((r) => setTimeout(r, 5));
const choose = (id: string, checked = true): void => {
  $<HTMLInputElement>(id).checked = checked;
  $(id).dispatchEvent(new Event('change', { bubbles: true }));
};
const type = (id: string, value: string): void => {
  $<HTMLInputElement>(id).value = value;
  $(id).dispatchEvent(new Event('input', { bubbles: true }));
};
const press = (node: HTMLElement | null, detail: number): void => void node?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));

async function options(store: KeyValueStore, over = {}) {
  document.body.innerHTML = '<main id="app"></main>';
  const canvas = document.createElement('canvas');
  canvas.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true })) as unknown as HTMLCanvasElement['getContext'];
  canvas.toBlob = ((cb: (b: Blob) => void) => cb(new Blob(['x'], { type: 'image/png' }))) as HTMLCanvasElement['toBlob'];
  const openUrl = vi.fn();
  await mountOptions(document, {
    store, version: '9', browser: 'T', download: vi.fn(), copyImage: () => Promise.resolve(), copyText: () => Promise.resolve(),
    openUrl, readFile: () => Promise.resolve('{}'), confirm: () => true, makeCanvas: () => canvas, ...over,
  });
  return { openUrl };
}
let stop: (() => void) | undefined;
beforeEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState(null, '', window.location.pathname);
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
});

describe('a double click does one thing', () => {
  it('"Turn back on" does not let the next ad play as well', async () => {
    const store = memoryStore({ [KEYS.settings]: { enabled: false }, [KEYS.stats]: stats });
    document.body.innerHTML = '<main id="app"></main>';
    stop = await mountPopup(document, { store, version: '1', openOptions: vi.fn(), openWelcome: vi.fn() });
    press($('turn-on'), 1);
    press($('skip-next'), 2); // the second click lands on whatever is there by then
    await settled();
    expect(store.data[KEYS.settings]).toMatchObject({ enabled: true });
    expect(store.data[KEYS.skipNext]).toBeUndefined();
    // a hand that moved in between: the browser counts two single clicks, but the button had only just come
    press($('skip-next'), 1);
    expect(store.data[KEYS.skipNext]).toBeUndefined();
    // a moment later one click works, and so does the keyboard (which counts as none), at once
    await new Promise((r) => setTimeout(r, 520));
    press($('skip-next'), 1);
    expect(typeof store.data[KEYS.skipNext]).toBe('number');
    $('skip-next').click();
    expect(store.data[KEYS.skipNext]).toBe('undone');
  });
  it('a first click that hit nothing (its button was just being redrawn) does not cost the second one', async () => {
    const store = memoryStore({ [KEYS.stats]: stats });
    document.body.innerHTML = '<main id="app"></main>';
    stop = await mountPopup(document, { store, version: '1', openOptions: vi.fn(), openWelcome: vi.fn() });
    press(document.querySelector('.actions'), 1);
    press($('skip-next'), 2);
    expect(typeof store.data[KEYS.skipNext]).toBe('number');
  });
  it('a post button opens its site once', async () => {
    const { openUrl } = await options(memoryStore({ [KEYS.stats]: stats }));
    press($('post-x'), 1);
    press($('post-x'), 2);
    await settled();
    expect(openUrl).toHaveBeenCalledTimes(1);
  });
});

describe('the welcome page hears what was chosen in Settings', () => {
  const welcome = async (initial = {}) => {
    const store = memoryStore(initial);
    document.body.innerHTML = '<main id="app"></main>';
    await mountWelcome(document, { store, openOptions: vi.fn(), closeTab: vi.fn() });
    return store;
  };
  const line = (): string => $('nobody-asked-overlay').shadowRoot?.querySelector('.line')?.textContent ?? '';
  it('the mode and the jokes', async () => {
    const store = await welcome();
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open Settings');
    button?.focus();
    await store.set({ [KEYS.settings]: { mode: 'cover', packChoice: 'custom' }, [KEYS.customPack]: { ...DEFAULT_PACK, spotted: [{ from: 0, lines: ['Hi Ad.'] }] } });
    expect($('ready').textContent).toContain('covers it with one dry line until it ends');
    expect($('no-refresh')).toBeNull();
    expect(document.activeElement).toBe($('demo')); // what the keyboard was on is gone
    $('demo').click();
    expect(line()).toBe('Hi Ad.');
  });
  it('but not in the middle of the demo: right after it', async () => {
    vi.useFakeTimers();
    const store = await welcome();
    $('demo').click();
    const stage = $('movie_player');
    await store.set({ [KEYS.settings]: { enabled: false } });
    expect($('movie_player')).toBe(stage);
    expect(document.querySelector('h1')?.textContent).toBe("It's already on.");
    await vi.advanceTimersByTimeAsync(DEMO_STEP_MS * 2 + 5000);
    expect(document.querySelector('h1')?.textContent).toBe("It's switched off.");
  });
  it('a change of something it does not speak of leaves the page alone', async () => {
    const store = await welcome();
    const heading = document.querySelector('h1');
    await store.set({ [KEYS.settings]: { sound: true } });
    expect(document.querySelector('h1')).toBe(heading);
  });
});

/** Storage as the browser has it: what is written is there at once, but the page that wrote it gets its answer `ms` later, or a no. */
const slow = (initial: Record<string, unknown>) => {
  const inner = memoryStore(initial);
  const how = { ms: 0, fail: false };
  const store: KeyValueStore = {
    get: (keys) => inner.get(keys),
    subscribe: (fn) => inner.subscribe(fn),
    set: async (items) => {
      const fail = how.fail;
      how.fail = false;
      if (!fail) await inner.set(items);
      if (how.ms > 0) await new Promise((r) => setTimeout(r, how.ms));
      if (fail) throw new Error('no');
    },
  };
  return { store, inner, how };
};

describe('two pages, slow storage', () => {
  it('two Settings tabs that change something in the same moment end up showing what is stored', async () => {
    // the browser's order: ours is on its way when we hear of theirs, and ours was written last
    const listeners: ((key: string, value: unknown) => void)[] = [];
    const data: Record<string, unknown> = {};
    await options({
      get: () => Promise.resolve({}),
      set: (items) => { Object.assign(data, items); return Promise.resolve(); },
      subscribe: (fn) => { listeners.push(fn); return () => {}; },
    });
    choose('card-date');
    const ours = data[KEYS.settings] as object;
    for (const value of [{ ...ours, cardDate: false, enabled: false }, ours]) for (const fn of listeners) fn(KEYS.settings, value);
    expect($<HTMLInputElement>('enabled').checked).toBe(true);
    expect($<HTMLInputElement>('card-date').checked).toBe(true);
  });
  it('switching off elsewhere while a pack is being saved is not undone by the next change here', async () => {
    const { store, inner, how } = slow({});
    await options(store);
    how.ms = 40;
    $('save-pack').click();
    await settled();
    await inner.set({ [KEYS.settings]: { ...(inner.data[KEYS.settings] as object), enabled: false } });
    await vi.waitFor(() => expect($('status').textContent).toContain('is saved'));
    expect($<HTMLInputElement>('enabled').checked).toBe(false);
    choose('sound');
    await settled();
    expect(inner.data[KEYS.settings]).toMatchObject({ enabled: false, sound: true, packChoice: 'custom' });
  });
  it('what is typed while a pack is being saved still counts as not saved', async () => {
    const { store, how } = slow({});
    await options(store);
    how.ms = 40;
    $('save-pack').click();
    await settled();
    type('pack-name', 'My packZZZ');
    await vi.waitFor(() => expect($('status').textContent).toContain('is saved'));
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
  });
  it('a pack saved in another tab reaches the editor here, also after one was saved here', async () => {
    const store = memoryStore();
    await options(store);
    type('pack-name', 'Mine');
    $('save-pack').click();
    await vi.waitFor(() => expect($('status').textContent).toContain('is saved'));
    await store.set({ [KEYS.customPack]: { ...DEFAULT_PACK, name: 'Theirs' } });
    expect($<HTMLInputElement>('pack-name').value).toBe('Theirs');
  });
  it('two tabs saving a pack: the newer one is shown, and not replaced without a question', async () => {
    const confirm = vi.fn(() => false);
    const { store, inner, how } = slow({});
    await options(store, { confirm });
    type('pack-name', 'Aye');
    how.ms = 40;
    $('save-pack').click();
    await settled();
    await inner.set({ [KEYS.customPack]: { ...DEFAULT_PACK, name: 'Bee' } });
    await vi.waitFor(() => expect($('status').textContent).toContain('is saved'));
    expect($('pack-custom').closest('.pack-card')?.querySelector('.help')?.textContent).toBe('Bee');
    type('pack-name', 'Aye again');
    $('save-pack').click();
    await settled();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(inner.data[KEYS.customPack]).toMatchObject({ name: 'Bee' });
  });
  it.each(['reset-stats', 'clear-history'])('%s: an ad saved a moment later is shown', async (id) => {
    const ad = { at: Date.now() - 1000, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 9000, adSeconds: 15, resumeDeltaSec: null };
    const { store, inner, how } = slow({ [KEYS.stats]: stats, [KEYS.history]: [ad] });
    await options(store);
    how.ms = 40;
    $(id).click();
    await settled();
    await inner.set(id === 'reset-stats' ? { [KEYS.stats]: { ...stats, dodged: 1, since: Date.now() + 5 } } : { [KEYS.history]: [{ ...ad, at: Date.now() + 5 }] });
    await vi.waitFor(() => expect($('status').textContent).toMatch(/back to zero|gone/));
    expect($(id === 'reset-stats' ? 'stat-dodged' : 'hist-episodes').textContent).toBe('1');
    expect($(id === 'reset-stats' ? 'stats-filled' : 'history-filled').hidden).toBe(false);
  });
  // (Until 0.17.4 the next change wrote the failed one too, with everything else this page thought was set: that is how two
  // tabs could undo each other's changes. Now a change writes itself only.)
  it('a change that failed is put back, and the next one is saved without it', async () => {
    const { store, inner, how } = slow({});
    await options(store);
    how.ms = 30;
    how.fail = true;
    choose('enabled', false);
    choose('sound');
    await vi.waitFor(() => expect($('status').textContent).toContain("didn't save"));
    await settled();
    expect(inner.data[KEYS.settings]).toMatchObject({ enabled: true, sound: true });
    expect($<HTMLInputElement>('enabled').checked).toBe(true);
    expect($<HTMLInputElement>('sound').checked).toBe(true);
  });
  it('the picture and the words in a post say the same, also when an ad is dodged in between', async () => {
    const store = memoryStore({ [KEYS.stats]: stats });
    const { openUrl } = await options(store, { copyImage: () => store.set({ [KEYS.stats]: { ...stats, dodged: 78 } }) });
    $('post-x').click();
    await vi.waitFor(() => expect(openUrl).toHaveBeenCalled());
    expect(decodeURIComponent(String(openUrl.mock.calls[0]?.[0]))).toContain('dodged 77 YouTube ads');
  });
});

describe('smaller things', () => {
  it('"Stats & Sharing" in the popup opens that page once', async () => {
    const store = memoryStore({ [KEYS.jump]: { section: 'stats', at: Date.now() } });
    await options(store);
    expect($('stats').hasAttribute('hidden')).toBe(false);
    await settled();
    expect(store.data[KEYS.jump]).toBe(0);
  });
  it('also in a new tab, when Settings is open in another window and hears of it first', async () => {
    const store = memoryStore();
    await options(store); // the tab that was open already
    await store.set({ [KEYS.jump]: { section: 'stats', at: Date.now() } });
    await settled();
    window.history.replaceState(null, '', window.location.pathname);
    await options(store); // the one that the popup opens
    expect($('stats').hasAttribute('hidden')).toBe(false);
  });
  it('and not for hours after the clock was put back', async () => {
    await options(memoryStore({ [KEYS.jump]: { section: 'stats', at: Date.now() + 3_600_000 } }));
    expect($('overview').hasAttribute('hidden')).toBe(false);
  });
  const load = (file: File): void => {
    Object.defineProperty($('import-file'), 'files', { value: [file], configurable: true });
    $('import-file').dispatchEvent(new Event('change'));
  };
  it('the fullest pack the editor allows can be loaded again', async () => {
    const lines = Array.from({ length: 60 }, () => '\u0939'.repeat(120)); // a Hindi letter: three bytes
    const full = { name: 'Full', spotted: Array.from({ length: 12 }, (_, i) => ({ from: i, lines })), checking: lines, cleared: lines, gaveUp: lines };
    const file = new File([JSON.stringify(full, null, 2)], 'p.json');
    expect(file.size).toBeGreaterThan(300_000);
    await options(memoryStore(), { readFile: () => Promise.resolve(JSON.stringify(full)) });
    load(file);
    await vi.waitFor(() => expect($('status').textContent).toContain('"Full" is in the editor.'));
  });
  it('a file the browser keeps to itself is not explained in its words', async () => {
    await options(memoryStore(), { readFile: () => Promise.reject(new Error('The requested file could not be read, typically due to permission problems')) });
    load(new File(['x'], 'p.json'));
    await vi.waitFor(() => expect($('status').textContent).toBe("That didn't import. That file can't be read."));
  });
  it('a message that goes away under the keyboard gives it back to where it was', async () => {
    await options(memoryStore());
    vi.useFakeTimers();
    $('pack-british').focus();
    choose('pack-british');
    document.querySelector<HTMLElement>('.status-close')?.focus();
    await vi.advanceTimersByTimeAsync(STATUS_MS.ok + 10);
    expect($('status').textContent).toBe('');
    expect(document.activeElement?.tagName).not.toBe('BODY');
  });
  it('past midnight "Today" turns into "Yesterday" while the page is looked at', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 28, 23, 59, 0) });
    const ad = { at: new Date(2026, 11, 28, 23, 0).getTime(), kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 9000, adSeconds: 15, resumeDeltaSec: null };
    await options(memoryStore({ [KEYS.history]: [ad] }));
    expect(document.querySelector('.day h4')?.textContent).toBe('Today');
    await vi.advanceTimersByTimeAsync(62_000);
    expect(document.querySelector('.day h4')?.textContent).toBe('Yesterday');
  });
});
