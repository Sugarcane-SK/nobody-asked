// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
// What a copywriter, a design critic, an accessibility specialist and a first-time installer found in 0.15.4
//. Built for 0.15.5.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import { BUILT_IN_PACKS, CORPORATE_PACK, DEFAULT_PACK, lineMark, parseSeen, pickFresh, withSeen, type RoastPack } from '../src/core/roasts';
import { DEFAULT_CONFIG, freshState, step, type EpisodeState, type Sample } from '../src/core/state-machine';
import { EMPTY_STATS } from '../src/core/stats';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountOptions, type PageDeps } from '../src/options/page';
import { drawStatsCard, type CardContext } from '../src/options/stats-card';
import { DEMO_STEP_MS, mountWelcome } from '../src/welcome/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const root = (): ShadowRoot => document.getElementById(HOST_ID)?.shadowRoot as ShadowRoot;
const text = (sel: string): string => root().querySelector(sel)?.textContent ?? '';
const pack: RoastPack = { name: 'T', spotted: [{ from: 0, lines: ['one', 'two', 'three', 'four'] }, { from: 3, lines: ['later'] }], checking: ['gone?', 'is it?', 'well?'], cleared: ['bye', 'ta-ra', 'off it goes'], gaveUp: ['you win'] };
const numbers = (seed: number) => (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

beforeEach(() => {
  document.querySelectorAll(`#${HOST_ID}`).forEach((n) => n.remove());
  document.body.innerHTML = '<main id="app"></main><div id="movie_player" tabindex="-1"></div>';
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a joke does not come back before the others of its group had their turn', () => {
  it('every line is shown once a round, and a new round never opens with the line just shown', () => {
    for (let seed = 1; seed < 60; seed++) {
      const rand = numbers(seed);
      const lines = Array.from({ length: 2 + (seed % 9) }, (_, i) => `line ${i}`);
      let seen: number[] = [];
      let before = '';
      for (let round = 0; round < 4; round++) {
        const shown = new Set<string>();
        for (let i = 0; i < lines.length; i++) {
          const line = pickFresh(lines, seen, rand);
          expect(line).not.toBe(before);
          before = line;
          shown.add(line);
          seen = withSeen(seen, line, lines);
        }
        expect(shown.size).toBe(lines.length);
      }
    }
  });
  it('one group starting over leaves the others where they were', () => {
    let seen = withSeen([], 'x', ['x', 'y']);
    for (const l of ['a', 'b', 'a']) seen = withSeen(seen, l, ['a', 'b']);
    expect(pickFresh(['x', 'y'], seen, () => 0)).toBe('y');
    expect(pickFresh(['a', 'b'], seen, () => 0)).toBe('b');
  });
  it('manages with one line, no line, and whatever is in storage', () => {
    expect(pickFresh(['only'], withSeen([], 'only', ['only']), () => 0)).toBe('only');
    expect(pickFresh([], [], () => 0)).toBe('');
    for (const bad of [undefined, null, 'x', {}, ['a', null, 1.5, Number.NaN]]) expect(parseSeen(bad)).toEqual([]);
    expect(parseSeen([1, 'x', -2])).toEqual([1, -2]);
    expect(parseSeen(Array.from({ length: 5000 }, (_, i) => i)).length).toBeLessThanOrEqual(1000);
  });
  it('there is room for every built-in line and the longest own pack', () => {
    const all = BUILT_IN_PACKS.flatMap(({ pack: p }) => [...p.spotted.flatMap((t) => t.lines), ...p.checking, ...p.cleared, ...p.gaveUp]);
    expect(all.length).toBeLessThan(900);
    expect(new Set(all.map(lineMark)).size).toBe(new Set(all).size); // no two lines share a number
  });
  it('on the cover too, and across refreshes: each page starts with what the last one knew', () => {
    let seen: number[] = [];
    const page = () => createOverlay({ doc: document, pack, onLetItPlay: () => {}, memory: { get: () => seen, add: (line, lines) => void (seen = withSeen(seen, line, lines)) } });
    const got: Record<string, string[]> = { spotted: [], checking: [], cleared: [] };
    for (let ad = 0; ad < 12; ad++) {
      const before = page();
      before.prepare(0);
      before.spotted(0, 'pre');
      got['spotted']?.push(text('.line'));
      const after = page();
      after.checking(1);
      got['checking']?.push(text('.line'));
      after.cleared(1, 9000);
      got['cleared']?.push(text('.line'));
    }
    for (const [name, size] of [['spotted', 4], ['checking', 3], ['cleared', 3]] as const) {
      for (let i = 0; i < 12; i += size) expect(new Set(got[name]?.slice(i, i + size)).size, `${name} ${i}`).toBe(size);
    }
  });
});

describe('the page script remembers the jokes', () => {
  /** One ad on a freshly loaded page. `keep` leaves the tab's own storage as the last page left it. */
  async function dodge(opts: { private?: boolean; stored?: Record<string, unknown>; keep?: boolean; hold?: boolean }): Promise<{ data: Record<string, unknown> }> {
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    const data: Record<string, unknown> = { [KEYS.settings]: { enabled: true, mode: 'cover' }, ...opts.stored };
    vi.stubGlobal('chrome', {
      extension: { inIncognitoContext: opts.private === true },
      runtime: { getURL: () => 'chrome-extension://abc/' },
      storage: { local: { get: async (keys: string[]) => Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])), set: async (o: object) => (opts.hold ? new Promise(() => {}) : void Object.assign(data, o)) }, onChanged: { addListener() {}, removeListener() {} } },
    });
    document.body.innerHTML = '<div id="movie_player"><video></video></div>';
    const video = document.querySelector('video') as HTMLVideoElement;
    Object.defineProperties(video, { currentTime: { value: 100, writable: true }, duration: { value: 600 }, paused: { value: false }, muted: { value: false, writable: true } });
    vi.clearAllTimers(); // the page before this one is gone
    if (!opts.keep) sessionStorage.clear();
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    vi.resetModules();
    await import('../src/content/index');
    await vi.advanceTimersByTimeAsync(400);
    $('movie_player').classList.add('ad-showing');
    await vi.advanceTimersByTimeAsync(700);
    return { data };
  }
  afterEach(async () => {
    $('movie_player')?.classList.remove('ad-showing');
    await vi.advanceTimersByTimeAsync(300);
  });
  it('as numbers only, with the extension, so a new tab knows them', async () => {
    const { data } = await dodge({});
    expect(data[KEYS.seen]).toEqual([lineMark(text('.line'))]);
  });
  it('a private window leaves nothing with the extension: its tab remembers for itself', async () => {
    const { data } = await dodge({ private: true });
    expect(KEYS.seen in data).toBe(false);
    expect(sessionStorage.getItem('nobody-asked:line:v1')).toBe(JSON.stringify([lineMark(text('.line'))]));
  });
  it('and copies nothing of the other windows into a place YouTube can read', async () => {
    await dodge({ private: true, stored: { [KEYS.seen]: [111, 222, 333] } });
    expect(sessionStorage.getItem('nobody-asked:line:v1')).toBe(JSON.stringify([lineMark(text('.line'))]));
  });
  const first = (DEFAULT_PACK.spotted[0]?.lines ?? []).filter((l) => !/refresh/i.test(l)); // "Mute and cover" leaves those out
  const next = async (): Promise<void> => {
    $('movie_player').classList.remove('ad-showing');
    await vi.advanceTimersByTimeAsync(300);
  };
  it.each([false, true])('the next pages carry on with the lines that are left (private window: %s)', async (inPrivate) => {
    let stored: Record<string, unknown> = {};
    const got = new Set<string>();
    for (let i = 0; i < first.length; i++) {
      stored = (await dodge({ private: inPrivate, stored, keep: i > 0 })).data;
      got.add(text('.line'));
      await next();
    }
    expect([...got].sort()).toEqual([...first].sort());
  });
  it('a page that is gone before its line was saved still does not hand that line to the next one', async () => {
    for (let i = 0; i < 20; i++) {
      await dodge({ hold: true }); // the save never comes through
      const line = text('.line');
      await next();
      await dodge({ hold: true, keep: true });
      expect(text('.line')).not.toBe(line);
      await next();
    }
  });
  it('a line another tab has just shown is not the one waiting here', () => {
    for (let seed = 1; seed < 60; seed++) {
      let seen: number[] = [];
      const tab = () => createOverlay({ doc: document, pack, rand: numbers(seed), onLetItPlay: () => {}, memory: { get: () => seen, add: (line, lines) => void (seen = withSeen(seen, line, lines)) } });
      const [one, two] = [tab(), tab()];
      one.prepare(0);
      two.prepare(0);
      one.spotted(0, 'pre');
      const line = text('.line');
      one.hide();
      document.querySelectorAll(`#${HOST_ID}`).forEach((n) => n.remove());
      two.prepare(0);
      two.spotted(0, 'pre');
      expect(text('.line')).not.toBe(line);
      document.querySelectorAll(`#${HOST_ID}`).forEach((n) => n.remove());
    }
  });
});

describe('the keyboard on "Let this one play" holds the refresh', () => {
  const cfg = { ...DEFAULT_CONFIG, waitChoicesMs: [900] };
  const sample = (now: number, o: Partial<Sample> = {}): Sample => ({ now, videoId: 'dQw4w9WgXcQ', adShowing: true, time: 1, seeking: false, playing: true, adDuration: 15, duration: null, ...o });
  const spotted = (): EpisodeState => step(freshState('dQw4w9WgXcQ'), sample(1000), cfg, () => 0).state;
  it('for as long as it is there, and says so once; the refresh goes out when it leaves', () => {
    let r = step(spotted(), sample(2000), { ...cfg, hold: true }, () => 0);
    expect(r.effects).toEqual([{ type: 'held', paused: false }]);
    r = step(r.state, sample(9000), { ...cfg, hold: true }, () => 0);
    expect(r.effects).toEqual([]);
    expect(r.state.phase).toBe('dodging');
    r = step(r.state, sample(9150), { ...cfg, hold: false }, () => 0);
    expect(r.effects.map((e) => e.type)).toContain('refresh');
  });
  it('typing covers the ad instead, and a paused ad is named first', () => {
    expect(step(spotted(), sample(2000, { typing: true }), { ...cfg, hold: true }, () => 0).effects).toEqual([{ type: 'announce', reloads: 0, kind: 'pre', cover: true }]);
    expect(step(spotted(), sample(2000, { paused: true, playing: false }), { ...cfg, hold: true }, () => 0).effects).toEqual([{ type: 'held', paused: true }]);
  });
  it('the cover knows when its button has the keyboard, and says what it waits for', () => {
    const overlay = createOverlay({ doc: document, pack, onLetItPlay: () => {} });
    expect(overlay.hasKeyboard()).toBe(false);
    overlay.spotted(0, 'pre');
    expect(overlay.hasKeyboard()).toBe(false);
    root().querySelector('button')?.focus();
    expect(overlay.hasKeyboard()).toBe(true);
    overlay.held();
    expect(text('.meta')).toBe("It won't refresh until you move off the button.");
    // looking at another window or tab: nobody is about to press it
    const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    expect(overlay.hasKeyboard()).toBe(false);
    away.mockRestore();
    overlay.hide();
    expect(overlay.hasKeyboard()).toBe(false);
  });
  it('a mouse press that slid off the button is not the keyboard', () => {
    expect(readFileSync('src/content/overlay.ts', 'utf8')).toMatch(/hasKeyboard: \(\) =>[^\n]*:focus-visible/);
  });
});

describe('what a screen reader is told', () => {
  const make = () => createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
  const voice = (): string => text('.voice');
  const box = { left: 1, top: 1, width: 9, height: 9, radius: 2, frameWidth: 99, frameHeight: 99 };
  it('the place it listens to is there, empty, before the words are', () => {
    make().spotted(0, 'pre');
    expect(root().querySelector('.voice')?.getAttribute('role')).toBe('status');
    expect(voice()).toBe('');
    vi.advanceTimersByTime(200);
    expect(voice()).toBe('The ad\'s muted. one. It\'ll refresh in a moment. There\'s a "Let this one play" button if you want it.');
  });
  it('the box on screen is not a second voice', () => {
    make().spotted(0, 'pre');
    expect(root().querySelector('.card')?.hasAttribute('role')).toBe(false);
    expect(root().querySelector('.card')?.hasAttribute('aria-live')).toBe(false);
  });
  it('a line that ends with a stop of its own gets no second one', () => {
    createOverlay({ doc: document, pack: { ...pack, cleared: ['Gone.'] }, onLetItPlay: () => {} }).cleared(1, 9000);
    vi.advanceTimersByTime(200);
    expect(voice()).toBe('Gone. Gone in 9 seconds, after one refresh.');
  });
  it('later tries of the same fight are silent, a result and a wait are not', () => {
    const overlay = make();
    overlay.spotted(3, 'mid');
    vi.advanceTimersByTime(200);
    expect(voice()).toBe('');
    overlay.held();
    vi.advanceTimersByTime(200);
    expect(voice()).toBe("It won't refresh until you move off the button.");
    overlay.cleared(3, 9000);
    vi.advanceTimersByTime(200);
    expect(voice()).toContain('Gone in 9 seconds');
  });
  it('Skip is announced once per cover, after what the cover says, and again on the next one', () => {
    const overlay = make();
    overlay.spotted(0, 'mid', true, 'full-screen');
    overlay.setOpening(box);
    vi.advanceTimersByTime(200);
    expect(voice()).toBe('The ad\'s muted. one. It won\'t refresh in full screen. The ad stays hidden until it ends. There\'s a "Let this one play" button if you want it. The Skip button\'s there now, if you want it.');
    overlay.setOpening(null);
    overlay.setOpening(box);
    vi.advanceTimersByTime(200);
    expect(voice().match(/skip/gi)).toHaveLength(1);
    overlay.hide();
    expect(voice()).toBe('');
    overlay.spotted(0, 'mid', true, 'full-screen');
    vi.advanceTimersByTime(200);
    overlay.setOpening(box);
    vi.advanceTimersByTime(200);
    expect(voice()).toBe("The Skip button's there now, if you want it.");
  });
  it('a cover lifted at once says nothing', () => {
    const overlay = make();
    overlay.spotted(0, 'pre');
    overlay.hide();
    vi.advanceTimersByTime(500);
    expect(voice()).toBe('');
  });
  it('the popup calls its list the same for eyes and ears', () => {
    expect(readFileSync('src/popup/page.ts', 'utf8')).not.toContain("'aria-label': 'Roast pack'");
  });
});

describe('the welcome page', () => {
  const mount = (stored: Record<string, unknown> = {}, openOptions = vi.fn()) => mountWelcome(document, { store: memoryStore(stored), openOptions, closeTab: vi.fn() }).then(() => openOptions);
  beforeEach(() => void (document.body.innerHTML = '<main id="app"></main>'));
  it('says at the top that the page refreshes and that there is a joke', async () => {
    await mount();
    const sub = $('ready').querySelector('.sub')?.textContent ?? '';
    expect(sub).toMatch(/refreshes the page/);
    expect(sub).toMatch(/dry line/);
  });
  it('and promises no refresh in "Mute and cover"', async () => {
    await mount({ [KEYS.settings]: { mode: 'cover' } });
    expect($('ready').textContent).not.toMatch(/refresh/);
    expect($('ready').textContent).toMatch(/dry line/);
  });
  it('mentions the packs, with their real number', async () => {
    await mount();
    expect(BUILT_IN_PACKS).toHaveLength(6);
    expect($('good-to-know').textContent).toContain('six sets of jokes');
  });
  it('says who "Mute and cover" is for right under the demo, with a way there', async () => {
    const open = await mount();
    const note = $('no-refresh');
    for (const word of ['Mute and cover', 'screen reader', 'keyboard']) expect(note.textContent).toContain(word);
    expect(note.compareDocumentPosition($('good-to-know')) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    note.querySelector('button')?.click();
    expect(open).toHaveBeenCalled();
  });
  it('not to somebody who has chosen it already', async () => {
    await mount({ [KEYS.settings]: { mode: 'cover' } });
    expect($('no-refresh')).toBeNull();
  });
  it('starting the demo by keyboard keeps the keyboard where it was', async () => {
    await mount();
    $('demo').focus();
    $('demo').click();
    expect(document.activeElement).toBe($('demo'));
    expect($('demo').hidden || $<HTMLButtonElement>('demo').disabled).toBe(false);
    expect($('demo').getAttribute('aria-disabled')).toBe('true');
    expect($('demo').textContent).toBe('Playing the demo');
    vi.advanceTimersByTime(DEMO_STEP_MS * 2 + 5000);
    expect($('demo').hasAttribute('aria-disabled')).toBe(false);
    $('demo').click();
    root().querySelector('button')?.focus();
    root().querySelector('button')?.click(); // "Let this one play" takes its own button away
    expect(document.activeElement).toBe($('demo'));
  });
});

describe('plain words in Settings', () => {
  async function options(stored: Record<string, unknown> = {}): Promise<void> {
    vi.useRealTimers();
    document.body.innerHTML = '<main id="app"></main>';
    await mountOptions(document, {
      store: memoryStore({ [KEYS.stats]: { ...EMPTY_STATS, dodged: 3, refreshes: 4, since: 1 }, ...stored }), version: '1', browser: 'test', download: () => {}, copyImage: async () => {}, copyText: async () => {},
      openUrl: () => {}, readFile: async () => '', confirm: () => true, makeCanvas: () => Object.assign(document.createElement('canvas'), { getContext: () => null }),
    } as unknown as PageDeps);
  }
  const episode = (kind: string) => ({ at: 1, kind, outcome: 'cleared', reloads: 1, durationMs: 5000, adSeconds: 15, resumeDeltaSec: null });
  it('the log says when the ad came, not what the trade calls it', async () => {
    await options({ [KEYS.history]: ['post', 'mid', 'pre'].map(episode) });
    expect([...document.querySelectorAll('#history-list .about-ad')].map((n) => n.textContent?.split('.')[0])).toEqual(['A 15-second ad before the video', 'A 15-second ad during the video', 'A 15-second ad at the end']);
    expect($('history').textContent).not.toMatch(/-roll|share dodged|to clear/);
  });
  it('the viewer\'s pack has one name', async () => {
    await options();
    expect($('app').textContent).not.toMatch(/custom pack|active pack|my own pack/i);
    expect($('app').textContent).not.toMatch(/\btiers?\b/i);
  });
  it('the editor\'s complaints use the words on its boxes', async () => {
    await options();
    const from = document.querySelector<HTMLInputElement>('#editor input[type=number]') as HTMLInputElement;
    from.value = 'x';
    from.dispatchEvent(new Event('input', { bubbles: true }));
    $('save-pack').click();
    await vi.waitFor(() => expect($('status').textContent).not.toBe(''));
    expect($('status').textContent).not.toMatch(/tier/i);
  });
  it('"Reset stats" is not in the row of things to share', async () => {
    await options();
    expect($('reset-stats').closest('.ledger')).not.toBeNull(); // at the foot of the numbers it resets
    expect(document.querySelector('.share')?.contains($('reset-stats'))).toBe(false);
  });
});

describe('the share cards with a long roast', () => {
  interface Put { text: string; top: number; bottom: number; left: number }
  function draw(style: 'receipt' | 'classic' | 'minimal', roast: string): { put: Put[]; mark: number[][] } {
    const put: Put[] = [];
    const mark: number[][] = [];
    const state: Record<string, unknown> = { font: '', textAlign: 'left' };
    const size = (): number => Number(/(\d+)px/.exec(String(state['font']))?.[1]);
    const api: Record<string, unknown> = {
      measureText: (t: string) => ({ width: t.length * size() * 0.55 }),
      fillText: (t: string, x: number, y: number) => void put.push({ text: t, left: x, top: y - size() * 0.72, bottom: y + size() * 0.2 }),
      arcTo: (x: number, y: number) => void mark.push([x, y]),
    };
    const ctx = new Proxy(state, { get: (t, k: string) => api[k] ?? t[k] ?? (() => {}), set: (t, k: string, v) => ((t[k] = v), true) });
    drawStatsCard(ctx as unknown as CardContext, { ...EMPTY_STATS, dodged: 28, refreshes: 61, longestFight: 6, secondsDodged: 754, since: 1 }, style, { roast });
    return { put, mark };
  }
  const long = 'We appreciate your persistence. We will not be moving forward.';
  const row = (put: Put[], part: string): Put => put.find((p) => p.text.includes(part)) as Put;
  it('minimal: the roast has room under the logo and above the number', () => {
    const { put, mark } = draw('minimal', long);
    const [first, last] = [row(put, '"We'), row(put, 'forward')];
    expect(first).not.toBe(last);
    expect(first.top - Math.max(...mark.map(([, y]) => y ?? 0))).toBeGreaterThanOrEqual(22);
    expect(row(put, '28').top - last.bottom).toBeGreaterThanOrEqual(22);
  });
  it('classic: the roast has room under "ads dodged" and above the last line', () => {
    const { put } = draw('classic', long);
    expect(row(put, '"We').top - row(put, 'ads dodged').bottom).toBeGreaterThanOrEqual(30);
    expect(row(put, 'No AI').top - row(put, 'forward').bottom).toBeGreaterThanOrEqual(16);
  });
  it('a short roast has as much room on both', () => {
    const minimal = draw('minimal', 'Nope.');
    expect(row(minimal.put, 'Nope').top - Math.max(...minimal.mark.map(([, y]) => y ?? 0))).toBeGreaterThanOrEqual(30);
    expect(row(minimal.put, '28').top - row(minimal.put, 'Nope').bottom).toBeGreaterThanOrEqual(30);
    const { put } = draw('classic', 'Nope.');
    expect(row(put, 'Nope').top - row(put, 'ads dodged').bottom).toBeGreaterThanOrEqual(30);
    expect(row(put, 'No AI').top - row(put, 'Nope').bottom).toBeGreaterThanOrEqual(30);
  });
  it('all three carry the mark', () => {
    for (const style of ['receipt', 'classic', 'minimal'] as const) expect(draw(style, '').mark.length, style).toBeGreaterThan(0);
  });
});

describe('a very small player', () => {
  // jsdom has no layout: this only keeps the rule from being lost. That every joke fits was measured in a real browser
  //.
  it('has its own, smaller sizes on the cover, and only there', () => {
    const css = readFileSync('src/content/overlay.ts', 'utf8');
    const small = /@container \(max-width: 395px\) \{\n([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(small).toMatch(/\.wrap\.cover \.line \{[^}]*font-size/);
    expect(small).toMatch(/\.wrap\.cover \.meta \{[^}]*margin-top/);
    for (const rule of small.split('\n')) expect(rule).toContain('.wrap.cover ');
    for (const px of small.matchAll(/(\d+)px/g)) expect(Number(px[1])).toBeGreaterThan(0);
  });
});

describe('jokes in their right place', () => {
  it('the groups seen most have about twenty, and no approved joke is missing, doubled or misspelt', () => {
    const sizes = [DEFAULT_PACK.spotted[0]?.lines, DEFAULT_PACK.spotted[1]?.lines, DEFAULT_PACK.checking, DEFAULT_PACK.cleared].map((l) => l?.length ?? 0);
    for (const n of sizes) expect(n).toBeGreaterThanOrEqual(18);
    const approved = readFileSync('docs/jokes.md', 'utf8').split(/\r?\n/).filter((l) => l.startsWith('- ')).map((l) => l.replace(/^- (First time: |After \d+ refreshes: )?/, ''));
    expect(approved).toHaveLength(64);
    const all = BUILT_IN_PACKS.flatMap(({ pack: p }) => [...p.spotted.flatMap((t) => t.lines), ...p.checking, ...p.cleared, ...p.gaveUp]);
    for (const line of approved) expect(all.filter((l) => l === line), line).toHaveLength(1);
  });
  it('no stage of any pack has a single line only', () => {
    for (const { pack: p } of BUILT_IN_PACKS) for (const t of p.spotted) expect(t.lines.length, `${p.name} ${t.from}`).toBeGreaterThan(1);
  });
  it('nothing on a first try speaks of an earlier refresh', () => {
    for (const { pack: p } of BUILT_IN_PACKS) for (const line of p.spotted[0]?.lines ?? []) expect(line).not.toMatch(/\b(my last refresh|last time|still here|came back)\b/i);
  });
  it('a pack\'s description is not the line on its own picture', () => {
    for (const { pack: p, blurb } of BUILT_IN_PACKS) expect(p.spotted[0]?.lines[0]?.toLowerCase()).not.toContain(blurb.toLowerCase().replace(/\.$/, ''));
  });
  it('the polite pack stays polite, and what made no sense is gone', () => {
    const all = JSON.stringify(BUILT_IN_PACKS);
    for (const gone of ['nobody got.', 'hostage']) expect(all).not.toContain(gone);
    for (const slang of ['no chill', "It's giving"]) expect(JSON.stringify(DEFAULT_PACK)).not.toContain(slang);
    expect(JSON.stringify(CORPORATE_PACK)).toContain('Per my last refresh');
  });
});

describe('the look', () => {
  const css = (f: string): string => readFileSync(f, 'utf8');
  it('controls sit in the middle of their row (owner, 2026-12-26; level with the title before that), and a roast tile has an edge in both looks', () => {
    expect(css('src/options/options.css')).toMatch(/\.setting \{[^}]*align-items: center/);
    expect(css('src/options/options.css')).toMatch(/\.pack-card \.sample \{[^}]*border-bottom: 1px solid var\(--line\)/);
  });
  it('Windows high contrast still shows which option is chosen', () => {
    for (const f of ['src/options/options.css', 'src/popup/popup.css']) expect(css(f), f).toMatch(/@media \(forced-colors: active\)/);
  });
  it('the greyed tile fades its picture, not the words that say what to do', () => {
    expect(css('src/options/options.css')).not.toMatch(/\.pack-card:has\(input:disabled\) \{[^}]*opacity/);
  });
});

describe('the guides, for somebody who has never done this', () => {
  const guide = (n: string): string => readFileSync(`docs/${n}.md`, 'utf8').replace(/\s+/g, ' ');
  it.each(['install-chrome', 'install-firefox'])('%s: unzipping is spelled out, and so is putting things back', (n) => {
    expect(guide(n)).toContain('"Extract All"');
    expect(guide(n)).toMatch(/delete the folder/);
  });
  it('the empty-looking window is explained, and Developer mode can go off again', () => {
    expect(guide('install-chrome')).toMatch(/may look empty/);
    expect(guide('install-chrome')).toMatch(/switch "Developer mode" off/);
  });
  it('the test guide asks for little, and in one length of time', () => {
    const g = guide('test-by-hand');
    expect(g).toMatch(/T1 to T3 are enough/);
    expect(g).toMatch(/nothing to print/i);
    expect(g).toContain('about a week');
    expect(g).not.toContain('a few days');
    expect(g).not.toMatch(/mid-roll|the I key/);
  });
});
