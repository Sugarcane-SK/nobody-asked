// @vitest-environment jsdom
//
// 0.17.6: nothing on the cover lies on anything else, or goes missing. Found by an outside reviewer (two player widths), then at
// every size with combinations/cover.mjs, which measures the real layout. jsdom has none: these keep the rules from being lost.
// On 0.17.5 all of them fail but the two about staying in the middle.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createOverlay, HOST_ID, type Overlay } from '../src/content/overlay';
import { DEFAULT_PACK } from '../src/core/roasts';

const root = (): ShadowRoot => document.getElementById(HOST_ID)?.shadowRoot as ShadowRoot;
const find = <T extends HTMLElement>(s: string): T => root().querySelector(s) as T;
const css = (): string => find('style').textContent ?? '';
const rule = (selector: string): string => css().split(`\n${selector} {`)[1]?.split('}')[0] ?? '';
const box = (left: number, top: number, width: number, height: number): DOMRect => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
let cover: Overlay;

beforeEach(() => {
  document.body.innerHTML = '<div id="movie_player"></div>';
  cover = createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay() {} });
  cover.spotted(0, 'pre');
});
afterEach(() => { cover.hide(); Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect'); });

describe('the cover has a row for each part', () => {
  it('logo, joke, message, button: none is laid over the others', () => {
    expect(css()).toMatch(/:host \{[^}]*container-type: size/); // or no size below means anything
    expect(rule('.wrap.cover')).toMatch(/display: grid; grid-template: minmax\(min-content, 1fr\) auto auto minmax\(min-content, 1fr\)/);
    expect(css()).toContain('.wrap.cover .card { display: contents; }');
    for (const [part, row] of [['.brand', 1], ['.line', 2], ['.meta', 3], ['button', 4]] as const) {
      expect(rule(part), part).toContain(`grid-row: ${row};`);
      expect(rule(part), part).not.toMatch(/position/);
    }
    // only the ".voice" for screen readers, the logo's own drawing and the whole layer are placed by hand
    expect([...css().matchAll(/([^{}]+)\{[^{}]*position: (?:absolute|fixed)/g)].map((m) => m[1]?.trim().split('\n').at(-1))).toEqual(['.wrap', '.mark::before', '.mark::after', '.voice']);
  });
  it('the joke, the message and the button are never taken away, however small the player', () => {
    const gone = [...css().matchAll(/([^{}]+)\{[^{}]*display: none/g)].map((m) => m[1]?.trim().split('\n').at(-1));
    expect(gone.length).toBeGreaterThan(3);
    for (const who of gone) if (who !== 'button[hidden]') expect(who).toMatch(/(\.brand|\.mark)$/);
  });
  it('a long joke shrinks with the player, and on the smallest ends in dots', () => {
    expect(css()).toMatch(/\.card\[data-long\] \.line \{ font-size: clamp\(11px, min\([^;]*10cqh - 5px\), 76px\); \}/);
    expect([...css().matchAll(/@container \(max-height: (\d+)px\) \{[^@]*?-webkit-line-clamp: (\d)/g)].map((m) => [Number(m[1]), Number(m[2])])).toEqual([[180, 6], [160, 4], [142, 3]]);
  });
  it('the slip is as wide as its words: a share of that would break every longest line', () => {
    for (const part of ['.line', '.meta']) expect(rule(part), part).not.toMatch(/max-width: [^;]*%/);
    expect(css()).toContain('.wrap.cover .line { max-width: min(17em, 92%); }');
    expect(css()).toContain('.wrap.cover .meta { max-width: 92%; }');
  });
  it('the slip has sizes of its own on a small player', () => {
    expect(css()).toMatch(/@container \(max-width: 320px\) or \(max-height: 190px\) \{\n\s+\.wrap\.toast \.card \{ max-width: 94%;[^}]*font-size: 12px/);
  });
});

describe("the words make room for YouTube's Skip button", () => {
  const skip = { left: 292, top: 119, width: 85, height: 36, radius: 18, frameWidth: 400, frameHeight: 225 };
  const NOWHERE = box(0, 0, 10, 10);
  const put = (joke: DOMRect, message = NOWHERE, button = NOWHERE): void => {
    Range.prototype.getBoundingClientRect = function (this: Range) { return (this.startContainer as Element).className === 'line' ? joke : message; };
    find('button').getBoundingClientRect = () => button;
  };
  const wrap = (): HTMLElement => find('.wrap');
  const room = (): string => `${wrap().dataset['skip'] ?? ''}${wrap().style.getPropertyValue('--beside')}`;
  const CUT = box(60, 120, 280, 30);
  const CLEAR = box(110, 120, 170, 30);

  it('when it would cut through the joke, or through the message', () => {
    put(CUT);
    cover.setOpening(skip);
    expect(room()).toBe('right112px');
    cover.setOpening(null);
    put(NOWHERE, CUT);
    cover.setOpening(skip);
    expect(room()).toBe('right112px');
  });
  it('on the side where it is', () => {
    put(CUT);
    cover.setOpening({ ...skip, left: 23 });
    expect(room()).toBe('left112px');
    for (const side of ['left', 'right']) expect(css()).toContain(`.wrap.cover[data-skip='${side}'] { padding-${side}: var(--beside); }`);
  });
  it('and stay in the middle when it would not: beside it, above it, under it, on the other side', () => {
    for (const [at, where] of [[CLEAR, skip], [box(60, 40, 280, 30), skip], [box(60, 170, 280, 30), skip], [box(120, 120, 270, 30), { ...skip, left: 23 }]] as const) {
      put(at);
      cover.setOpening(where);
      expect(room(), JSON.stringify(at)).toBe('');
      cover.setOpening(null);
    }
  });
  it('and where there is too little beside it', () => {
    put(CUT);
    cover.setOpening({ ...skip, left: 170, width: 200 });
    expect(room()).toBe('');
  });
  it('our own button stays where it is, unless Skip would lie on it', () => {
    put(CUT);
    cover.setOpening(skip);
    expect(wrap().hasAttribute('data-press')).toBe(false);
    expect(css()).toMatch(/\.wrap\[data-skip='right'\]:not\(\[data-press\]\) button \{ position: relative; left: calc\(var\(--beside\) \/ 2\); \}/);
    expect(css()).toMatch(/\.wrap\[data-skip='left'\]:not\(\[data-press\]\) button \{ position: relative; right: calc\(var\(--beside\) \/ 2\); \}/);
    cover.setOpening(null);
    put(NOWHERE, NOWHERE, box(200, 125, 138, 38));
    cover.setOpening(skip);
    expect([room(), wrap().hasAttribute('data-press')]).toEqual(['right112px', true]);
  });
  it('where only the button fits beside it, only the button steps aside', () => {
    const wide = { ...skip, left: 170, width: 150 }; // 166 px beside it
    const shift = (): string => find('button').style.transform;
    Object.defineProperty(find('button'), 'offsetWidth', { value: 138, configurable: true });
    put(CUT, NOWHERE, box(131, 125, 138, 38));
    cover.setOpening(wide);
    expect([room(), shift()]).toEqual(['', 'translateX(-117px)']);
    put(CUT, NOWHERE, NOWHERE); // Skip isn't on it: it stays
    cover.held(true);
    cover.setOpening(wide);
    expect(shift()).toBe('');
    put(CUT, NOWHERE, box(131, 125, 138, 38));
    cover.setOpening({ ...wide, left: 84 }); // on the other side
    expect(shift()).toBe('translateX(119px)');
    cover.setOpening(null);
    expect(shift()).toBe('');
    cover.setOpening({ ...wide, left: 140 }); // too little even for the button
    expect(shift()).toBe('');
  });
  it('do not go back and forth while nothing changes', () => {
    put(CUT);
    cover.setOpening(skip);
    put(box(4, 120, 270, 30)); // they have moved, and are clear of it now
    cover.setOpening(skip);
    expect(room()).toBe('right112px');
  });
  it('are looked at again when they, the button or the player change', () => {
    put(CLEAR);
    cover.setOpening(skip);
    put(CUT);
    cover.setOpening({ ...skip, frameWidth: 401 });
    expect(room()).toBe('right113px');
    put(CLEAR);
    cover.held(true); // another message
    cover.setOpening({ ...skip, frameWidth: 401 });
    expect(room()).toBe('');
    find('.line').textContent = 'Another joke.';
    put(CUT);
    cover.setOpening({ ...skip, frameWidth: 401 });
    expect(room()).toBe('right113px');
  });
  it('are measured from the middle, not from where they were moved to', () => {
    put(CUT);
    cover.setOpening(skip);
    let then = 'nobody looked';
    Range.prototype.getBoundingClientRect = () => { then = room(); return CLEAR; };
    cover.held(true);
    cover.setOpening(skip);
    expect(then).toBe('');
  });
  it('go back to the middle without it, and step aside again when it returns', () => {
    put(CUT);
    cover.setOpening(skip);
    cover.setOpening(null);
    expect(room()).toBe('');
    cover.setOpening(skip);
    expect(room()).toBe('right112px');
  });
});
