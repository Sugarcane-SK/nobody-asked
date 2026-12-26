import { describe, expect, it } from 'vitest';
import { cleanPackName, DEFAULT_PACK, LIMITS, parsePack, parseStoredPack, pickLine } from '../src/core/roasts';
import { DEFAULT_SETTINGS, parseCustomPack, parseSettings, resolvePack } from '../src/core/settings';

const minimal = () => ({ name: 'Mine', spotted: [{ from: 0, lines: ['a'] }], checking: ['b'], cleared: ['c'], gaveUp: ['d'] });

// Every odd character is built from its code point, so this file holds no invisible text itself.
const u = (...codes: number[]): string => String.fromCodePoint(...codes);
const ZWSP = u(0x200b);
const NUL = u(0x00);
const BEL = u(0x07);
const DEL = u(0x7f);
const NEL = u(0x85); // C1 "next line"
const CSI = u(0x9b); // C1
const LS = u(0x2028); // line separator
const PS = u(0x2029); // paragraph separator
const ZWJ = u(0x200d);
const INVISIBLE_ONLY = [
  ZWSP,
  u(0x200b, 0x200c, 0x200d),
  u(0x2060),
  u(0xfeff),
  u(0xad),
  ` ${ZWSP} `,
  u(0x200e, 0x200f),
  u(0x3164),
  u(0x115f, 0x1160),
  u(0xfe0f),
  u(0x34f),
  u(0xe0020, 0xe007f),
];
const UNSAFE = new RegExp(`[${u(0)}-${u(0x1f)}${u(0x7f)}-${u(0x9f)}${LS}${PS}]`);

describe('data, pack validator: text typed or imported now (P3-03, P4-5)', () => {
  it('rejects a line that shows as nothing', () => {
    for (const blank of INVISIBLE_ONLY) {
      const r = parsePack({ ...minimal(), spotted: [{ from: 0, lines: [blank] }] });
      expect(r).toEqual({ ok: false, error: "There's a blank line in group 1." });
    }
  });

  it('rejects a pack name that shows as nothing', () => {
    for (const blank of INVISIBLE_ONLY) {
      const r = parsePack({ ...minimal(), name: blank });
      expect(r).toEqual({ ok: false, error: `Give the pack a name, up to ${LIMITS.name} characters long.` });
    }
  });

  it('rejects control characters and line breaks in the pack name, as it does in lines', () => {
    const names = [`My${NUL}${BEL} pack`, 'Line\nBreak', 'Line\r\nBreak', 'Tab\there', `Del${DEL}`, `C1${NEL}x`, `C1${CSI}x`, `Sep${LS}x`, `Sep${PS}x`];
    for (const name of names) {
      const r = parsePack({ ...minimal(), name });
      expect(r).toEqual({ ok: false, error: 'The pack name has hidden characters in it. Type it again.' });
    }
  });

  it('rejects C1 control characters and line separators in a line', () => {
    for (const line of [`gone${NEL}${CSI}`, `x${u(0x80)}y`, `x${u(0x9f)}y`, `x${LS}y`, `x${PS}y`]) {
      const r = parsePack({ ...minimal(), cleared: [line] });
      expect(r).toEqual({ ok: false, error: 'One of the lines in "When the ad is gone" has hidden characters in it. Type that line again.' });
    }
  });

  it('still accepts ordinary text, including scripts and emoji that need joiners', () => {
    const lines = [
      'Nobody asked.',
      `caf${u(0xe9)} ${u(0xa1)}hola!`,
      u(0x915, 0x94d, 0x200d, 0x937), // Devanagari with a joiner
      u(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467), // a joined emoji
      `a${u(0xa0)}b`,
      u(0x2764, 0xfe0f),
    ];
    const r = parsePack({ ...minimal(), name: `Mon pack ${u(0xe9)}t${u(0xe9)}`, checking: lines });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.pack.checking).toEqual(lines);
  });
});

describe('data, cleanPackName: a typed name becomes exactly what Save stores', () => {
  it('collapses line breaks to one space, strips control characters and trims', () => {
    expect(cleanPackName('Line\nBreak')).toBe('Line Break');
    expect(cleanPackName('Line\r\nBreak')).toBe('Line Break');
    expect(cleanPackName('Line \n Break')).toBe('Line Break');
    expect(cleanPackName(`Sep${LS}a${PS}b${NEL}c`)).toBe('Sep a b c');
    expect(cleanPackName(`My${NUL}${BEL} pack`)).toBe('My pack');
    expect(cleanPackName(`  Mine${CSI} \n`)).toBe('Mine');
    expect(cleanPackName('Tab\there')).toBe('Tab here');
  });

  it('leaves an ordinary name alone, inner spaces included', () => {
    expect(cleanPackName('My  own pack')).toBe('My  own pack');
    const joined = `${u(0x915, 0x94d, 0x200d, 0x937)} pack`;
    expect(cleanPackName(joined)).toBe(joined);
  });

  it('gives nothing for a name that shows as nothing', () => {
    for (const blank of ['', '   ', '\n', ...INVISIBLE_ONLY]) expect(cleanPackName(blank)).toBe('');
  });

  it('is what the validator then stores, and cleaning twice changes nothing', () => {
    for (const typed of ['Line\nBreak', `  My${NUL} pack `, 'Plain', 'a\r\n\r\nb', `${ZWSP}Name${ZWSP}`, ` ${ZWJ}x `]) {
      const cleaned = cleanPackName(typed);
      expect(cleanPackName(cleaned)).toBe(cleaned);
      const r = parsePack({ ...minimal(), name: cleaned });
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.pack.name).toBe(cleaned);
    }
  });
});

describe('data, stored packs are cleaned, never made unreadable (P3-03)', () => {
  it('a pack the old validator accepted is still read, with the unusable parts cleaned', () => {
    const stored = {
      name: `Line\nBreak${BEL}`,
      spotted: [{ from: 0, lines: ['a', ZWSP, `ok${NEL}${CSI}`] }],
      checking: ['b', u(0x2060)],
      cleared: [`gone${CSI}`],
      gaveUp: ['d'],
    };
    expect(parseCustomPack(stored)).toEqual({
      name: 'Line Break',
      spotted: [{ from: 0, lines: ['a', 'ok'] }],
      checking: ['b'],
      cleared: ['gone'],
      gaveUp: ['d'],
    });
  });

  it('a stored name that shows as nothing gets the plain default name', () => {
    expect(parseCustomPack({ ...minimal(), name: ZWSP })?.name).toBe('My pack');
  });

  it('a clean stored pack is read unchanged, and the same as by the strict validator', () => {
    const strict = parsePack(minimal());
    expect(parseStoredPack(minimal())).toEqual(strict);
    expect(parseCustomPack(minimal())).toEqual(minimal());
  });

  it('a required list left with no usable line behaves as before: the pack is not used', () => {
    expect(parseCustomPack({ ...minimal(), checking: [ZWSP] })).toBe(null);
    expect(parseCustomPack({ ...minimal(), spotted: [{ from: 0, lines: [ZWSP, NEL] }] })).toBe(null);
    expect(parseStoredPack({ ...minimal(), checking: [ZWSP] })).toEqual({ ok: false, error: '"Right after a refresh" is empty. Give it at least one line.' });
    expect(resolvePack({ ...DEFAULT_SETTINGS, packChoice: 'custom' }, parseCustomPack({ ...minimal(), checking: [ZWSP] }))).toBe(DEFAULT_PACK);
  });

  it('the old limits still apply to stored packs', () => {
    expect(parseCustomPack({ ...minimal(), name: 'x'.repeat(LIMITS.name + 1) })).toBe(null);
    expect(parseCustomPack({ ...minimal(), checking: ['x'.repeat(LIMITS.line + 1)] })).toBe(null);
    expect(parseCustomPack({ ...minimal(), checking: [42] })).toBe(null);
    expect(parseCustomPack({ ...minimal(), checking: [] })).toBe(null);
    expect(parseCustomPack({ ...minimal(), name: 7 })).toBe(null);
    expect(parseCustomPack('text')).toBe(null);
    expect(parseCustomPack(undefined)).toBe(null);
  });

  it('whatever a stored pack held, what is read is safe to show', () => {
    const nasty = ['a', ZWSP, `x${NUL}y`, `x${NEL}y`, '\n', `x${LS}y`, ` ${u(0xad)} `, 'fine'];
    const pack = parseCustomPack({
      name: `${u(1)}N${u(0x9f)}ame\r\n2`,
      spotted: [{ from: 0, lines: nasty }],
      checking: nasty,
      cleared: nasty,
      gaveUp: nasty,
    });
    expect(pack).not.toBe(null);
    if (pack === null) return;
    const all = [pack.name, ...pack.spotted.flatMap((t) => t.lines), ...pack.checking, ...pack.cleared, ...pack.gaveUp];
    for (const text of all) {
      expect(UNSAFE.test(text)).toBe(false);
      expect(text.trim().length).toBeGreaterThan(0);
      expect(text).toBe(text.trim());
    }
    expect(pack.name).toBe('Name 2');
    expect(pack.checking).toEqual(['a', 'xy', 'xy', 'xy', 'fine']);
    // and what is read passes the strict validator, so the editor can save it again as it is
    expect(parsePack(pack)).toEqual({ ok: true, pack });
  });
});

describe('data, settings: the card roast (P3-03)', () => {
  it('treats a card roast that shows as nothing as none', () => {
    for (const blank of ['   ', ZWSP, ` ${ZWSP}${u(0x2060)} `, u(0xa0)]) expect(parseSettings({ cardRoast: blank }).cardRoast).toBe('');
  });

  it('strips C1 control characters from a stored card roast instead of losing it', () => {
    expect(parseSettings({ cardRoast: `Nice${NEL} try.${CSI}` }).cardRoast).toBe('Nice try.');
    expect(parseSettings({ cardRoast: NEL }).cardRoast).toBe('');
  });

  it('keeps an ordinary card roast exactly as stored', () => {
    expect(parseSettings({ cardRoast: 'Nice try.' }).cardRoast).toBe('Nice try.');
    expect(parseSettings({ cardRoast: ' padded ' }).cardRoast).toBe(' padded ');
    expect(parseSettings({ cardRoast: 'two\nlines' }).cardRoast).toBe('');
    expect(parseSettings({ cardRoast: 'x'.repeat(LIMITS.line + 1) }).cardRoast).toBe('');
  });
});

describe('data, pickLine: never the same text twice in a row when there is a choice (P3-04)', () => {
  it('skips a duplicate of the line just shown', () => {
    const r = parsePack({ ...minimal(), spotted: [{ from: 0, lines: ['a', 'a', 'b'] }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(pickLine(r.pack.spotted[0]!.lines, () => 0, 'a')).toBe('b');
  });

  it('holds for every starting point and every list with a choice', () => {
    const lists = [['a', 'a', 'b'], ['a', 'b', 'a'], ['b', 'a', 'a'], ['a', 'a', 'a', 'b', 'a'], ['a', 'b', 'c'], ['a', 'b', 'b', 'c', 'c']];
    for (const lines of lists) {
      for (const avoid of new Set(lines)) {
        for (let k = 0; k <= 20; k++) {
          const got = pickLine(lines, () => k / 20, avoid);
          expect(lines).toContain(got);
          expect(got).not.toBe(avoid);
        }
      }
    }
  });

  it('can still reach every other line', () => {
    const lines = ['a', 'a', 'b', 'c'];
    const seen = new Set(Array.from({ length: 40 }, (_, k) => pickLine(lines, () => k / 40, 'a')));
    expect([...seen].sort()).toEqual(['b', 'c']);
  });

  it('repeats only when there is no other text, and an empty list gives nothing', () => {
    expect(pickLine(['a', 'a', 'a'], () => 0.5, 'a')).toBe('a');
    expect(pickLine(['only'], () => 0, 'only')).toBe('only');
    expect(pickLine([], () => 0, 'a')).toBe('');
    expect(pickLine([], () => 0)).toBe('');
  });

  it('with nothing to avoid, picks by the random number as before', () => {
    expect(pickLine(['a', 'a', 'b'], () => 0)).toBe('a');
    expect(pickLine(['a', 'b', 'c'], () => 0.99)).toBe('c');
    expect(pickLine(['a', 'b', 'c'], () => 0.4, 'c')).toBe('b');
    expect(pickLine(['a', 'b'], () => 0, 'a')).toBe('b');
  });
});

describe('data, pack text is cleaned in linear time (review C)', () => {
  const timed = (run: () => unknown): number => {
    const t0 = performance.now();
    run();
    return performance.now() - t0;
  };
  const huge = [
    'a' + ' '.repeat(80_000) + 'b',
    'a' + ' \n'.repeat(40_000) + 'b',
    ' '.repeat(80_000) + 'b',
    'a' + '\t'.repeat(80_000),
    ZWSP.repeat(80_000) + 'b',
    'a' + NEL.repeat(80_000) + 'b',
  ];

  it('a huge typed name is cleaned in well under 200 ms', () => {
    for (const name of huge) expect(timed(() => cleanPackName(name))).toBeLessThan(200);
  });

  it('a huge stored name or line is read (and refused) in well under 200 ms', () => {
    for (const text of huge) {
      expect(timed(() => parseCustomPack({ ...minimal(), name: text }))).toBeLessThan(200);
      expect(timed(() => parseCustomPack({ ...minimal(), checking: [text] }))).toBeLessThan(200);
      expect(timed(() => parsePack({ ...minimal(), name: text, cleared: [text] }))).toBeLessThan(200);
      expect(timed(() => parseSettings({ cardRoast: text }))).toBeLessThan(200);
    }
  });

  it('cleaning still gives the same names', () => {
    expect(cleanPackName('a' + ' '.repeat(50) + 'b')).toBe('a' + ' '.repeat(50) + 'b');
    expect(cleanPackName(' a \n \r\n\t b \n')).toBe('a b');
    expect(cleanPackName('\n\n')).toBe('');
  });
});
