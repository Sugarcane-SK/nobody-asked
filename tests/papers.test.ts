// The papers must not fall behind the code without anybody noticing. The requirements did, from 26 to 29 December 2026: they still
// described 0.16.0 when 0.17.1 was out.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const version = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
/** The public papers lie in a folder of their own here, and at the top in the public copy. */
const ROOT = existsSync('public-only') ? 'public-only' : '.';
const paper = (...at: string[]): string => readFileSync(join(ROOT, ...at), 'utf8').replace(/\s+/g, ' ');

describe(`the papers speak for this version (${version})`, () => {
  // Raising the version is the moment to read them. If nothing in them changes, only this line does
  it('the requirements', () => expect(paper('docs', 'prd.md')).toContain(`Up to date for version ${version}`));
  it('what changed', () => expect(paper('CHANGELOG.md')).toContain(`## ${version}, `));
  it('the front page and the numbers', () => {
    expect(paper('README.md')).toContain(version);
    expect(paper('docs', 'measurements.md')).toContain(version);
  });
});

describe('one number, wherever it is told', () => {
  const [, tried = '', gone = ''] = /It refreshed (\d+) of them, and \*\*(\d+) went\*\*/.exec(paper('docs', 'measurements.md')) ?? [];
  it('is there to compare with', () => expect(Number(tried)).toBeGreaterThanOrEqual(Number(gone)));
  it.each([
    [['README.md'], `| Ads it refreshed | ${tried}. Of those, ${gone} went,`],
    [['docs', 'prd.md'], `${gone} of the ${tried} ads it refreshed`],
    [['docs', 'is-it-for-you.md'], `${gone} of the ${tried} it refreshed`],
    [['docs', 'story.md'], `refreshed ${tried} ads and got rid of ${gone} of them`],
  ])('%j', (at, words) => expect(paper(...at)).toContain(words));
  // The kinds of ad must add up to it
  it('and its parts add up', () => {
    const [, before, middle, end] = /went\*\*: (\d+) before a video, (\d+) in the middle and (\d+) at the end/.exec(paper('docs', 'measurements.md')) ?? [];
    expect(Number(before) + Number(middle) + Number(end)).toBe(Number(gone));
  });
});
