// @vitest-environment jsdom
// Fixes for the P3/P4 bug hunt findings on the options page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PACK } from '../src/core/roasts';
import { KEYS, memoryStore, type KeyValueStore } from '../src/core/storage';
import { mountOptions, type PageDeps } from '../src/options/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`#${id} missing`);
  return node as T;
};
const toggle = (id: string, checked: boolean): void => {
  const node = $<HTMLInputElement>(id);
  node.checked = checked;
  node.dispatchEvent(new Event('change', { bubbles: true }));
};
const pack = (over: Record<string, unknown> = {}) => ({
  name: 'Mine',
  spotted: [{ from: 0, lines: ['hey'] }],
  checking: ['hm'],
  cleared: ['yes'],
  gaveUp: ['no'],
  ...over,
});
const chooseFile = (): void => {
  const input = $<HTMLInputElement>('import-file');
  Object.defineProperty(input, 'files', { configurable: true, value: [new File(['x'], 'pack.json')] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
};
const tick = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function mount(initial: Record<string, unknown> = {}, over: Partial<PageDeps> = {}) {
  document.body.innerHTML = '<main id="app"></main>';
  const store = memoryStore(initial);
  const opened: string[] = [];
  const drawn: string[] = [];
  const confirms: string[] = [];
  const copiedText: string[] = [];
  const canvas = document.createElement('canvas');
  canvas.getContext = (() => ({
    fillStyle: '', font: '', textAlign: 'left', textBaseline: 'alphabetic',
    fillRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, bezierCurveTo: () => {}, arc: () => {}, arcTo: () => {}, closePath: () => {}, fill: () => {}, stroke: () => {},
    fillText: (t: string) => void drawn.push(t),
    measureText: () => ({ width: 0 }),
  })) as unknown as HTMLCanvasElement['getContext'];
  canvas.toBlob = ((cb: (b: Blob | null) => void) => cb(new Blob(['png'], { type: 'image/png' }))) as HTMLCanvasElement['toBlob'];
  const deps: PageDeps = {
    store,
    download: () => {},
    copyImage: () => Promise.resolve(),
    copyText: (t) => {
      copiedText.push(t);
      return Promise.resolve();
    },
    version: '9.9.9',
    browser: 'TestBrowser/1.0',
    openUrl: (url) => void opened.push(url),
    readFile: () => Promise.resolve('{}'),
    confirm: (m) => {
      confirms.push(m);
      return true;
    },
    makeCanvas: () => canvas,
    ...over,
  };
  await mountOptions(document, deps);
  return { store, opened, drawn, confirms, copiedText };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('P4-1: a roast line with half an emoji in it', () => {
  // JSON text with a \ud83d escape and no low half: valid JSON, passes the pack validator
  const json = '{"name":"S","spotted":[{"from":0,"lines":["half \\ud83d emoji"]}],"checking":["a"],"cleared":["b"],"gaveUp":["c"]}';
  const pickBrokenLine = async (): Promise<void> => {
    chooseFile();
    await vi.waitFor(() => expect($('status').textContent).toContain('is in the editor'));
    $('save-pack').click();
    await vi.waitFor(() => expect($('status').textContent).toContain('is saved'));
    const select = $<HTMLSelectElement>('card-roast');
    select.value = 'half \ud83d emoji';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    toggle('roast-in-text', true);
  };

  it.each(['post-x', 'post-linkedin', 'post-reddit'])('%s still opens the site', async (id) => {
    const { opened } = await mount({}, { readFile: () => Promise.resolve(json) });
    await pickBrokenLine();
    $(id).click();
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect($('status').textContent).not.toContain("didn't save");
    // the broken half is replaced by the standard "unknown character" mark, the rest is kept
    expect(decodeURIComponent(opened[0] ?? '')).toContain('half � emoji');
  });

  it('copies well-formed text too', async () => {
    const { copiedText } = await mount({}, { readFile: () => Promise.resolve(json) });
    await pickBrokenLine();
    $('copy-share-text').click();
    await vi.waitFor(() => expect(copiedText).toHaveLength(1));
    expect(copiedText[0]).toContain('half � emoji');
  });
});

describe('P4-2: "In use" marks the pack that really runs', () => {
  const checkedPack = (): string | undefined =>
    [...document.querySelectorAll<HTMLInputElement>('input[name="pack-choice"]')].find((r) => r.checked)?.value;

  it('marks the mild pack when the choice is "custom" but the saved pack cannot be read', async () => {
    await mount({ [KEYS.settings]: { packChoice: 'custom' }, [KEYS.customPack]: { name: 'old layout' } });
    expect($('custom-note').textContent).toContain("isn't using it");
    expect($<HTMLInputElement>('pack-custom').checked).toBe(false);
    expect(checkedPack()).toBe('mild');
  });

  it('marks the mild pack when the choice is "custom" and nothing is saved', async () => {
    await mount({ [KEYS.settings]: { packChoice: 'custom' } });
    expect(checkedPack()).toBe('mild');
  });

  it('moves the mark when the saved pack disappears or comes back while the page is open', async () => {
    const { store } = await mount({ [KEYS.settings]: { packChoice: 'custom' }, [KEYS.customPack]: pack() });
    expect(checkedPack()).toBe('custom');
    await store.set({ [KEYS.customPack]: { name: 'broken' } });
    expect(checkedPack()).toBe('mild');
    await store.set({ [KEYS.customPack]: pack() });
    expect(checkedPack()).toBe('custom');
  });

  it('does not rewrite the stored choice just because the pack is unreadable', async () => {
    const { store } = await mount({ [KEYS.settings]: { packChoice: 'custom' }, [KEYS.customPack]: { name: 'old layout' } });
    await tick();
    expect((store.data[KEYS.settings] as { packChoice: string }).packChoice).toBe('custom');
  });
});

describe('P4-3: "Add tier" at the limit', () => {
  it('is disabled from the first paint when the saved pack already has twelve tiers', async () => {
    const spotted = Array.from({ length: 12 }, (_, i) => ({ from: i, lines: [`line ${i}`] }));
    await mount({ [KEYS.customPack]: pack({ spotted }) });
    expect(document.querySelectorAll('.tier')).toHaveLength(12);
    expect($<HTMLButtonElement>('add-tier').disabled).toBe(true);
  });

  it('is enabled on load below the limit', async () => {
    await mount({ [KEYS.customPack]: pack() });
    expect($<HTMLButtonElement>('add-tier').disabled).toBe(false);
  });
});

describe('P4-4: an imported pack that has not been saved is protected', () => {
  const leave = (): Event => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event;
  };
  const imported = async (over: Partial<PageDeps> = {}, initial: Record<string, unknown> = {}) => {
    const mounted = await mount(initial, { readFile: () => Promise.resolve(JSON.stringify(pack({ name: 'Imported' }))), ...over });
    chooseFile();
    await vi.waitFor(() => expect($('status').textContent).toContain("It isn't saved until you press Save pack"));
    return mounted;
  };

  it('asks before the tab is closed or reloaded', async () => {
    await imported();
    expect(leave().defaultPrevented).toBe(true);
  });

  it('asks before "Start from" replaces it, and keeps it on a no', async () => {
    const confirm = vi.fn(() => false);
    await imported({ confirm });
    $('start-mild').click();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect($<HTMLInputElement>('pack-name').value).toBe('Imported');
  });

  it('asks before a second import replaces it', async () => {
    const confirm = vi.fn(() => false);
    await imported({ confirm });
    chooseFile();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  });

  it('stops asking once the imported pack is saved', async () => {
    const { confirms } = await imported();
    $('save-pack').click();
    await vi.waitFor(() => expect($('status').textContent).toContain('"Imported" is saved'));
    expect(leave().defaultPrevented).toBe(false);
    $('start-mild').click();
    expect(confirms).toHaveLength(0);
  });

  it('does not ask when the imported file is the pack that is already saved: nothing would be lost', async () => {
    const { confirms } = await imported({}, { [KEYS.customPack]: pack({ name: 'Imported' }) });
    expect(leave().defaultPrevented).toBe(false);
    $('start-mild').click();
    expect(confirms).toHaveLength(0);
  });
});

describe('P4-5: the pack name box shows what Save stores', () => {
  const type = (id: string, value: string): void => {
    const node = $<HTMLInputElement>(id);
    node.value = value;
    node.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const storedName = (store: { data: Record<string, unknown> }): string => (store.data[KEYS.customPack] as { name: string }).name;

  it('a name with a tab and a hidden character is cleaned in the box and stored exactly as the box shows', async () => {
    const { store } = await mount();
    type('pack-name', 'Ta\tb\u0001s');
    $('save-pack').click();
    await vi.waitFor(() => expect($('status').textContent).toContain('"Ta bs" is saved'));
    expect($<HTMLInputElement>('pack-name').value).toBe('Ta bs');
    expect(storedName(store)).toBe('Ta bs');
    // and the cleaned name is the saved state: nothing is left "unsaved"
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(false);
  });

  it('the exported file carries the name the box shows', async () => {
    const files: Blob[] = [];
    await mount({}, { download: (_name, blob) => void files.push(blob) });
    type('pack-name', 'Ta\tb\u0001s');
    $('export-pack').click();
    await vi.waitFor(() => expect(files).toHaveLength(1));
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(files[0] as Blob);
    });
    expect((JSON.parse(text) as { name: string }).name).toBe($<HTMLInputElement>('pack-name').value);
  });

  // The data layer now refuses such a name in a file and cleans one read from storage, so these two
  // pin the whole chain: whatever it decides, the box and the stored name agree.
  it('an imported name with a line break never ends up stored differently from the box', async () => {
    const { store } = await mount({}, { readFile: () => Promise.resolve(JSON.stringify(pack({ name: 'Line\nBreak' }))) });
    chooseFile();
    await vi.waitFor(() => expect($('status').textContent).toMatch(/is in the editor|didn't import/));
    $('save-pack').click();
    await vi.waitFor(() => expect($('status').textContent).toContain('is saved'));
    expect(storedName(store)).toBe($<HTMLInputElement>('pack-name').value);
  });

  it('a stored name with a line break is shown and re-saved the same way', async () => {
    const { store } = await mount({ [KEYS.customPack]: pack({ name: 'Line\nBreak' }) });
    const shown = $<HTMLInputElement>('pack-name').value;
    expect(shown).not.toBe('');
    $('save-pack').click();
    await vi.waitFor(() => expect($('status').textContent).toContain('is saved'));
    expect(storedName(store)).toBe(shown);
  });
});

describe('P4-6: odd stored values are printed plainly', () => {
  const entry = (over: Record<string, unknown> = {}) => ({ at: 1_700_000_000_000, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 5000, adSeconds: 15, ...over });
  const pageText = (): string => document.body.textContent ?? '';

  // (a time no calendar has is tested with the diary: tests/history-diary.test.ts)
  // The data layer may drop such an entry before the page sees it; either way nothing odd is printed.
  it('a stored history entry with an out-of-range time never prints "Invalid Date"', async () => {
    await mount({ [KEYS.history]: [entry({ at: 9e15 }), entry()] });
    const rows = [...$('history-list').querySelectorAll('li')];
    expect(rows.length).toBeGreaterThan(0);
    expect(pageText()).not.toContain('Invalid Date');
  });

  it('huge stored counts never appear in exponent form on the page or the card', async () => {
    const { drawn, copiedText } = await mount({
      [KEYS.stats]: { dodged: 1e21, refreshes: 1e22, secondsDodged: 1e30, longestFight: 1e23, gaveUp: 1e24, covered: 1e25 },
      [KEYS.history]: [entry({ reloads: 1e21, durationMs: 1e40, adSeconds: 1e22 }), entry()],
    });
    expect($('stat-dodged').textContent).toMatch(/^[\d,]+$/);
    expect(pageText()).not.toMatch(/\de\+\d/);
    expect(pageText()).not.toContain('Infinity');
    expect(drawn.join('|')).not.toMatch(/\de\+\d/);
    for (const style of ['classic', 'minimal']) {
      drawn.length = 0;
      toggle(`card-${style}`, true);
      expect(drawn.length).toBeGreaterThan(0);
      expect(drawn.join('|')).not.toMatch(/\de\+\d/);
    }
    $('copy-share-text').click();
    await vi.waitFor(() => expect(copiedText).toHaveLength(1));
    expect(copiedText[0]).toMatch(/^I've dodged [\d,]+ YouTube ads/);
  });
});

describe('P3-06: reset and clear take the lock the page script uses', () => {
  const STATS = { dodged: 14, refreshes: 20, secondsDodged: 100, longestFight: 5, gaveUp: 1, covered: 0, since: 1000 };
  const OLD = [
    { at: 1000, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 5000, adSeconds: 15 },
    { at: 2000, kind: 'mid', outcome: 'gave-up', reloads: 5, durationMs: 9000, adSeconds: null },
  ];
  const setLocks = (value: unknown): void => void Object.defineProperty(navigator, 'locks', { configurable: true, value });
  afterEach(() => {
    delete (navigator as unknown as { locks?: unknown }).locks;
  });

  /** Records the order of lock and write, like a real lock manager would enforce it. */
  const recordingLocks = (events: string[]) => ({
    request: vi.fn(async (name: string, run: () => Promise<void>) => {
      events.push(`lock ${name}`);
      await run();
      events.push(`unlock ${name}`);
    }),
  });
  const spyOnWrites = (store: KeyValueStore, events: string[]): void => {
    const set = store.set.bind(store);
    store.set = (items) => {
      events.push(`set ${Object.keys(items).join(',')}`);
      return set(items);
    };
  };

  it('Reset stats writes inside "nobody-asked:stats"', async () => {
    const events: string[] = [];
    setLocks(recordingLocks(events));
    const { store } = await mount({ [KEYS.stats]: STATS });
    spyOnWrites(store, events);
    $('reset-stats').click();
    await vi.waitFor(() => expect($('status').textContent).toContain('Your numbers are back to zero.'));
    // then the remembered milestone is cleared, also under its own lock, so the next round numbers are marked again
    expect(events).toEqual(['lock nobody-asked:stats', 'set stats,statsCleared', 'unlock nobody-asked:stats', 'lock nobody-asked:milestone', 'set milestone', 'unlock nobody-asked:milestone']);
    expect(store.data[KEYS.stats]).toMatchObject({ dodged: 0 });
  });

  it('Clear history writes inside "nobody-asked:history"', async () => {
    const events: string[] = [];
    setLocks(recordingLocks(events));
    const { store } = await mount({ [KEYS.history]: OLD });
    spyOnWrites(store, events);
    $('clear-history').click();
    await vi.waitFor(() => expect($('status').textContent).toContain("The history's gone."));
    expect(events).toEqual(['lock nobody-asked:history', 'set history,historyCleared', 'unlock nobody-asked:history']);
    expect(store.data[KEYS.history]).toEqual([]);
  });

  it('still resets when the lock manager refuses', async () => {
    setLocks({ request: vi.fn(() => Promise.reject(new Error('no locks here'))) });
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.history]: OLD });
    $('reset-stats').click();
    await vi.waitFor(() => expect($('status').textContent).toContain('Your numbers are back to zero.'));
    expect(store.data[KEYS.stats]).toMatchObject({ dodged: 0 });
    $('clear-history').click();
    await vi.waitFor(() => expect($('status').textContent).toContain("The history's gone."));
    expect(store.data[KEYS.history]).toEqual([]);
  });

  it('does not write twice when the write itself fails inside the lock', async () => {
    setLocks({ request: (_name: string, run: () => Promise<void>) => run() });
    const { store } = await mount({ [KEYS.stats]: STATS });
    const set = vi.fn(() => Promise.reject(new Error('disk full')));
    store.set = set;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    $('reset-stats').click();
    await vi.waitFor(() => expect($('status').textContent).toContain("That didn't save."));
    expect(set).toHaveBeenCalledTimes(1);
    expect($('stat-dodged').textContent).toBe('14');
    vi.restoreAllMocks();
  });
});

describe('P4-S1: a late storage echo does not undo a newer change', () => {
  /** Like the browser: the write lands at once, the change event arrives later. */
  function delayedStore(initial: Record<string, unknown> = {}) {
    const data: Record<string, unknown> = { ...initial };
    const listeners = new Set<(key: string, value: unknown) => void>();
    const waiting: (() => void)[] = [];
    const store: KeyValueStore = {
      get: (keys) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
      set(items) {
        for (const [key, value] of Object.entries(items)) {
          data[key] = value;
          const copy = structuredClone(value);
          waiting.push(() => listeners.forEach((l) => l(key, copy)));
        }
        return Promise.resolve();
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    return { store, data, waiting, deliver: (n = waiting.length): void => void waiting.splice(0, n).forEach((send) => send()) };
  }
  const stored = (data: Record<string, unknown>) => data[KEYS.settings] as Record<string, unknown>;

  it('keeps the second of two quick changes when the first one echoes back, and saves all three', async () => {
    const slow = delayedStore();
    await mount({}, { store: slow.store });
    toggle('sound', true);
    toggle('enabled', false);
    await tick(0);
    expect(slow.waiting).toHaveLength(2);
    slow.deliver(1); // the echo of "sound on" only: it still says enabled
    expect($<HTMLInputElement>('enabled').checked).toBe(false);
    expect($<HTMLInputElement>('sound').checked).toBe(true);
    toggle('card-minimal', true); // a third change made in the gap
    await tick(0);
    slow.deliver();
    expect(stored(slow.data)).toMatchObject({ sound: true, enabled: false, cardStyle: 'minimal' });
    expect($<HTMLInputElement>('enabled').checked).toBe(false);
    expect($<HTMLInputElement>('card-minimal').checked).toBe(true);
  });

  it('still takes a change made somewhere else', async () => {
    const slow = delayedStore();
    await mount({}, { store: slow.store });
    toggle('sound', true);
    await tick(0);
    slow.deliver();
    await slow.store.set({ [KEYS.settings]: { ...stored(slow.data), enabled: false } }); // the popup
    slow.deliver();
    expect($<HTMLInputElement>('enabled').checked).toBe(false);
    expect($<HTMLInputElement>('sound').checked).toBe(true);
  });

  it('takes a change from elsewhere even when it equals something this page wrote earlier', async () => {
    const slow = delayedStore();
    await mount({}, { store: slow.store });
    toggle('sound', true);
    await tick(0);
    const first = structuredClone(stored(slow.data));
    toggle('sound', false);
    await tick(0);
    slow.deliver(); // both echoes are used up
    await slow.store.set({ [KEYS.settings]: first }); // the popup turns the sound back on
    slow.deliver();
    expect($<HTMLInputElement>('sound').checked).toBe(true);
  });

  it('an echo that never comes does not make the page deaf to other changes for ever', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const slow = delayedStore();
      await mount({}, { store: slow.store });
      toggle('sound', true);
      await tick(0);
      slow.waiting.length = 0; // the browser sends no event (it does not for a value that did not change)
      vi.setSystemTime(Date.now() + 60_000);
      // a minute later the popup turns the extension off and on again: the second write is the
      // very object this page wrote, and it must not be taken for the echo that never came
      const mine = structuredClone(stored(slow.data));
      await slow.store.set({ [KEYS.settings]: { ...mine, enabled: false } });
      await slow.store.set({ [KEYS.settings]: mine });
      slow.deliver();
      expect($<HTMLInputElement>('enabled').checked).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  // Security review L2: saving the pack while "My own" is already chosen writes the settings that
  // are already stored. No change event follows, so nothing may wait for one.
  it('a Save pack that changes no setting does not swallow a later change from elsewhere', async () => {
    const slow = delayedStore({ [KEYS.settings]: { packChoice: 'custom' }, [KEYS.customPack]: pack() });
    await mount({}, { store: slow.store });
    $('save-pack').click();
    await vi.waitFor(() => expect($('status').textContent).toContain('is saved'));
    slow.waiting.length = 0; // the browser sends no event for a value that did not change
    const same = structuredClone(stored(slow.data));
    await slow.store.set({ [KEYS.settings]: { ...same, enabled: false } }); // the popup: off...
    await slow.store.set({ [KEYS.settings]: same }); // ...and on again, within the 5 seconds
    slow.deliver();
    expect($<HTMLInputElement>('enabled').checked).toBe(true);
  });

  it('with an instant store, a setting saved with the pack still shows', async () => {
    const { store } = await mount();
    $('save-pack').click();
    await vi.waitFor(() => expect($<HTMLInputElement>('pack-custom').checked).toBe(true));
    await store.set({ [KEYS.settings]: { packChoice: 'mild' } });
    expect($<HTMLInputElement>('pack-mild').checked).toBe(true);
    expect(DEFAULT_PACK.name).toBeTruthy();
  });
});

describe('P4-S2: the card carries the date of the day it is copied', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());
  const STATS = { dodged: 3, refreshes: 4, secondsDodged: 30, longestFight: 2, gaveUp: 0, covered: 0, since: 5 };
  // the receipt prints its date in capitals
  const shownOn = (drawn: string[]): string => drawn.join('|').toUpperCase();
  const open = async (over: Partial<PageDeps> = {}) => {
    vi.setSystemTime(new Date(2026, 11, 14, 23, 50));
    const mounted = await mount({ [KEYS.stats]: STATS, [KEYS.settings]: { cardDate: true } }, over);
    expect(shownOn(mounted.drawn)).toContain('14 DEC 2026');
    vi.setSystemTime(new Date(2026, 11, 15, 0, 10));
    mounted.drawn.length = 0;
    return mounted;
  };

  it.each(['copy-card', 'download-card', 'post-x'])('%s after midnight uses the new day', async (id) => {
    const { drawn } = await open();
    $(id).click();
    await vi.waitFor(() => expect($('status').textContent).not.toBe(''));
    expect(shownOn(drawn)).toContain('15 DEC 2026');
    expect(shownOn(drawn)).not.toContain('14 DEC 2026');
  });

  it('Share image after midnight uses the new day', async () => {
    const shareImage = vi.fn(() => Promise.resolve());
    const { drawn } = await open({ shareImage });
    $('share-image').click();
    await vi.waitFor(() => expect(shareImage).toHaveBeenCalled());
    expect(shownOn(drawn)).toContain('15 DEC 2026');
  });

  it('the preview catches up when the tab is looked at again', async () => {
    const { drawn } = await open();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(shownOn(drawn)).toContain('15 DEC 2026');
  });
});

describe('what was cleared is not shown, even where it is stored again', () => {
  const OLD = Date.now() - 86_400_000;
  const HISTORY = [{ at: OLD, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 5000, adSeconds: 15, resumeDeltaSec: null }];
  const STATS = { dodged: 7351, refreshes: 9000, secondsDodged: 100, longestFight: 5, gaveUp: 1, covered: 0, since: OLD };
  const shown = (): [boolean, number] => [/7,?351/.test(document.body.textContent ?? ''), document.querySelectorAll('#history-list li').length];

  it('on opening', async () => {
    await mount({ [KEYS.stats]: STATS, [KEYS.history]: HISTORY });
    expect(shown()).toEqual([true, 1]);
    await mount({ [KEYS.stats]: STATS, [KEYS.history]: HISTORY, [KEYS.statsCleared]: OLD + 1000, [KEYS.historyCleared]: OLD + 1000 });
    expect(shown()).toEqual([false, 0]);
  });
  it('and while it is open', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.history]: HISTORY });
    await store.set({ [KEYS.statsCleared]: OLD + 1000, [KEYS.historyCleared]: OLD + 1000 });
    expect(shown()).toEqual([false, 0]);
    await store.set({ [KEYS.stats]: STATS, [KEYS.history]: HISTORY }); // put back by a tab that was just saving
    expect(shown()).toEqual([false, 0]);
  });
});
