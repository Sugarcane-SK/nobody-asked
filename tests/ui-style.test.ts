// Keeps the interface from drifting into the look that generated UIs share. The product's own look
// is the receipt: flat surfaces, hairline rules, dotted leaders, figures that line up, small corner
// radii, plain sentences. This test fails when the usual tells creep back into anything that ships.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full, ext) : ext.test(name) ? [full] : [];
  });
}
const code = (file: string): string =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
const short = (f: string): string => f.replace(ROOT, '');

const src = files(join(ROOT, 'src'), /\.(ts|css|html)$/);
/** Files that define how something looks (stylesheets, plus the overlay's embedded stylesheet). */
const styles = src.filter((f) => f.endsWith('.css') || f.endsWith('overlay.ts'));

describe('look: none of the usual generated-UI tells', () => {
  const STYLE_TELLS: [string, RegExp][] = [
    ['gradients', /(linear|radial|conic)-gradient\(/],
    ['frosted glass', /backdrop-filter/],
    ['tracked capital "eyebrow" labels', /text-transform:\s*uppercase|letter-spacing:\s*0\.(0[4-9]|[1-9])/],
    ['large soft corners', /border-radius:\s*(1[0-9]|[2-9][0-9])px/],
    ['gradient text', /background-clip:\s*text/],
  ];
  for (const [label, pattern] of STYLE_TELLS) {
    it(`has no ${label}`, () => {
      expect(styles.filter((f) => pattern.test(code(f))).map(short)).toEqual([]);
    });
  }

  it('uses pill shapes for switches only', () => {
    const offenders = styles.flatMap((f) =>
      code(f)
        .split('\n')
        .filter((line) => line.includes('999px') && !line.trim().startsWith('.switch'))
        .map((line) => `${short(f)}: ${line.trim().slice(0, 60)}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe('words: plain, and ours', () => {
  const COPY_TELLS: [string, RegExp][] = [
    ['em dashes in text people read', /—/],
    ['emoji or tick bullets', /[\p{Extended_Pictographic}✓✔✨]/u],
    [
      'hype words',
      /\b(supercharge|seamless(ly)?|effortless(ly)?|unlock|elevate|revolutioni[sz]e|game.?changer|delve|empower|blazing|next.level|AI.powered|magical)\b/i,
    ],
    ['"time saved" claims (not true: a dodge takes about as long as the ad)', /\b(time saved|saved you|save time)\b/i],
  ];
  for (const [label, pattern] of COPY_TELLS) {
    it(`has no ${label}`, () => {
      const offenders = src.flatMap((f) =>
        code(f)
          .split('\n')
          .filter((line) => pattern.test(line))
          .map((line) => `${short(f)}: ${line.trim().slice(0, 70)}`),
      );
      expect(offenders).toEqual([]);
    });
  }
});
