// @vitest-environment jsdom
// The same round as fixes-0174.test.ts: what was wrong in Settings, the popup and the welcome page. The tests of a fault failed on 0.17.3.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { summarize, summaryText, type EpisodeRecord } from '../src/core/history';
import { DEFAULT_PACK } from '../src/core/roasts';
import { KEYS, memoryStore, type KeyValueStore } from '../src/core/storage';
import { historyWords } from '../src/options/history-words';
import { mountOptions } from '../src/options/page';
import { mountPopup } from '../src/popup/page';
import { DEMO_STEP_MS, mountWelcome } from '../src/welcome/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const stats = { dodged: 77, refreshes: 216, secondsDodged: 2214, longestFight: 23, gaveUp: 0, covered: 4, since: 5 };
const choose = (id: string, checked = true, doc = document): void => {
  const box = doc.getElementById(id) as HTMLInputElement;
  box.checked = checked;
  box.dispatchEvent(new (doc.defaultView ?? window).Event('change', { bubbles: true }));
};
const type = (field: HTMLElement, value: string): void => {
  (field as HTMLInputElement).value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
};
async function options(store: KeyValueStore, doc = document): Promise<void> {
  doc.body.innerHTML = '<main id="app"></main>';
  const canvas = doc.createElement('canvas');
  canvas.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
  await mountOptions(doc, { store, version: '9', browser: 'T', download: vi.fn(), copyImage: () => Promise.resolve(), copyText: () => Promise.resolve(), openUrl: vi.fn(), readFile: () => Promise.resolve('{}'), confirm: () => true, makeCanvas: () => canvas });
}
/** A store that takes its time, as on a slow computer. Everything it does stays in order. */
const slow = (inner: ReturnType<typeof memoryStore>, ms: number): KeyValueStore => {
  let line: Promise<unknown> = Promise.resolve();
  const later = <T>(act: () => Promise<T>): Promise<T> => {
    const turn = line.then(() => new Promise((r) => setTimeout(r, ms))).then(act);
    line = turn.catch(() => {});
    return turn;
  };
  return { get: (k) => later(() => inner.get(k)), set: (i) => later(() => inner.set(i)), subscribe: inner.subscribe };
};

beforeEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState(null, '', window.location.pathname);
});
let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Settings', () => {
  it('two tabs that change different things in the same instant both keep their change', async () => {
    // the browser's locks, shared by the extension's pages
    let line: Promise<unknown> = Promise.resolve();
    const locks = { request: (_name: string, act: () => Promise<void>) => { const turn = line.then(act); line = turn.catch(() => {}); return turn; } };
    vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: locks } }));
    // what one page writes is there at once, but the other hears of it a moment later
    const store = memoryStore();
    const page = (): KeyValueStore => ({ get: store.get, set: store.set, subscribe: (hear) => store.subscribe((key, value) => void setTimeout(() => hear(key, value), 10)) });
    const other = document.implementation.createHTMLDocument('second tab');
    Object.defineProperty(other, 'defaultView', { value: window });
    await options(page());
    await options(page(), other);
    choose('sound');
    choose('mode-cover', true, other);
    await new Promise((r) => setTimeout(r, 60));
    expect(store.data[KEYS.settings]).toMatchObject({ sound: true, mode: 'cover' });
    for (const doc of [document, other]) expect([(doc.getElementById('sound') as HTMLInputElement).checked, (doc.getElementById('mode-cover') as HTMLInputElement).checked]).toEqual([true, true]);
  });

  const editor = async (): Promise<ReturnType<typeof memoryStore>> => {
    const store = memoryStore({ [KEYS.stats]: stats });
    await options(store);
    $<HTMLDetailsElement>('editor').open = true;
    return store;
  };
  it('what is wrong stays written under the box until it is put right', async () => {
    await editor();
    vi.useFakeTimers();
    type($('checking'), '');
    $('save-pack').click();
    await vi.advanceTimersByTimeAsync(11_000); // the message at the bottom has gone
    expect($('status').textContent).toBe('');
    const box = $('checking');
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect($(box.getAttribute('aria-describedby') ?? '').textContent).toContain('Right after a refresh');
    expect(box.closest('label')?.nextElementSibling).toBe($('wrong-note'));
    expect(box.closest('label')?.contains($('wrong-note'))).toBe(false);
    type(box, 'Checking.');
    expect([box.hasAttribute('aria-invalid'), box.hasAttribute('aria-describedby'), $('wrong-note')]).toEqual([false, false, null]);
    expect(readFileSync('src/options/options.css', 'utf8')).toMatch(/\[aria-invalid='true'\] \{ border-color: var\(--accent\)/);
  });
  it('a new group is ready to be written in, and one that goes is said to be gone', async () => {
    await editor();
    $('add-tier').click();
    const from = document.querySelector<HTMLInputElement>('.tier:last-child .from');
    expect(document.activeElement).toBe(from);
    if (from) type(from, '0');
    $('save-pack').click();
    expect($('wrong-note')).not.toBeNull();
    const count = document.querySelectorAll('.tier').length;
    $(`remove-tier-${count - 1}`).click();
    expect($('status').textContent).toBe(`Group ${count} is gone.`);
    expect($('wrong-note')).toBeNull();
  });
  it('where a roast line goes is asked once there is one', async () => {
    await editor();
    const where = $('roast-on-card').closest('.checks') as HTMLElement;
    expect(where.hidden).toBe(true);
    const list = $<HTMLSelectElement>('card-roast');
    list.value = DEFAULT_PACK.cleared[0] as string;
    list.dispatchEvent(new Event('change'));
    expect(where.hidden).toBe(false);
  });
  it('headings go down one step at a time, and no page sits further to the right than another', async () => {
    await editor();
    const levels = [...$('roasts').querySelectorAll('h2, h3, h4')].map((h) => Number(h.tagName[1]));
    levels.forEach((level, i) => expect(level - (levels[i - 1] ?? 1)).toBeLessThanOrEqual(1));
    expect(readFileSync('src/options/options.css', 'utf8')).toMatch(/@media \(min-width: 801px\) \{ html \{ scrollbar-gutter: stable; \} \}/);
  });
});

describe('the history in sentences', () => {
  const log = (cleared: number, left: number, gaveUp: number): EpisodeRecord[] =>
    [...Array(cleared).fill('cleared'), ...Array(left).fill('left'), ...Array(gaveUp).fill('gave-up')].map((outcome, i) => ({ at: 1_767_000_000_000 + i * 1000, kind: 'pre', outcome, reloads: 2, durationMs: 22_000, adSeconds: 15, resumeDeltaSec: null }));
  const main = (l: EpisodeRecord[]): string => historyWords(summarize(l), l).main;
  it('writes its numbers one way, and leaves no ad out', () => {
    expect(main(log(8, 2, 10))).toContain('It tried to dodge 20. It got rid of 8, and 2 were cut short. Nothing came of the other 10.');
    expect(main(log(4, 1, 1))).toContain('It tried to dodge six. It got rid of four, and one was cut short. Nothing came of the other one.');
    expect(main(log(9, 1, 1))).toContain('It tried to dodge 11. It got rid of 9, and one was cut short. Nothing came of the other one.');
    expect(main(log(4, 2, 0))).not.toContain('Nothing came of');
    expect(main(log(8, 0, 4))).toContain('It tried to dodge 12 and got rid of 8.');
    expect(summaryText(summarize(log(8, 0, 4)), '9')).toContain('It tried to dodge 12 and got rid of 8, which is 67%.');
  });
});

describe('the popup', () => {
  it('the switch stays where it was put, also where storage is slow', async () => {
    const inner = memoryStore({ [KEYS.settings]: { enabled: true }, [KEYS.stats]: stats });
    const store = slow(inner, 0);
    document.body.innerHTML = '<main id="app"></main>';
    stop = await mountPopup(document, { store: { ...store, set: (i) => slow(inner, 30).set(i) }, version: '1', openOptions: vi.fn(), openWelcome: vi.fn() });
    const seen: boolean[] = [];
    choose('enabled', false);
    await new Promise((r) => setTimeout(r, 15));
    choose('enabled', true);
    for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 5)); seen.push($<HTMLInputElement>('enabled').checked); }
    expect(new Set(seen)).toEqual(new Set([true]));
    expect(inner.data[KEYS.settings]).toMatchObject({ enabled: true });
    // and a change from elsewhere is still taken
    await inner.set({ [KEYS.settings]: { enabled: false } });
    expect($<HTMLInputElement>('enabled').checked).toBe(false);
  });
  it('its dot does not pulse for ever', () => expect(readFileSync('src/popup/popup.css', 'utf8')).not.toContain('infinite'));
});

describe('the welcome page', () => {
  const mount = async (initial = {}) => {
    document.body.innerHTML = '<main id="app"></main>';
    const store = memoryStore(initial);
    await mountWelcome(document, { store, openOptions: vi.fn(), closeTab: vi.fn() });
    return store;
  };
  it('the demo ends with a sentence that says how long a real one takes', async () => {
    vi.useFakeTimers();
    await mount();
    $('demo').click();
    vi.advanceTimersByTime(DEMO_STEP_MS * 2);
    expect($('demo-note').textContent).toBe('That was the quick version. A real one usually takes ten to fifteen seconds.');
  });
  it('says what is kept in the same words as About & Privacy', async () => {
    await mount();
    expect($('good-to-know').textContent).toContain('when each one came, how long it was, what happened to it, and why one was only covered');
  });
  it('what "Let this one play" does stays to be read, also when Settings changed during the demo', async () => {
    vi.useFakeTimers();
    const store = await mount();
    $('demo').click();
    await store.set({ [KEYS.settings]: { mode: 'cover' } });
    document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('button')?.click();
    await vi.advanceTimersByTimeAsync(100);
    expect($('demo-note').textContent).toContain('That\'s the "Let this one play" button.');
    $('demo').click();
    expect($('demo-note').textContent).toBe('This is the real cover, on a pretend ad.');
  });
});
