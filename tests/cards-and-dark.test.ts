/** @vitest-environment jsdom */
// Boxes on every page and a new dark look (owner, 26 December 2026).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { mountOptions, type PageDeps } from '../src/options/page';
import { KEYS, memoryStore } from '../src/core/storage';

const OPTIONS = 'src/options/options.css';
const POPUP = 'src/popup/popup.css';
const css = (f: string): string => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = (block: string): Record<string, string> => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/g)].map((m) => [m[1], m[2]]));
const theme = (f: string, name: 'light' | 'dark'): Record<string, string> => {
  const light = tokens(/:root \{([\s\S]*?)\n\}/.exec(css(f))?.[1] ?? '');
  return name === 'light' ? light : { ...light, ...tokens(/:root\[data-theme='dark'\] \{([\s\S]*?)\n\}/.exec(css(f))?.[1] ?? '') };
};
const luminance = (hex: string): number => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string): number => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

async function mount(settings: Record<string, unknown> = {}, over: Partial<PageDeps> = {}) {
  document.body.innerHTML = '<main id="app"></main>';
  const canvas = document.createElement('canvas');
  canvas.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true })) as unknown as HTMLCanvasElement['getContext'];
  const store = memoryStore({ [KEYS.settings]: settings });
  await mountOptions(document, { store, download: vi.fn(), copyImage: () => Promise.resolve(), copyText: () => Promise.resolve(), version: '9.9.9', browser: 'T', openUrl: vi.fn(), readFile: () => Promise.resolve('{}'), confirm: () => true, makeCanvas: () => canvas, ...over });
  return store;
}

describe('the colours, in both themes', () => {
  for (const [file, box, text] of [[OPTIONS, 'card', 'fg'], [POPUP, 'surface', 'text']] as const) {
    it.each(['light', 'dark'] as const)(`${file}, %s: every text colour can be read on every surface (4.5 to 1)`, (name) => {
      const t = theme(file, name);
      for (const word of [text, 'text-2', 'muted', 'accent', 'ok']) {
        for (const under of ['bg', box, 'surface-2']) expect(ratio(t[word] as string, t[under] as string), `${word} on ${under}`).toBeGreaterThanOrEqual(4.5);
      }
    });
    it.each(['light', 'dark'] as const)(`${file}, %s: a box is lighter than the page it lies on, and can be told from it`, (name) => {
      const t = theme(file, name);
      expect(luminance(t[box] as string)).toBeGreaterThan(luminance(t['bg'] as string));
      expect(ratio(t[box] as string, t['bg'] as string)).toBeGreaterThanOrEqual(1.09);
    });
  }
  it('the popup and Settings wear the same colours', () => {
    for (const name of ['light', 'dark'] as const) {
      const [o, p] = [theme(OPTIONS, name), theme(POPUP, name)];
      expect(p['surface']).toBe(o['card']);
      expect(p['text']).toBe(o['fg']);
      for (const k of ['bg', 'surface-2', 'line', 'line-strong', 'control', 'text-2', 'muted', 'accent', 'ok']) expect(p[k], `${name} ${k}`).toBe(o[k]);
    }
  });
  it("in the popup the numbers lie on the page, they aren't a hole in it", () => {
    expect(css(POPUP)).toMatch(/\nbody \{ background: var\(--bg\);/);
    expect(css(POPUP)).toMatch(/\n\.slip \{[^}]*background: var\(--surface\);/);
  });
});

describe('What It Does, in three boxes', () => {
  const names = (panel: Element): (string | null | undefined)[] => [...panel.querySelectorAll('.setting')].map((row) => row.querySelector('b')?.textContent);
  it('puts what matters most first, and keeps what belongs together together', async () => {
    await mount({}, { incognito: { allowed: () => Promise.resolve(true), open: () => Promise.resolve() } });
    const panels = [...document.querySelectorAll('#overview > .panel')];
    expect(panels.map(names)).toEqual([
      ['Dodge ads', 'When an ad shows'],
      ['In full screen', 'Wait before refreshing', 'Give up after'],
      ['Light or dark', 'Chirp when an ad is dodged', 'Work in Incognito'],
    ]);
    expect([...document.querySelectorAll('#overview > h3')].map((h) => h.textContent)).toEqual(['When It Refreshes', 'Extras']);
    expect(document.querySelectorAll('#overview .setting')).toHaveLength(8);
  });
  it('Firefox gets its own last row in the same place', async () => {
    await mount();
    expect(names([...document.querySelectorAll('#overview > .panel')][2] as Element)).toEqual(['Light or dark', 'Chirp when an ad is dodged', 'Private windows']);
  });
  it('says once, not three times, when the middle box matters, and a screen reader hears it on each', async () => {
    await mount({ mode: 'cover' });
    const words = document.getElementById('overview')?.textContent ?? '';
    expect(words.match(/if you chose Refresh/g)).toHaveLength(1);
    expect(document.getElementById('refresh-note')?.textContent).toBe('These only matter if you chose Refresh.');
    const off = [...document.querySelectorAll('.setting')].filter((row) => row.querySelector('input:disabled, select:disabled') !== null);
    expect(off).toHaveLength(3);
    for (const row of off) expect(row.querySelector('[aria-describedby]')?.getAttribute('aria-describedby')).toMatch(/^refresh-note /);
    // and on no other
    expect(document.querySelectorAll('[aria-describedby~="refresh-note"]')).toHaveLength(3);
  });
});

// which page it marks: tests/one-page-at-a-time.test.ts
describe('the side menu shows where you are', () => {
  it('says it with weight as well as with red, and never moves the menu in a narrow window', () => {
    expect(css(OPTIONS)).toMatch(/\.side a\[aria-current\] \{[^}]*font-weight: 600;/);
    expect(css(OPTIONS)).toMatch(/\.side a\[aria-current\]::after \{[^}]*position: absolute;[^}]*var\(--accent\)/);
    expect(css(OPTIONS)).toMatch(/@media \(max-width: 800px\) \{[\s\S]*?\.side a\[aria-current\] \{ font-weight: inherit; \}/);
  });
});

describe('smaller things', () => {
  it('nothing sticks out of its box in a very narrow window, or is squeezed in a middling one', () => {
    expect(css(OPTIONS)).toMatch(/\.setting select \{[^}]*max-width: 100%;/);
    expect(css(OPTIONS)).toMatch(/@media \(max-width: 380px\) \{[\s\S]*?\.setting \.seg \{[^}]*flex-direction: column;/);
    expect(css(OPTIONS)).toMatch(/@media \(max-width: 960px\) \{\s*\.setting \{[^}]*flex-wrap: wrap;/);
  });
  // the design notes are only on the owner's computer
  it.runIf(existsSync('design/tokens.css'))('the notes in tokens.css say what the colours really measure', () => {
    const [dark = '', light = ''] = readFileSync('design/tokens.css', 'utf8').split("[data-theme='light']");
    for (const [block, box] of [[dark, '#1b1d22'], [light, '#ffffff']] as const) {
      const notes = [...block.matchAll(/--(text|text-2|muted|accent|ok|warn): (#[0-9a-f]{6}); \/\* ([\d.]+):1/g)];
      expect(notes).toHaveLength(6);
      for (const [, name, hex, said] of notes) expect(Math.abs(ratio(hex as string, box) - Number(said)), name).toBeLessThan(0.06);
    }
  });
  it('the two and three way choices answer the pointer, but not when they are switched off', () => {
    expect(css(OPTIONS)).toMatch(/\.seg label:hover input:not\(:checked\):not\(:disabled\) \+ span \{[^}]*var\(--surface-2\)/);
  });
  it('Clear history has a line of its own, with a warning beside it, and keeps its red', async () => {
    await mount();
    const row = document.getElementById('clear-history')?.closest('.setting');
    expect(row?.querySelectorAll('button')).toHaveLength(1);
    expect(row?.querySelector('.help')?.textContent).toBe("You can't get it back. Your stats stay as they are.");
    expect(document.getElementById('clear-history')?.className).toContain('danger');
  });
});
