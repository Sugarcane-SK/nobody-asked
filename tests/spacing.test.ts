/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountOptions, type PageDeps } from '../src/options/page';
import { KEYS, memoryStore } from '../src/core/storage';

const css = (f: string): string => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (f: string, selector: string): string => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\})\\s*${esc} \\{([^}]*)\\}`, 'm').exec(css(f))?.[1] ?? '';
};

// Owner, 26 December 2026: spacing follows the 8-point grid. Steps of 8, and 4 for things that belong together.
describe('Settings, the welcome page and the popup keep to the grid', () => {
  it.each(['src/options/options.css', 'src/welcome/welcome.css', 'src/popup/popup.css'])('%s: every margin, padding and gap is a multiple of 4', (f) => {
    const off: string[] = [];
    let seen = 0;
    for (const [whole, value] of css(f).matchAll(/(?:margin|padding|gap)(?:-(?:top|right|bottom|left))?:\s*([^;}]+)/g)) {
      for (const [, n] of (value ?? '').matchAll(/(-?[\d.]+)px/g)) {
        seen += 1;
        if (Number(n) % 4 !== 0) off.push(whole);
      }
      if (/\d(em|rem)\b/.test(value ?? '')) off.push(whole);
    }
    expect(seen).toBeGreaterThan(10);
    expect(off).toEqual([]);
  });

  // a later or stronger rule would win without the checks above and below noticing, so there may be only one
  it('nothing sets the room of a section, or the place of the demo button, a second time', () => {
    const setting = (f: string, selector: RegExp, property: RegExp): string[] =>
      [...css(f).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, s = '', body = '']) => s.split(',').some((one) => selector.test(one.trim())) && property.test(body)).map(([, s = '']) => s.trim());
    expect(setting('src/options/options.css', /^section$/, /(^|[\s;])padding/)).toEqual(['section']);
    // the welcome page has a row of them, and a smaller room in a low window
    expect(setting('src/welcome/welcome.css', /^section$/, /(^|[\s;])padding/)).toEqual(['section', 'section, main > .buttons']);
    expect(setting('src/welcome/welcome.css', /^(section)?#(how|ready|good-to-know)$/, /padding(-bottom)?:/)).toEqual([]);
    expect(setting('src/welcome/welcome.css', /^\.demo-frame > \.btn$/, /width|min-height/)).toEqual(['.demo-frame > .btn']);
    // under the pretend ad, and nowhere else
    expect(setting('src/welcome/welcome.css', /^\.demo-frame > \.btn$/, /order/)).toHaveLength(1);
    // at any height and any zoom (owner, 2026-12-26: it used to jump above the ad in a low window)
    expect(css('src/welcome/welcome.css').match(/(?<!b)order: /g)).toHaveLength(1);
    expect(css('src/welcome/welcome.css')).toMatch(/@media \(max-height: 700px\) \{[^@]*\.stage \{ height: clamp\(208px, calc\(100vh - 376px\), 400px\); \}/);
  });

  it('a section has the same room above it and below it, whatever it ends with', () => {
    // one page is open at a time since 26 December 2026: main's 32 above it, its own 32 below
    expect(rule('src/options/options.css', 'section')).toMatch(/padding: 0 0 32px;/);
    expect(css('src/options/options.css')).toMatch(/section > :last-child, section > :last-child > :last-child \{ margin-bottom: 0; \}/);
    // settings lie in a box since 26 December 2026, so every row keeps its room, the last one too
    expect(css('src/options/options.css')).toMatch(/\n\.panel \{ padding: 0 24px;/);
    expect(css('src/options/options.css')).not.toMatch(/\.setting[^{]*\{ padding-(top|bottom)/);
  });

  // Owner, 26 December 2026: the same room below the last button as above the section
  it('the welcome page keeps that rule too, down to its last buttons, and no page ends in a bigger gap', () => {
    const welcome = css('src/welcome/welcome.css');
    // 24 and 24 make the 48 between a box and the next heading, now that boxes have taken the place of rules
    expect(welcome).toMatch(/\nsection \{ padding: 24px 0; \}/);
    expect(rule('src/welcome/welcome.css', 'main > .buttons')).toMatch(/padding: 24px 0;/);
    expect(rule('src/welcome/welcome.css', 'main')).toMatch(/padding: 32px 24px 0;/);
    expect(rule('src/options/options.css', 'main')).toMatch(/padding: 32px 24px 0;/);
    expect(welcome).toMatch(/@media \(max-height: 700px\) \{[^@]*section, main > \.buttons \{ padding: 16px 0; \}/);
  });

  // Owner, 26 December 2026: the arrow in a drop-down keeps off the edge
  it.each(['src/options/options.css', 'src/popup/popup.css'])('%s: the arrow of a drop-down has the same room beside it as the words have', (f) => {
    const sheet = css(f);
    expect(sheet).toMatch(/\nselect \{ appearance: none; padding: 0 40px 0 12px; background: [^;]*var\(--arrow\) right 12px center \/ 16px 16px no-repeat; [^}]*\}/);
    // no other rule may take the arrow or its room away again, but for high contrast, where the browser draws its own
    for (const [, s = '', body = ''] of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/\bselect\b/.test(s) || s.trim() === 'select') continue;
      expect(body, s.trim()).not.toMatch(/(^|[\s;])(padding|background)\s*:/);
    }
    expect(sheet).toMatch(/@media \(forced-colors: active\) \{ select \{ appearance: auto; background-image: none; \} \}/);
  });

  // Owner, 26 December 2026: no handle to resize a text box; it scrolls
  it('the joke boxes scroll, have no handle in the corner, and never show half a line', () => {
    const box = rule('src/options/options.css', 'textarea');
    expect(box).toMatch(/resize: none;/);
    // 4 of padding is what a 24 line leaves empty above its letters, so the next line stays out of sight
    expect(box).toMatch(/padding: 4px 12px; line-height: 24px;/);
  });

  // Owner, 26 December 2026: "Your Card" is as large as the other headings
  it('"Your Card" is a heading you can see, between the section title and the labels', () => {
    expect(rule('src/options/options.css', '.card-head h3')).toMatch(/font-size: 20px; line-height: 24px;/);
    expect(readFileSync('src/options/page.ts', 'utf8')).toContain("cardTitle = el(doc, 'h3', { id: 'card-title' })");
  });

  // Owner, 26 December 2026: text comes in a short list of sizes
  it.each(['src/options/options.css', 'src/welcome/welcome.css', 'src/popup/popup.css'])('%s: text comes in a short list of sizes', (f) => {
    const sizes = [...css(f).matchAll(/font(?:-size)?:[^;}]*/g)].flatMap(([rule]) => [...rule.replace(/\/\s*[\d.]+(px)?/, '').matchAll(/([\d.]+)px/g)].map(([, n]) => Number(n)));
    expect(sizes.length).toBeGreaterThan(5);
    // 40 is the welcome line in a narrow window
    expect(sizes.filter((n) => ![12, 14, 16, 20, 28, 40, 48, 64].includes(n))).toEqual([]);
    const lines = [...css(f).matchAll(/line-height:\s*([\d.]+)px/g)].map(([, n]) => Number(n));
    // 22 is the pair of choices: with its two edges and padding it makes 40
    expect(lines.filter((n) => n % 4 !== 0 && n !== 22)).toEqual([]);
  });

  it('an opening line keeps its distance from a box under it, also with a hidden line between them', () => {
    const [, selector = ''] = /(section > \.hint:has[^{]*) \{ margin-bottom: 0; \}/.exec(css('src/options/options.css')) ?? [];
    document.body.innerHTML = '<section><p class="hint" id="intro"></p><p class="hint" id="none" hidden></p><div id="full"></div></section>';
    const flat = (id: string): boolean => document.getElementById(id)!.matches(selector);
    expect([flat('intro'), flat('none')]).toEqual([false, false]);
    document.getElementById('none')!.hidden = false;
    document.getElementById('full')!.hidden = true;
    expect([flat('intro'), flat('none')]).toEqual([false, true]);
  });

  it('the demo button is as wide as the box above it', () => {
    expect(rule('src/welcome/welcome.css', '.demo-frame > .btn')).toMatch(/order: 1;.*width: 100%;.*min-height: 56px/);
  });
});

describe('the headings, and the number that leads the box', () => {
  const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
  const mount = async (dodged: number): Promise<void> => {
    const canvas = document.createElement('canvas');
    canvas.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true })) as unknown as HTMLCanvasElement['getContext'];
    const store = memoryStore({ [KEYS.stats]: { dodged, refreshes: 3, secondsDodged: 15, longestFight: 2, gaveUp: 0, covered: 0, since: 1 } });
    const deps: PageDeps = { store, download: vi.fn(), copyImage: () => Promise.resolve(), copyText: () => Promise.resolve(), version: '9.9.9', browser: 'T', openUrl: vi.fn(), readFile: () => Promise.resolve('{}'), confirm: () => true, makeCanvas: () => canvas };
    await mountOptions(document, deps);
  };
  beforeEach(() => void (document.body.innerHTML = '<main id="app"></main>'));

  it('the menu says what the headings say', async () => {
    await mount(74);
    const headings = [...document.querySelectorAll('section > h2')].map((h) => h.textContent);
    expect(headings).toEqual(['What It Does', 'Stats & Sharing', 'Roasts', 'Dodge History', 'About & Privacy']);
    expect([...document.querySelectorAll('.side a')].map((a) => a.textContent)).toEqual(headings);
  });
  it.each([[74, '74 ads dodged'], [1, '1 ad dodged'], [0, '0 ads dodged']])('%i dodged reads as one line', async (n, words) => {
    await mount(n);
    expect($('stats-headline').textContent).toBe(words);
    expect($('stats-headline').contains($('stat-dodged'))).toBe(true);
  });
});

// Owner, 26 December 2026: the name has a capital N and A everywhere. The receipt alone prints it all in capitals.
describe('the name', () => {
  it.each(['src/options/page.ts', 'src/popup/page.ts', 'src/welcome/page.ts', 'src/content/overlay.ts'])('%s writes it as Nobody Asked', (f) => {
    const source = readFileSync(f, 'utf8');
    expect(source).toMatch(/'Nobody Asked'/);
    expect(source).not.toMatch(/'nobody asked'/);
  });
});

// From a check of all four screens against the usual standards, 26 December 2026
describe('small things a standards check found', () => {
  it('the popup has a heading, so a screen reader can say where it is', () => {
    expect(readFileSync('src/popup/page.ts', 'utf8')).toMatch(/'h1', \{ class: 'wordmark' \}/);
  });
  it('the roast picker is called "Add a roast line", without reading out all its options', () => {
    expect(readFileSync('src/options/page.ts', 'utf8')).toMatch(/id: 'card-roast', 'aria-label': 'Add a roast line'/);
  });
  it('main headings start their words with capitals on both pages', () => {
    const source = readFileSync('src/welcome/page.ts', 'utf8');
    for (const h of ["'See It Once'", "'Before You Go'"]) expect(source).toContain(h);
  });
  it('every list you can open shows the hand, like the buttons do', () => {
    expect(css('src/options/options.css')).toMatch(/select:not\(:disabled\) \{ cursor: pointer; \}/);
  });
});
