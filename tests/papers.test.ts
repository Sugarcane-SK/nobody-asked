// The papers must not fall behind the code without anybody noticing. The requirements did, from 26 to 29 December 2026: they still
// described 0.16.0 when 0.17.1 was out.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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

// An outside AI read the public pages on 29 December 2026. What it found stays fixed
describe('the pages, read by somebody from outside', () => {
  const list = readFileSync('docs/test-by-hand.md', 'utf8').split('\n');
  const step = (n: string): string => list.find((l) => l.startsWith(`| ${n} |`)) ?? '';
  // each test starts where the one before it stopped: T9 switched the extension off, and nobody was told to switch it on again
  it.each([
    ['T5', 'clear what you typed'], ['T7', 'choose "Refresh" again'], ['T8', 'leave full screen'], ['T9', 'switch it on again'],
    ['T11', 'send it or clear it'], ['T14', 'back to the normal player'], ['T15', 'switch that off again'],
  ])('%s puts things back for the next test', (n, words) => expect(step(n)).toContain(words));
  it('the promise about sending holds for the share buttons too', () => {
    expect(paper('README.md')).toContain('**Sends** nothing by itself.');
    for (const at of [['README.md'], ['docs', 'privacy.md'], ['docs', 'case-study.md']]) expect(paper(...at), at.join('/')).not.toMatch(/sends?\*{0,2} nothing (to anyone|anywhere)/i);
  });
  it('the receipt on the front page says that it is a sample', () => {
    expect(paper('README.md')).toMatch(/!\[A sample receipt[^\]]*\]\(docs\/pictures\/receipt-sample\.png\) .{0,40}made up/i);
    expect(existsSync(join(ROOT, 'docs', 'pictures', 'receipt-sample.png'))).toBe(true);
  });

  it('the picture of the video coming back is there, described, and called an example', () => {
    expect(paper('README.md')).toMatch(/!\[The video, back[^\]]*An example\. It can take longer\.[^\]]*\]\(docs\/pictures\/back\.png\) The video is a drawing/);
    expect(existsSync(join(ROOT, 'docs', 'pictures', 'back.png'))).toBe(true);
  });
});

// Owner, 31 December 2026: "sentences start with caps"
it('after a bold name and its colon, the sentence starts with a capital', () => {
  const pages = (dir: string): string[] => readdirSync(dir).filter((f) => !/^(node_modules|\.git)$/.test(f)).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? pages(join(dir, f)) : f.endsWith('.md') ? [join(dir, f)] : []));
  const small = [...pages(ROOT), 'docs/install-chrome.md', 'docs/install-firefox.md', 'docs/test-by-hand.md', 'docs/harness.md'].flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\*\*[^*\n]+:\*\* ?[a-z].{0,40}/g)].map((m) => `${f}: ${m[0]}`));
  expect(small).toEqual([]);
});

// People and AIs skim the top of the front page
describe('the front page says what this is', () => {
  const top = paper('README.md').slice(0, 700);
  it.each(['free, open-source browser extension', 'Chrome and Firefox', 'YouTube ad', 'mutes', 'puts you back where you were'])('near the top: %s', (words) => expect(top).toContain(words));
  it('answers people\'s questions, and sends them to the warning about YouTube\'s terms', () => {
    const asked = paper('README.md').split('## Questions people ask')[1]?.split(' ## ')[0] ?? '';
    expect(asked.match(/\?\*\*/g)?.length).toBe(9);
    expect(asked).toContain('(#read-this-first)');
  });
  // Reroll mutes and covers too, and others refresh: we are not the only one in anything but the jokes
  it('never claims to be the only one', () => {
    for (const at of [['README.md'], ['docs', 'research.md'], ['docs', 'is-it-for-you.md']]) expect(paper(...at), at.join('/')).not.toMatch(/\b(the only (extension|one that)|no other (extension|tool)|the first (extension|to))\b/i);
    for (const name of ['YTAdSkip', 'Reroll', 'YouTube Ad Punisher']) expect(paper('docs', 'research.md')).toContain(name);
  });
});
