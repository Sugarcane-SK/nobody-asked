/** @vitest-environment jsdom */
// The chart in Dodge History (owner, 26 December 2026): livelier rows than "1-10, 11-20", then simpler than the first
// try, which had small print on every row and a second list. One short line for each row, and one sentence below.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { summarize, type EpisodeRecord, type Outcome } from '../src/core/history';
import { KEYS, memoryStore } from '../src/core/storage';
import { chartAside, chartRows, type ChartRow } from '../src/options/history-chart';
import { mountOptions } from '../src/options/page';

const NOON = new Date(2026, 11, 22, 12, 0).getTime();
const ad = (over: Partial<EpisodeRecord> = {}): EpisodeRecord => ({ at: NOON, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 12_000, adSeconds: 15, resumeDeltaSec: null, ...over });
const tally = (rows: ChartRow[]): Record<string, number> => Object.fromEntries(rows.map((r) => [r.name, r.ads]));

describe('the rows of the chart', () => {
  it('sorts every ad into one row by how it went', () => {
    const log = [ad(), ad(), ad({ reloads: 2 }), ad({ reloads: 3 }), ad({ reloads: 9 }), ad({ reloads: 10 }), ad({ outcome: 'covered', reloads: 0 }), ad({ outcome: 'uncovered', reloads: 0 }), ad({ outcome: 'skipped', reloads: 0 }), ad({ outcome: 'left' })];
    expect(tally(chartRows(log))).toEqual({
      'Took the hint': 2, 'Had to be told twice': 1, 'Gone in 3 to 9 goes': 2, 'Gone in 10 or more. Really.': 1, 'Covered until it ended': 1, 'You let it in': 2, "It's complicated": 1,
    });
  });
  it('whatever happened to them, they add up to the big number at the top', () => {
    const outcomes: Outcome[] = ['cleared', 'timed-out', 'gave-up', 'let-it-play', 'post-roll', 'ad-ended', 'skipped', 'covered', 'uncovered', 'left'];
    const log = [...outcomes.map((outcome, i) => ad({ outcome, reloads: i, at: NOON + i * 3600e3 })), ad({ again: true, outcome: 'covered', at: NOON + 1000 })];
    expect(chartRows(log).reduce((n, r) => n + r.ads, 0)).toBe(summarize(log).episodes);
  });
  it('an ad that came back is one ad, with all its refreshes', () => {
    expect(tally(chartRows([ad({ reloads: 1 }), ad({ at: NOON + 5000, reloads: 1, again: true })]))).toEqual({ 'Had to be told twice': 1 });
  });
  it('"complicated" is for the ones that never went, were never covered and were never let in, however many goes they had', () => {
    for (const outcome of ['left', 'ad-ended', 'gave-up', 'timed-out', 'post-roll'] as const) expect(tally(chartRows([ad({ outcome, reloads: 40 })])), outcome).toEqual({ "It's complicated": 1 });
  });
  it('leaves out a row nothing fits in', () => {
    expect(chartRows([ad()])).toEqual([{ name: 'Took the hint', ads: 1 }]);
    expect(chartRows([])).toEqual([]);
  });
});

describe('the sentence under it', () => {
  const night = new Date(2026, 11, 22, 0, 0).getTime();
  it('says who barged in and who was up late, with midnight in and five o\'clock out', () => {
    expect(chartAside([ad({ kind: 'mid' }), ad({ kind: 'mid', at: night }), ad({ at: night + 5 * 3600e3 - 1 }), ad({ at: night + 5 * 3600e3 })])).toBe('Two barged in mid-video, and two were up past midnight.');
    expect(chartAside([ad({ kind: 'mid' })])).toBe('One barged in mid-video.');
    expect(chartAside([ad({ at: night })])).toBe('One was up past midnight.');
  });
  it('an old log called an ad at the end "mid" when it was left alone: it barged into nothing', () => {
    expect(chartAside([ad({ kind: 'mid', outcome: 'post-roll', reloads: 0 })])).toBe('');
  });
  it('says nothing where there is nothing to say', () => {
    expect(chartAside([ad()])).toBe('');
    expect(chartAside([])).toBe('');
    expect(chartAside([ad({ at: Number.NaN })])).toBe('');
  });
});

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
async function mount(history: EpisodeRecord[]) {
  document.body.innerHTML = '<main id="app"></main>';
  const canvas = document.createElement('canvas');
  canvas.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true })) as unknown as HTMLCanvasElement['getContext'];
  const store = memoryStore({ [KEYS.history]: history });
  await mountOptions(document, { store, download: vi.fn(), copyImage: () => Promise.resolve(), copyText: () => Promise.resolve(), version: '9.9.9', browser: 'T', openUrl: vi.fn(), readFile: () => Promise.resolve('{}'), confirm: () => true, makeCanvas: () => canvas });
  return store;
}
const pick = (view: 'diary' | 'chart'): void => document.querySelector<HTMLInputElement>(`input[name="history-view"][value="${view}"]`)?.click();

describe('the switch between diary and chart', () => {
  it('starts with the diary, and shows one or the other', async () => {
    await mount([ad(), ad({ reloads: 2 })]);
    expect([$('diary').hidden, $('chart').hidden]).toEqual([false, true]);
    pick('chart');
    expect([$('diary').hidden, $('chart').hidden]).toEqual([true, false]);
    expect($('view-title').textContent).toBe('How They Took It');
    pick('diary');
    expect([$('diary').hidden, $('chart').hidden]).toEqual([false, true]);
    expect($('view-title').textContent).toBe('Day by Day');
  });
  it('draws a bar for each row, the longest one full and in our red, with the number at its end', async () => {
    await mount([ad(), ad(), ad({ reloads: 2 })]);
    pick('chart');
    const rows = [...document.querySelectorAll('#chart li')];
    const bars = rows.map((r) => r.querySelector<HTMLElement>('.bar'));
    expect(bars.map((b) => b?.style.getPropertyValue('--share'))).toEqual(['1', '0.5']);
    expect(bars.map((b) => b?.classList.contains('most'))).toEqual([true, false]);
    expect(rows.map((r) => r.textContent)).toEqual(['Took the hint2', 'Had to be told twice1']);
    expect(rows.map((r) => r.querySelector('.figure')?.textContent)).toEqual(['2', '1']);
  });
  it('is redrawn when an ad is logged somewhere else, and stays the chart', async () => {
    const store = await mount([ad()]);
    pick('chart');
    await store.set({ [KEYS.history]: [ad(), ad({ reloads: 12 })] });
    expect($('chart').hidden).toBe(false);
    expect($('chart').textContent).toContain('Gone in 10 or more. Really.');
  });
  it('has its sentence only where there is one', async () => {
    await mount([ad()]);
    pick('chart');
    expect($('chart-aside').hidden).toBe(true);
    await mount([ad({ kind: 'mid' })]);
    pick('chart');
    expect($('chart-aside').hidden).toBe(false);
    expect($('chart-aside').textContent).toBe('One barged in mid-video.');
  });
  it('the bars grow when you open it, not when it is only drawn again, and not for somebody who asked for less movement', async () => {
    const growing = (): boolean | undefined => document.querySelector('.bars')?.classList.contains('grow');
    const store = await mount([ad()]);
    pick('chart');
    expect(growing()).toBe(true);
    await store.set({ [KEYS.history]: [ad(), ad()] });
    expect(growing()).toBe(false);
    pick('diary');
    pick('chart');
    expect(growing()).toBe(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(growing()).toBe(false);
    const look = readFileSync('src/options/options.css', 'utf8');
    expect(look).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{ \.grow \.bar \{ animation: /);
    expect(look.match(/animation:/g)).toHaveLength(1);
  });
  it('two rows that are both the longest are both red', async () => {
    await mount([ad(), ad({ reloads: 2 }), ad({ outcome: 'left' }), ad()]);
    expect(document.querySelectorAll('.bar.most')).toHaveLength(1);
    await mount([ad(), ad({ reloads: 2 })]);
    expect(document.querySelectorAll('.bar.most')).toHaveLength(2);
  });
  it('stores nothing new', async () => {
    const store = await mount([ad()]);
    const set = vi.spyOn(store, 'set');
    pick('chart');
    expect(set).not.toHaveBeenCalled();
  });
  it('the bars can still be seen in high contrast', () => {
    const look = readFileSync('src/options/options.css', 'utf8');
    expect(look.slice(look.indexOf('@media (forced-colors: active) {\n  .bar'))).toMatch(/^@media \(forced-colors: active\) \{\n  \.bar, \.bar\.most \{ background: CanvasText; forced-color-adjust: none; \}/);
  });
});
