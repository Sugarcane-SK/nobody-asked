import { describe, expect, it } from 'vitest';
import { EMPTY_STATS } from '../src/core/stats';
import { cardContent, CARD_HEIGHT, CARD_WIDTH, drawStatsCard, type CardContext, type CardOptions, plainDuration, receiptLines, shareText, wellFormed } from '../src/options/stats-card';
import { plainCount } from '../src/core/words';

const stats = { dodged: 14, refreshes: 22, secondsDodged: 200, longestFight: 7, gaveUp: 0, covered: 0, since: 1 };

describe('cardContent', () => {
  it('summarises the stats', () => {
    expect(cardContent(stats)).toEqual({
      big: '14',
      caption: 'ads dodged',
      rows: [['3m 20s+', 'of ads not watched'], ['22', 'refreshes spent'], ['7 refreshes', 'longest argument']],
      footer: 'No AI inside. Nobody asked.',
    });
  });

  it('uses singular wording and skips the time row when no ad length was measured', () => {
    const c = cardContent({ ...stats, dodged: 1, refreshes: 1, secondsDodged: 0, longestFight: 1 });
    expect(c.caption).toBe('ad dodged');
    expect(c.rows).toEqual([['1', 'refresh spent'], ['1 refresh', 'longest argument']]);
  });

  it('handles an empty history', () => {
    expect(cardContent(EMPTY_STATS).big).toBe('0');
  });
});

describe('drawStatsCard', () => {
  function recorder() {
    const texts: string[] = [];
    const rects: number[][] = [];
    const ctx: CardContext = {
      fillStyle: '',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, bezierCurveTo: () => {}, arc: () => {}, arcTo: () => {}, closePath: () => {}, fill: () => {}, stroke: () => {},
      fillRect: (...a: number[]) => void rects.push(a),
      fillText: (t: string) => void texts.push(t),
      measureText: () => ({ width: 0 }) as TextMetrics,
    };
    return { ctx, texts, rects };
  }

  it('paints the background and draws every line of text', () => {
    const { ctx, texts, rects } = recorder();
    drawStatsCard(ctx, stats);
    expect(rects[0]).toEqual([0, 0, CARD_WIDTH, CARD_HEIGHT]);
    expect(texts).toEqual([
      'Nobody Asked',
      '14',
      'ads dodged',
      '3m 20s+',
      'of ads not watched',
      '22',
      'refreshes spent',
      '7 refreshes',
      'longest argument',
      'No AI inside. Nobody asked.',
    ]);
  });
});

describe('the other card designs', () => {
  const full = { dodged: 14, refreshes: 22, secondsDodged: 200, longestFight: 7, gaveUp: 1, covered: 0, since: 1 };

  it('lists the receipt lines, and only claims ad time when it was measured', () => {
    expect(receiptLines(full)).toEqual([
      ['Ads dodged', '14'],
      ['Ad time not watched', '3m 20s+'],
      ['Refreshes spent', '22'],
      ['Longest argument', '7'],
      ['Times surrendered', '1'],
    ]);
    expect(receiptLines({ ...full, secondsDodged: 0 }).map(([l]) => l)).not.toContain('Ad time not watched');
  });

  it('writes share text with counts only', () => {
    expect(shareText(full)).toBe('I\'ve dodged 14 YouTube ads. Nobody asked.');
    expect(shareText({ ...full, dodged: 1 })).toBe('I\'ve dodged one YouTube ad. Nobody asked.');
  });

  for (const style of ['receipt', 'classic', 'minimal'] as const) {
    it(`draws the ${style} design: full-size background, and never says "saved"`, () => {
      const texts: string[] = [];
      const rects: number[][] = [];
      const ctx = new Proxy(
        { fillRect: (...a: number[]) => void rects.push(a), fillText: (t: string) => void texts.push(t) },
        { get: (target, key) => (key in target ? target[key as keyof typeof target] : () => ({ width: 0 })), set: () => true },
      ) as unknown as CardContext;
      drawStatsCard(ctx, full, style);
      expect(rects[0]).toEqual([0, 0, CARD_WIDTH, CARD_HEIGHT]);
      expect(texts.join(' ')).toContain('14');
      expect(texts.join(' ').toLowerCase()).not.toContain('saved');
    });
  }
});

// The owner, 2026-12-26: all capitals on the receipt alone, like a till's; "Nobody Asked" on the other two.
describe('the name beside the mark', () => {
  for (const [style, name] of [['receipt', 'NOBODY ASKED'], ['classic', 'Nobody Asked'], ['minimal', 'Nobody Asked']] as const) {
    it(`${style}: is written "${name}"`, () => {
      const texts: string[] = [];
      const ctx = new Proxy(
        { fillText: (t: string) => void texts.push(t) },
        { get: (target, key) => (key in target ? target[key as keyof typeof target] : () => ({ width: 0 })), set: () => true },
      ) as unknown as CardContext;
      drawStatsCard(ctx, stats, style);
      expect(texts.filter((t) => t.toLowerCase() === 'nobody asked')).toEqual([name]);
    });
  }
});

describe('every card signs off the same way', () => {
  for (const style of ['receipt', 'classic', 'minimal'] as const) {
    it(`${style} ends with "No AI inside. Nobody asked."`, () => {
      const texts: string[] = [];
      const ctx = new Proxy(
        { fillText: (t: string) => void texts.push(t) },
        { get: (target, key) => (key in target ? target[key as keyof typeof target] : () => ({ width: 0 })), set: () => true },
      ) as unknown as CardContext;
      drawStatsCard(ctx, stats, style);
      expect(texts.at(-1)?.toLowerCase()).toBe('no ai inside. nobody asked.');
    });
  }
});

describe('the receipt', () => {
  it('carries no date', () => {
    const texts: string[] = [];
    const ctx = new Proxy(
      { fillText: (t: string) => void texts.push(t) },
      { get: (target, key) => (key in target ? target[key as keyof typeof target] : () => ({ width: 0 })), set: () => true },
    ) as unknown as CardContext;
    drawStatsCard(ctx, stats, 'receipt');
    expect(texts).toContain('OFFICIAL RECEIPT');
    expect(texts.join(' ')).not.toMatch(/\b20\d\d\b/);
  });
});

describe('what the user chooses to put on a card', () => {
  const full = { dodged: 14, refreshes: 22, secondsDodged: 200, longestFight: 7, gaveUp: 1, covered: 0, since: 1 };
  const draw = (style: 'receipt' | 'classic' | 'minimal', options: CardOptions): string[] => {
    const texts: string[] = [];
    const ctx = new Proxy(
      { fillText: (t: string) => void texts.push(t) },
      { get: (target, key) => (key in target ? target[key as keyof typeof target] : () => ({ width: 0 })), set: () => true },
    ) as unknown as CardContext;
    drawStatsCard(ctx, full, style, options);
    return texts;
  };

  for (const style of ['receipt', 'classic', 'minimal'] as const) {
    it(`${style}: shows the date and the roast only when asked, and keeps the sign-off last`, () => {
      const plain = draw(style, {}).join(' | ');
      expect(plain).not.toContain('13 Dec 2026'.toUpperCase());
      expect(plain).not.toContain('13 Dec 2026');
      const texts = draw(style, { date: '13 Dec 2026', roast: 'An advert. How lovely.' });
      expect(texts.join(' | ').toLowerCase()).toContain('13 dec 2026');
      expect(texts.join(' | ')).toContain('"An advert. How lovely."');
      expect(texts.at(-1)?.toLowerCase()).toBe('no ai inside. nobody asked.');
    });

    it(`${style}: leaves out the figures that are switched off`, () => {
      expect(draw(style, {}).join(' | ').toLowerCase()).toContain('longest argument');
      const bare = draw(style, { adTime: false, refreshes: false, longest: false }).join(' | ').toLowerCase();
      expect(bare).not.toContain('longest argument');
      expect(bare).not.toContain('refreshes');
      expect(bare).not.toContain('3m 20s');
      expect(bare).toContain('14');
    });

    it(`${style}: a long roast is split over lines, never cut`, () => {
      const roast = 'This advert has now been refreshed so many times that the two of us are practically family by this point, honestly.';
      const lines = draw(style, { roast }).filter((t) => roast.includes(t.replace(/"/g, '')) && t.length > 8);
      expect(lines.join(' ').replace(/"/g, '')).toBe(roast);
    });
  }

  it('puts the roast in the post text when given one', () => {
    expect(shareText(full, 'An advert. How lovely.')).toBe('"An advert. How lovely." I\'ve dodged 14 YouTube ads. Nobody asked.');
    expect(shareText(full, '')).toBe('I\'ve dodged 14 YouTube ads. Nobody asked.');
  });
});

describe('the minimal card', () => {
  it('gives the longest argument its unit, as the other cards do', () => {
    const drawn: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => (key in target ? target[key] : key === 'fillText' ? (t: string) => drawn.push(t) : () => ({ width: 0, addColorStop: () => {} })),
      set: (target, key: string, value) => ((target[key] = value), true),
    }) as unknown as CanvasRenderingContext2D;
    drawStatsCard(ctx, { dodged: 2, refreshes: 4, secondsDodged: 0, longestFight: 1, gaveUp: 0, covered: 0, since: 1 }, 'minimal', {});
    expect(drawn.join(' ')).toContain('Longest argument: 1 refresh.');
  });
});

// Found in the bug hunt of 2026-12-15: whatever is stored, the card and the post text stay plain and usable.
describe('odd values never reach the card or the post as they are', () => {
  const huge = { dodged: 1e21, refreshes: 1e22, secondsDodged: 1e30, longestFight: 1e23, gaveUp: 1e24, covered: 0, since: 1 };
  const EXPONENT = /\de\+\d|NaN|Infinity/;

  it('prints a count as plain digits', () => {
    expect(plainCount(0)).toBe('0');
    expect(plainCount(14)).toBe('14');
    expect(plainCount(14.9)).toBe('14');
    expect(plainCount(1e21)).toBe('1,000,000,000,000,000,000,000');
    expect(plainCount(Number.MAX_VALUE)).toMatch(/^[\d,]+$/);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1, undefined as unknown as number]) expect(plainCount(bad)).toBe('0');
  });

  it('prints a duration without an exponent however long', () => {
    expect(plainDuration(200)).toBe('3m 20s');
    for (const s of [1e21, 1e30, Number.MAX_VALUE, Number.POSITIVE_INFINITY, Number.NaN]) expect(plainDuration(s)).not.toMatch(EXPONENT);
  });

  it('keeps exponents out of every card and the post text', () => {
    const c = cardContent(huge);
    expect(c.big).toBe('1,000,000,000,000,000,000,000');
    expect([c.big, ...c.rows].join('|')).not.toMatch(EXPONENT);
    expect(receiptLines(huge).flat().join('|')).not.toMatch(EXPONENT);
    expect(shareText(huge)).toBe('I\'ve dodged 1,000,000,000,000,000,000,000 YouTube ads. Nobody asked.');
    for (const style of ['receipt', 'classic', 'minimal'] as const) {
      const texts: string[] = [];
      const noop = () => ({ width: 0 });
      const ctx = new Proxy({}, { get: (_t, key) => (key === 'fillText' ? (t: string) => void texts.push(t) : noop), set: () => true }) as unknown as CardContext;
      drawStatsCard(ctx, huge, style, { date: '15 Dec 2026' });
      expect(texts.length).toBeGreaterThan(0);
      expect(texts.join('|')).not.toMatch(EXPONENT);
    }
  });

  it('replaces half of an emoji pair, so the text can always go in a link', () => {
    expect(wellFormed('half \ud83d emoji')).toBe('half � emoji');
    expect(wellFormed('\udc00 start')).toBe('� start');
    expect(wellFormed('end \ud83d')).toBe('end �');
    expect(wellFormed('whole 😀 emoji')).toBe('whole 😀 emoji');
    expect(() => encodeURIComponent(shareText(stats, 'half \ud83d emoji'))).not.toThrow();
    expect(shareText(stats, 'half \ud83d emoji')).toContain('"half � emoji"');
  });
});
