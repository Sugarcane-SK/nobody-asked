// Where things land on the receipt picture (0.15.7: white slip, coral tear-off stub, black bar, barcode). The other card
// tests check the words; these check that nothing touches, runs off the paper or loses its place, whatever is printed
// and whichever typeface the computer has.
import { describe, expect, it } from 'vitest';
import { BUILT_IN_PACKS } from '../src/core/roasts';
import { CARD_HEIGHT, CARD_WIDTH, drawStatsCard, type CardContext, type CardOptions } from '../src/options/stats-card';

interface Printed { text: string; left: number; right: number; top: number; bottom: number; size: number; y: number; squeezed: boolean; colour: string }
interface Rect { x: number; y: number; w: number; h: number; colour: string }

const stats = { dodged: 28, refreshes: 61, secondsDodged: 754, longestFight: 6, gaveUp: 1, covered: 0, since: 1 };
const huge = { ...stats, dodged: 1e21, refreshes: 1e22, secondsDodged: 1e30, longestFight: 1e23, gaveUp: 1e24 };

/** A canvas that remembers. `ratio` is how wide a letter is for its size: about 0.55 on Windows, 0.6 on a Mac. */
function draw(ratio: number, options: CardOptions, s = stats) {
  const printed: Printed[] = [];
  const rects: Rect[] = [];
  const mark: number[][] = [];
  const shapes: number[][][] = [];
  const fills: string[] = [];
  const notches: number[][] = [];
  let path: number[][] = [];
  const state = { font: '', textAlign: 'left' } as Record<string, unknown>;
  const size = (): number => Number(/(\d+)px/.exec(String(state['font']))?.[1]);
  // digits have no tails below the line, letters do
  const measure = (t: string): number => t.length * size() * ratio;
  const api: Record<string, unknown> = {
    measureText: (t: string) => ({ width: measure(t) }),
    fillText: (text: string, x: number, y: number, max = Infinity) => {
      const width = Math.min(measure(text), max);
      const left = state['textAlign'] === 'right' ? x - width : state['textAlign'] === 'center' ? x - width / 2 : x;
      printed.push({ text, left, right: left + width, top: y - size() * 0.72, bottom: y + size() * (/^\d+$/.test(text) ? 0.03 : 0.2), size: size(), y, squeezed: measure(text) > max, colour: String(state['fillStyle']) });
    },
    fillRect: (x: number, y: number, w: number, h: number) => void rects.push({ x, y, w, h, colour: String(state['fillStyle']) }),
    arcTo: (x: number, y: number) => void mark.push([x, y]), // only the mark's rounded square uses it
    beginPath: () => void (path = []),
    lineTo: (x: number, y: number) => void path.push([x, y]),
    arc: (x: number, y: number) => void notches.push([x, y]), // the two notches of the tear line, then the dot of the mark
    fill: () => void (path.length > 10 && shapes.push(path) && fills.push(String(state['fillStyle']))), // the slip and its stub; everything else has few corners
  };
  const ctx = new Proxy(state, { get: (t, k: string) => api[k] ?? t[k] ?? (() => {}), set: (t, k: string, v) => ((t[k] = v), true) });
  drawStatsCard(ctx as unknown as CardContext, s, 'receipt', options);
  const xs = (shapes[0] ?? []).map(([x]) => x ?? 0);
  const ys = (shapes[0] ?? []).map(([, y]) => y ?? 0);
  const paper = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  const stub = Math.min(...(shapes[1] ?? []).map(([x]) => x ?? 0)); // where the coral starts
  return {
    printed, mark, shapes, paper, stub, fills, notches,
    holes: rects.filter((r) => r.w === 3 && r.h === 8),
    dots: rects.filter((r) => r.w === r.h && r.w < 6),
    dashes: rects.filter((r) => r.h === 2),
    rules: [...new Set(rects.filter((r) => r.h === 2).map((r) => r.y))],
    bar: rects.filter((r) => r.w > 300 && r.w < 1000),
    code: rects.filter((r) => r.h > 60 && r.w < 10),
  };
}

const off = { adTime: false, refreshes: false, longest: false };
const jokes = BUILT_IN_PACKS.flatMap(({ pack }) => [...pack.spotted.flatMap((t) => t.lines), ...pack.checking, ...pack.cleared, ...pack.gaveUp]);
const longest = [...jokes].sort((a, b) => b.length - a.length)[0] ?? '';
const limit = 'An advert that '.repeat(8).trim().padEnd(120, '!'); // the longest line the editor takes
const CASES: [string, CardOptions, typeof stats][] = [
  ['plain', {}, stats],
  ['a date', { date: '24 Dec 2026' }, stats],
  ['a short roast', { roast: 'Nobody asked.' }, stats],
  ['the longest built-in roast and a date', { roast: longest, date: '24 Dec 2026' }, stats],
  ['a 120-letter roast', { roast: limit }, stats],
  ['one endless word', { roast: 'a'.repeat(120) }, stats],
  ['four long words', { roast: Array(4).fill('a'.repeat(29)).join(' ') }, stats],
  ['every figure switched off', off, stats],
  ['one figure left', { ...off, longest: true }, stats],
  ['one figure left, and not the last', { ...off, refreshes: true, gaveUp: false }, stats],
  ['nothing but the count', { ...off, gaveUp: false }, stats],
  ['nothing but an absurd count', { ...off, gaveUp: false, date: '24 Dec 2026' }, huge],
  ['absurd numbers and a 120-letter roast', { date: '24 Dec 2026', roast: limit }, huge],
];

describe.each([0.55, 0.6])('the receipt, with letters %s as wide as their size', (ratio) => {
  it.each(CASES)('%s: nothing touches and nothing leaves its half of the paper', (_name, options, s) => {
    const { printed, paper, stub, rules, mark, bar, code } = draw(ratio, options, s);
    const [codeTop, codeBottom] = [Math.min(...code.map((r) => r.y)), Math.max(...code.map((r) => r.y + r.h))];
    const black = bar[0] as Rect;
    expect(bar).toHaveLength(1);
    for (const p of printed) {
      const onStub = p.left > stub;
      expect(p.left, p.text).toBeGreaterThanOrEqual((onStub ? stub : paper.left) + 24);
      expect(p.right, p.text).toBeLessThanOrEqual((onStub ? paper.right : stub) - 24);
      expect(p.top, p.text).toBeGreaterThan(paper.top + 20);
      expect(p.bottom, p.text).toBeLessThan(paper.bottom - 20);
      if (onStub) expect(p.bottom <= codeTop - 16 || p.top >= codeBottom, `"${p.text}" and the barcode`).toBe(true);
      else {
        for (const y of rules) expect(p.bottom <= y - 6 || p.top >= y + 8, `"${p.text}" and the rule at ${y}`).toBe(true);
        const inside = p.top >= black.y && p.bottom <= black.y + black.h;
        expect(inside || p.bottom <= black.y - 6 || p.top >= black.y + black.h + 6, `"${p.text}" and the black bar`).toBe(true);
        expect(inside, p.text).toBe(p.text === 'OWED TO ADVERTISERS' || p.text === '$0.00');
      }
    }
    expect(black.x).toBeGreaterThan(paper.left + 16);
    expect(black.x + black.w).toBeLessThan(stub - 16);
    expect(rules).toHaveLength(1);
    const [markRight, markBottom] = [Math.max(...mark.map(([x]) => x ?? 0)), Math.max(...mark.map(([, y]) => y ?? 0))];
    for (const p of printed) expect(p.left >= markRight + 8 || p.top >= markBottom, `"${p.text}" and the mark`).toBe(true);
    expect(markBottom).toBeLessThan(Math.min(...rules));
    for (const [i, a] of printed.entries()) {
      for (const b of printed.slice(i + 1)) {
        const apart = a.right + 8 <= b.left || b.right + 8 <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        expect(apart, `"${a.text}" and "${b.text}"`).toBe(true);
      }
    }
  });

  it('prints every joke whole, on as many as four lines, and squeezes none of them', () => {
    for (const roast of [...jokes, limit]) {
      const { printed } = draw(ratio, { roast });
      const from = printed.findIndex((p) => p.text.startsWith('"'));
      const lines = printed.slice(from, -1);
      expect(lines.map((p) => p.text).join(' ')).toBe(`"${roast}"`);
      expect(lines.length, roast).toBeLessThanOrEqual(4);
      for (const p of lines) expect(p.squeezed, p.text).toBe(false);
    }
  });

  it('makes the count the headline, alone on the stub with its caption', () => {
    const { printed, stub } = draw(ratio, {});
    const count = printed.find((p) => p.text === '28');
    const others = printed.filter((p) => p.text !== '28').map((p) => p.size);
    expect(count?.size).toBeGreaterThanOrEqual(3 * Math.max(...others));
    expect(printed.filter((p) => p.left > stub).map((p) => p.text)).toEqual(['28', 'ads dodged']);
    expect(draw(ratio, {}, { ...stats, dodged: 1 }).printed.map((p) => p.text)).toContain('ad dodged');
  });

  it('runs the dots from just after each label to just before its figure', () => {
    const { printed, dots } = draw(ratio, {});
    for (const [label, value] of [['Ad time not watched', '12m 34s+'], ['Refreshes spent', '61'], ['Longest argument', '6'], ['Times surrendered', '1']]) {
      const l = printed.find((p) => p.text === label);
      const v = printed.find((p) => p.text === value);
      if (l === undefined || v === undefined) throw new Error(`${label} is missing`);
      const row = dots.filter((d) => Math.abs(d.y - l.y) < 10).map((d) => d.x);
      expect(Math.min(...row) - l.right, label).toBeGreaterThanOrEqual(12);
      expect(Math.min(...row) - l.right, label).toBeLessThanOrEqual(28);
      expect(v.left - Math.max(...row), label).toBeGreaterThanOrEqual(12);
      expect(v.left - Math.max(...row), label).toBeLessThanOrEqual(28);
    }
  });
});

// 0.15.0 to 0.15.2 ran the paper off the top of the picture, and it looked trimmed (owner, 2026-12-25).
it('the receipt: the whole slip is in the picture, torn alike at both ends, with the same room on opposite sides', () => {
  const { paper, shapes, stub } = draw(0.55, {});
  expect(paper.top).toBeGreaterThanOrEqual(24);
  expect(CARD_HEIGHT - paper.bottom).toBe(paper.top);
  expect(CARD_WIDTH - paper.right).toBe(paper.left);
  const teeth = (shape: number[][] | undefined, edge: number): number[] => (shape ?? []).filter(([x]) => x === edge).map(([, y]) => Math.round(y ?? 0)).sort((a, b) => a - b);
  expect(teeth(shapes[0], paper.left).length).toBeGreaterThan(30);
  expect(teeth(shapes[0], paper.right)).toEqual(teeth(shapes[0], paper.left));
  expect(teeth(shapes[1], paper.right)).toEqual(teeth(shapes[0], paper.right)); // the coral covers the white exactly
  expect(stub).toBeGreaterThan(CARD_WIDTH / 2);
});

// The old layout had fixed heights: three figures and a two-line joke left a hole in the middle and a squash below.
it.each(CASES)('the receipt, %s: the room is shared out evenly, with no hole and no squash', (_name, options, s) => {
  const { printed, stub, rules, bar, mark } = draw(0.55, options, s);
  const black = bar[0] as Rect;
  const rows = printed.filter((p) => p.left < stub && p.top > (rules[0] ?? 0) && p.bottom < black.y);
  const words = printed.filter((p) => p.left < stub && p.top > black.y + black.h);
  const gaps = [
    (rules[0] ?? 0) - Math.max(...mark.map(([, y]) => y ?? 0)),
    (rows.length > 0 ? Math.min(...rows.map((r) => r.y - r.size * 0.64)) : black.y) - (rules[0] ?? 0) - 2,
    ...(rows.length > 0 ? [black.y - Math.max(...rows.map((r) => r.y))] : []),
    (words[0]?.y ?? 0) - (words[0]?.size ?? 0) * 0.64 - black.y - black.h,
  ];
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(16);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(2);
  expect(Math.max(...gaps)).toBeLessThan(90); // little to print: more air, and still even
  const [last, before] = [words[words.length - 1] as Printed, words[words.length - 2] as Printed];
  expect(Math.abs(last.y - last.size * 0.64 - before.y - (gaps[0] ?? 0))).toBeLessThanOrEqual(2);
  // and as much paper above the logo as below the last line
  const { paper } = draw(0.55, options, s);
  expect(Math.abs(Math.min(...mark.map(([, y]) => y ?? 0)) - paper.top - (paper.bottom - last.y))).toBeLessThanOrEqual(2);
});

/** How far apart two colours are, 1 to 21 (WCAG). */
function contrast(a: string, b: string): number {
  const light = (hex: string): number => {
    const [r = 0, g = 0, bl = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
it('the receipt: white paper, a coral stub, a dark bar, and every word readable on what is under it', () => {
  const { printed, code, bar, fills, stub, dots, rules } = draw(0.55, { roast: 'Nobody asked.' });
  const [paper = '', coral = ''] = fills;
  expect(coral).toBe('#ff4d5e');
  expect(contrast(paper, '#ffffff')).toBeLessThan(1.1);
  expect(contrast(bar[0]?.colour ?? '', paper)).toBeGreaterThan(12);
  for (const p of printed) {
    const inBar = p.text === 'OWED TO ADVERTISERS' || p.text === '$0.00';
    expect(contrast(p.colour, p.left > stub ? coral : inBar ? (bar[0]?.colour ?? '') : paper), p.text).toBeGreaterThanOrEqual(4.5);
    expect(p.size, p.text).toBeGreaterThanOrEqual(19); // smaller, and it is gone at phone size
  }
  for (const r of code) expect(contrast(r.colour, coral)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(dots[0]?.colour ?? '', paper)).toBeGreaterThan(2);
  expect(rules).toHaveLength(1);
});

it.each([stats, { ...stats, dodged: 1 }, { ...stats, dodged: 12345 }, huge])('the receipt: the count and its caption sit in the middle of the stub ($dodged)', (s) => {
  const { printed, paper, stub, code } = draw(0.55, {}, s);
  const [count, caption] = printed.filter((p) => p.left > stub) as [Printed, Printed];
  for (const p of [count, caption]) expect(Math.abs((p.left + p.right) / 2 - (stub + paper.right - 8) / 2), p.text).toBeLessThanOrEqual(1);
  const above = count.y - count.size * 0.64 - paper.top;
  const below = Math.min(...code.map((r) => r.y)) - caption.y;
  expect(Math.abs(above - below)).toBeLessThanOrEqual(3);
});

it('the receipt: the stub has its tear line, a notch at each end and holes all the way between', () => {
  const { notches, holes, stub, paper } = draw(0.55, {});
  expect(notches.slice(0, 2)).toEqual(expect.arrayContaining([[stub, paper.top], [stub, paper.bottom]]));
  expect(holes.length).toBeGreaterThanOrEqual(28);
  for (const h of holes) expect(h.x + 1.5).toBe(stub);
  expect(Math.max(...holes.map((h) => h.y)) - Math.min(...holes.map((h) => h.y))).toBeGreaterThan(440);
});

// The barcode stands on the line of the last words whatever is switched off (found by the review of 2026-12-26).
it.each(CASES)('the receipt, %s: the last line and the foot of the barcode are level', (_name, options, s) => {
  const { printed, code } = draw(0.55, options, s);
  expect(Math.abs(Math.max(...code.map((r) => r.y + r.h)) - (printed.at(-1)?.y ?? 0))).toBeLessThanOrEqual(1);
});
it('the receipt: the number is centred by its ink, not by the room its letters keep', () => {
  const at: Record<string, number> = {};
  let align = '';
  // a digit with 10 px of room on its left and 2 on its right: 100 wide, ink from 10 to 98
  const metrics = { width: 100, actualBoundingBoxLeft: 40, actualBoundingBoxRight: 48 };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) => (k === 'measureText' ? () => metrics : k === 'fillText' ? (t: string, x: number) => void (align === 'center' && (at[t] = x)) : () => {}),
    set: (_t, k, v) => ((k === 'textAlign' && (align = String(v))), true),
  });
  drawStatsCard(ctx as unknown as CardContext, stats, 'receipt', {});
  const middle = (694 + 1142) / 2;
  for (const text of ['28', 'ads dodged']) expect(((at[text] ?? 0) - 40 + (at[text] ?? 0) + 48) / 2, text).toBe(middle);
});
it('the receipt: what sits side by side lines up', () => {
  const { printed, rules, dots, bar, code, stub, paper } = draw(0.55, { date: '26 Dec 2026', roast: 'Nobody asked.' });
  const at = (text: string): Printed => printed.find((p) => p.text === text) as Printed;
  expect(at('26 DEC 2026').y).toBe(at('NOBODY ASKED').y);
  // the barcode stands on the same line as the last words, and is as far from the edges of the stub as the bar is from its own
  expect(Math.abs(Math.max(...code.map((r) => r.y + r.h)) - at('NO AI INSIDE. NOBODY ASKED.').y)).toBeLessThanOrEqual(1);
  const [black] = bar as [Rect];
  const insets = [black.x - (paper.left + 8), stub - black.x - black.w, Math.min(...code.map((r) => r.x)) - stub, paper.right - 8 - Math.max(...code.map((r) => r.x + r.w))];
  expect(Math.max(...insets) - Math.min(...insets)).toBeLessThanOrEqual(1);
  // the leader dots stand under one another, and nothing is drawn between two pixels
  expect(new Set(dots.map((d) => d.x % 12)).size).toBe(1);
  for (const p of printed) expect(Number.isInteger(p.y), p.text).toBe(true);
  expect(rules.every(Number.isInteger)).toBe(true);
});
it('the receipt: the dashed line starts and ends with a whole dash, at the edges of the text', () => {
  const { dashes, printed } = draw(0.55, {});
  expect(new Set(dashes.map((d) => d.w)).size).toBe(1);
  for (const d of dashes) expect(Number.isInteger(d.x)).toBe(true);
  expect(Math.min(...dashes.map((d) => d.x))).toBe(printed.find((p) => p.text === 'Refreshes spent')?.left);
  expect(Math.max(...dashes.map((d) => d.x + d.w))).toBeCloseTo(printed.find((p) => p.text === 'OFFICIAL RECEIPT')?.right ?? 0, 5);
});

// Code 39: nine pieces a letter, bar first, three of them wide; a narrow gap between letters; a star at each end.
// Written out here on its own, so that a slip in the drawing's table cannot hide behind the same slip in the test.
const LETTERS: Record<string, string> = {
  '100001001': 'A', '001001001': 'B', '000011001': 'D', '100011000': 'E', '100000011': 'K',
  '000010011': 'N', '100010010': 'O', '001000110': 'S', '110010000': 'Y', '011000100': ' ', '010010100': '*',
};
it('the receipt: the barcode really says NOBODY ASKED, and nothing else', () => {
  for (const s of [stats, huge]) {
    const { code, paper, stub } = draw(0.55, {}, s);
    const bars = [...code].sort((a, b) => a.x - b.x);
    const pieces: number[] = [];
    bars.forEach((r, i) => {
      if (i > 0) pieces.push(r.x - ((bars[i - 1] as Rect).x + (bars[i - 1] as Rect).w));
      pieces.push(r.w);
    });
    const narrow = Math.min(...pieces);
    expect(narrow).toBeGreaterThanOrEqual(2); // whole pixels, or the bars blur
    for (const p of pieces) expect(p === narrow || (p >= 2.2 * narrow && p <= 3 * narrow), String(p)).toBe(true);
    let said = '';
    for (let i = 0; i < pieces.length; i += 10) {
      said += LETTERS[pieces.slice(i, i + 9).map((p) => (p > narrow ? 1 : 0)).join('')] ?? '?';
      if (i + 9 < pieces.length) expect(pieces[i + 9]).toBe(narrow);
    }
    expect(said).toBe('*NOBODY ASKED*');
    // clear coral on both sides, ten narrow bars wide, or a scanner cannot tell where it starts
    const last = bars[bars.length - 1] as Rect;
    expect((bars[0] as Rect).x - stub).toBeGreaterThanOrEqual(10 * narrow);
    expect(paper.right - 8 - last.x - last.w).toBeGreaterThanOrEqual(10 * narrow);
  }
});
