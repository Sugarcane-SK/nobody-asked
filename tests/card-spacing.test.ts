// The spacing of the three stats pictures (owner, 2026-12-26: even gaps). Classic and Minimal are measured here;
// the receipt's own layout is in receipt-layout.test.ts. Widths are pretend, so what is checked is the rule, not a typeface.
import { describe, expect, it } from 'vitest';
import { CARD_HEIGHT, CARD_WIDTH, drawStatsCard, type CardContext, type CardOptions } from '../src/options/stats-card';
import { plainCount } from '../src/core/words';

const stats = { dodged: 54, refreshes: 171, secondsDodged: 2098, longestFight: 23, gaveUp: 0, covered: 0, since: 1 };
const MARGIN = 64;
const CAPS = 0.7; // how tall capitals and digits stand in the plain typefaces

interface Printed { text: string; left: number; right: number; top: number; base: number; size: number; squeezed: boolean }

function draw(style: 'classic' | 'minimal', options: CardOptions, s = stats, ratio = 0.53): Printed[] {
  const printed: Printed[] = [];
  const state = { font: '', textAlign: 'left' } as Record<string, unknown>;
  const size = (): number => Number(/(\d+)px/.exec(String(state['font']))?.[1]);
  // like a real typeface, each letter keeps a little room to its left: a twentieth of its size
  const api: Record<string, unknown> = {
    measureText: (t: string) => ({ width: t.length * size() * ratio, actualBoundingBoxLeft: -size() * 0.05, actualBoundingBoxRight: t.length * size() * ratio }),
    fillText: (text: string, x: number, base: number, max = Infinity) => {
      const full = text.length * size() * ratio;
      const start = state['textAlign'] === 'right' ? x - Math.min(full, max) : x;
      printed.push({ text, left: start + size() * 0.05, right: start + Math.min(full, max), top: base - size() * CAPS, base, size: size(), squeezed: full > max });
    },
  };
  const ctx = new Proxy(state, { get: (t, k: string) => api[k] ?? t[k] ?? (() => {}), set: (t, k: string, v) => ((t[k] = v), true) });
  drawStatsCard(ctx as unknown as CardContext, s, style, options);
  return printed;
}

/** Classic's figures: the value over its label, side by side. */
const LABEL = /^(of ads not watched|refresh(es)? spent|longest argument)$/;
const cells = (printed: Printed[]): [Printed, Printed][] => printed.flatMap((p, i) => (LABEL.test(p.text) ? [[printed[i - 1] as Printed, p] as [Printed, Printed]] : []));

const short = 'An advert. How lovely.';
const long = 'This advert has now been refreshed so many times that the two of us are practically family by this point, honestly.';
const off = { adTime: false, refreshes: false, longest: false };
const CASES: [string, CardOptions, typeof stats][] = [
  ['plain', {}, stats],
  ['a joke', { roast: short }, stats],
  ['a joke and the date', { roast: short, date: '26 Dec 2026' }, stats],
  ['a joke of two lines and the date', { roast: long, date: '26 Dec 2026' }, stats],
  ['no figures', off, stats],
  ['one figure and a joke', { ...off, longest: true, roast: short }, stats],
  ['one ad', { roast: short }, { ...stats, dodged: 1, refreshes: 1, longestFight: 1 }],
  ['a thousand ads', { roast: long }, { ...stats, dodged: 1234, refreshes: 4321, secondsDodged: 98_765 }],
];

describe.each(['classic', 'minimal'] as const)('%s', (style) => {
  const edge = style === 'classic' ? 24 + MARGIN : MARGIN; // Classic starts after its red stripe
  const footer = 'No AI inside. Nobody asked.';

  it.each(CASES)('%s: the same margin above and below, and one left edge', (_n, options, s) => {
    const printed = draw(style, options, s);
    const beside = cells(printed).slice(1).flat(); // the second and third figure
    expect(printed.at(-1)?.text).toBe(footer);
    expect(Math.abs((printed.at(-1)?.base ?? 0) - (CARD_HEIGHT - MARGIN))).toBeLessThanOrEqual(1);
    // the mark is in the first row, so the name is not at the edge; the caption follows the number
    const first = printed.filter((p) => p.text !== 'Nobody Asked' && !beside.includes(p) && !/^\d+ Dec/.test(p.text) && !/^ads? dodged$/.test(p.text));
    expect(first.length).toBeGreaterThanOrEqual(2);
    for (const p of first) expect(Math.abs(p.left - edge), p.text).toBeLessThanOrEqual(0.5);
    for (const p of printed) expect(p.right, p.text).toBeLessThanOrEqual(CARD_WIDTH - MARGIN + 0.5);
  });

  it.each(CASES)('%s: equal gaps between the parts', (_n, options, s) => {
    const printed = draw(style, options, s).filter((p) => !/^\d+ Dec/.test(p.text));
    const name = printed.find((p) => p.text === 'Nobody Asked') as Printed;
    const roast = printed.filter((p) => options.roast !== undefined && options.roast.includes(p.text.replace(/"/g, '')) && p.text.length > 8);
    const number = printed.find((p) => p.text === plainCount(s.dodged)) as Printed;
    const caption = printed.find((p) => /^ads? dodged$/.test(p.text)) as Printed;
    const figures = style === 'classic' ? cells(printed).flat() : printed.filter((p) => /refresh|not watched/.test(p.text) && !roast.includes(p));
    const block = (ps: Printed[]): [number, number] => [Math.min(...ps.map((p) => p.top)), Math.max(...ps.map((p) => p.base))];
    // in Minimal the mark is a visible square of 72 around the name
    const head: [number, number] = style === 'minimal' ? [MARGIN, MARGIN + 72] : block([name]);
    const parts = [head, ...(style === 'minimal' && roast.length > 0 ? [block(roast)] : []), block([number, caption]),
      ...(figures.length > 0 ? [block(figures)] : []), ...(style === 'classic' && roast.length > 0 ? [block(roast)] : []), block([printed.at(-1) as Printed])];
    const gaps = parts.slice(1).map(([top], i) => top - (parts[i] as [number, number])[1]);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(2);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(36);
    expect(Math.abs((head[0]) - MARGIN)).toBeLessThanOrEqual(1);
  });

  it.each([0.5, 0.56])('squashes no letters to make them fit, with letters %s as wide as their size', (ratio) => {
    for (const [, options, s] of CASES) {
      if (options.roast === long) continue; // as long as the editor allows, and shown whole: it may be narrowed
      for (const p of draw(style, options, s, ratio)) expect(p.squeezed, p.text).toBe(false);
    }
  });

  // The number and its words on one line (owner, 2026-12-26).
  it.each(CASES)('%s: the number and "ads dodged" are one line', (_n, options, s) => {
    const printed = draw(style, options, s);
    const number = printed.find((p) => p.text === plainCount(s.dodged)) as Printed;
    const caption = printed[printed.indexOf(number) + 1] as Printed;
    expect(caption.text).toBe(s.dodged === 1 ? 'ad dodged' : 'ads dodged');
    expect(caption.base).toBe(number.base);
    expect(caption.left - number.right).toBeGreaterThanOrEqual(16);
    expect(caption.left - number.right).toBeLessThanOrEqual(32);
  });

  it('puts the date on the same line as the name', () => {
    const printed = draw(style, { date: '26 Dec 2026' });
    expect(printed.find((p) => p.text === '26 Dec 2026')?.base).toBe(printed.find((p) => p.text === 'Nobody Asked')?.base);
  });
});

it.each(CASES)('classic, %s: the figures stand side by side, alike, each value over its label', (_n, options, s) => {
  const figures = cells(draw('classic', options, s));
  expect(figures.length).toBe([options.adTime, options.refreshes, options.longest].filter((on) => on !== false).length);
  expect(new Set(figures.map(([v]) => `${v.size} ${v.base}`)).size).toBeLessThanOrEqual(1);
  expect(new Set(figures.map(([, l]) => `${l.size} ${l.base}`)).size).toBeLessThanOrEqual(1);
  for (const [v, l] of figures) expect(Math.abs(v.left - l.left), l.text).toBeLessThanOrEqual(0.5);
  const steps = figures.slice(1).map(([v], i) => v.left - ((figures[i] as [Printed, Printed])[0].left));
  for (const step of steps) expect(Math.abs(step - (steps[0] ?? 0))).toBeLessThanOrEqual(1);
  for (const [i, [v, l]] of figures.slice(1).entries()) expect(Math.min(v.left, l.left) - Math.max(...(figures[i] as [Printed, Printed]).map((p) => p.right))).toBeGreaterThanOrEqual(24);
});
