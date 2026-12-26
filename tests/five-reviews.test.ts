// @vitest-environment jsdom
//
// What the five reviews of 0.14.7 found.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import { BUILT_IN_PACKS, DEFAULT_PACK, spottedLines } from '../src/core/roasts';

describe('the built-in roasts tell no lies', () => {
  // A line is shown for a whole range of tries, under a counter ("try 5"). An exact number in it is wrong for most of them.
  // "Over ten tries" and "Ten-plus" hold for every try they can meet, so the number is checked instead.
  const EXACT = /\b(second|two|twice|third|three|four|five|six|seven|eight|nine|ten|twenty|teesri|das)\b/i;
  const NUMBERS: Record<string, number> = { three: 3, six: 6, ten: 10, twenty: 20 };
  const atLeast = (line: string): { than: number; strict: boolean } | null => {
    const over = /\bover (three|six|ten|twenty) (?:tries|goes)\b/i.exec(line)?.[1];
    if (over !== undefined) return { than: NUMBERS[over.toLowerCase()] ?? NaN, strict: true };
    const plus = /\b(three|six|ten|twenty)-plus refreshes\b/i.exec(line)?.[1];
    return plus === undefined ? null : { than: NUMBERS[plus.toLowerCase()] ?? NaN, strict: false };
  };

  for (const { pack } of BUILT_IN_PACKS) {
    it(`${pack.name}: no line can disagree with the counter below it`, () => {
      for (let reloads = 0; reloads < 40; reloads++) {
        for (const line of spottedLines(pack, reloads)) {
          const claim = atLeast(line);
          if (claim === null) expect(line, `on try ${reloads + 1}`).not.toMatch(EXACT);
          else expect(claim.strict ? reloads + 1 > claim.than : reloads >= claim.than, `"${line}" on try ${reloads + 1}`).toBe(true);
          if (/double figures/i.test(line)) expect(reloads).toBeGreaterThanOrEqual(10);
        }
      }
    });
    it(`${pack.name}: never says an ad was deleted or removed`, () => {
      for (const line of pack.cleared) expect(line).not.toMatch(/delet|remov/i);
    });
  }
});

describe('figures say what they are', () => {
  it('the "dodged" box says what its seconds measure', () => {
    document.body.innerHTML = '<div id="movie_player"><video></video></div>';
    const overlay = createOverlay({ doc: document, pack: DEFAULT_PACK, rand: () => 0, onLetItPlay: () => {} });
    overlay.cleared(1, 5000);
    expect(document.getElementById(HOST_ID)?.shadowRoot?.textContent).toContain('Gone in 5 seconds, after one refresh.');
  });
});

describe('the settings page', () => {
  const css = readFileSync('src/options/options.css', 'utf8');
  it('a choice that is switched off looks switched off', () => {
    expect(css).toMatch(/\.seg input:disabled \+ span\s*\{[^}]*opacity: 0\.45/);
  });
  it('in a narrow window a wide control goes under its text instead of squeezing it', () => {
    const narrow = css.slice(css.indexOf('@media (max-width: 960px)'));
    expect(narrow).toMatch(/\.setting\s*\{[^}]*flex-wrap: wrap/);
    expect(narrow).toMatch(/\.setting > div:first-child\s*\{[^}]*flex: 1 1 \d+px/);
  });
});

describe('packaging', () => {
  it('runs every check first, so a build that fails one cannot be packaged', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
    expect(scripts['package']).toBe('npm run verify && node scripts/package.mjs');
  });
});
