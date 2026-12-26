import { describe, expect, it } from 'vitest';
import { cleanPackName, parsePack, parseStoredPack } from '../src/core/roasts';

// Text-direction controls can make a line read differently from how it is stored ("Trojan Source").
// Typed or imported text with them is refused; text already stored is cleaned, never lost.
const u = (...codes: number[]): string => String.fromCodePoint(...codes);
const BIDI = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069].map((c) => u(c));

const pack = (over: Record<string, unknown> = {}) => ({
  name: 'Mine',
  spotted: [{ from: 0, lines: ['a line'] }],
  checking: ['b'],
  cleared: ['c'],
  gaveUp: ['d'],
  ...over,
});

describe('text-direction controls in packs', () => {
  it.each(BIDI.map((c) => [c.codePointAt(0)!.toString(16), c] as const))('refuses U+%s in a typed or imported line', (_hex, c) => {
    const r = parsePack(pack({ checking: [`ab${c}cd`] }));
    expect(r.ok).toBe(false);
  });

  it.each(BIDI.map((c) => [c.codePointAt(0)!.toString(16), c] as const))('refuses U+%s in a typed or imported name', (_hex, c) => {
    expect(parsePack(pack({ name: `My${c}pack` })).ok).toBe(false);
  });

  it('cleans them out of a stored pack instead of losing it', () => {
    const r = parseStoredPack(pack({ name: `My${BIDI[4]}pack`, checking: [`ab${BIDI[0]}cd`, 'plain'] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pack.name).toBe('Mypack');
    expect(r.pack.checking).toEqual(['abcd', 'plain']);
  });

  it('cleanPackName removes them', () => {
    expect(cleanPackName(`My${BIDI[1]}${BIDI[8]}pack`)).toBe('Mypack');
  });

  it('keeps joiners and the plain left and right marks, which real text needs', () => {
    const line = `a${u(0x200d)}b${u(0x200e)}c${u(0x200f)}d`;
    const r = parsePack(pack({ checking: [line] }));
    expect(r.ok).toBe(true);
  });
});
