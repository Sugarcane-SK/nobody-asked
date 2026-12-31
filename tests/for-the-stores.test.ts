// 0.17.3: what the Chrome and Firefox stores take from the extension itself, and compare with what it does (rules read on 29 December 2026)
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8')) as Record<string, unknown> & { action: { default_title: string } };
const text = (f: string): string => readFileSync(f, 'utf8').replace(/\s+/g, ' ');

describe('the name and the short text', () => {
  it('the name says what it does, with "for YouTube™" as Google asks, in 50 characters (Firefox) and 75 (Chrome)', () => {
    expect(manifest['name']).toBe('Nobody Asked: Ad Dodger for YouTube™');
    expect(String(manifest['name']).length).toBeLessThanOrEqual(50);
  });
  it('the short name and the title of the button stay Nobody Asked', () => {
    expect(manifest['short_name']).toBe('Nobody Asked');
    expect(manifest.action.default_title).toBe('Nobody Asked');
  });
  it('the short text fits, and promises no more than it keeps: one ad in 47 did not go', () => {
    const short = String(manifest['description']);
    expect(short.length).toBeLessThanOrEqual(132);
    expect(short).not.toMatch(/until|gone|every|all ads|always/i);
    expect(short).toContain('puts you back where you were');
  });
});

describe('the listing (private, not in the public copy) and the extension say the same', () => {
  it('name and short text', () => {
    if (!existsSync('docs/store-listing.md')) return;
    const page = readFileSync('docs/store-listing.md', 'utf8').replaceAll('\r\n', '\n');
    expect(page).toContain(`\`\`\`name\n${String(manifest['name'])}\n\`\`\``);
    expect(page).toContain(`\`\`\`summary\n${String(manifest['description'])}\n\`\`\``);
  });
});

// The short text lost this promise first, and three pages went on making it (found by looking, and by the reviewer)
it('no page promises to go on until the ad is gone', () => {
  for (const f of ['src/welcome/page.ts', 'src/options/page.ts', 'src/popup/page.ts']) expect(text(f), f).not.toMatch(/until (the ad|it|they)('s|'re| is| are) gone/i);
});

describe('the zips for the stores', () => {
  const script = readFileSync('scripts/package.mjs', 'utf8');
  it('are made beside the ones to load by hand, and leave out the guide about loading by hand', () => {
    expect(script).toContain("makeZip({ dist: 'dist', guide: null, suffix: '-chrome-store', folder: 'release/store' })");
    expect(script).toContain("makeZip({ dist: 'dist-firefox', guide: null, suffix: '-firefox-store', folder: 'release/store' })");
  });
});

describe('what is kept is said where people see it', () => {
  it('on the welcome page, before anything is kept', () => {
    const page = text('src/welcome/page.ts');
    for (const words of ['a history of your last 100 ads', 'when each one came, how long it was, what happened to it, and why one was only covered', 'which video is on and where you were']) expect(page).toContain(words);
  });
  it('in Settings', () => expect(text('src/options/page.ts')).toContain('The history says when each ad came, how long it was, what happened to it, and why one was only covered.'));
  it('the safety papers do not forget the share buttons either', () => {
    const at = (f: string): string => (existsSync('public-only') ? `public-only/${f}` : f);
    for (const f of ['SECURITY.md', 'docs/threat-model.md']) {
      expect(text(at(f)), f).not.toContain('no code that sends anything');
      expect(text(at(f)), f).toContain('do nothing until you press them');
    }
  });
  it('the guides say the full name once, because the browser shows it', () => {
    for (const n of ['install-chrome', 'install-firefox']) expect(text(`docs/${n}.md`), n).toContain(String(manifest['name']));
    expect(text('docs/install-chrome.md')).toContain("It's the same extension.");
  });
  it('the install guides no longer forget the share buttons', () => {
    for (const n of ['install-chrome', 'install-firefox']) {
      expect(text(`docs/${n}.md`), n).not.toMatch(/sends nothing anywhere/);
      expect(text(`docs/${n}.md`), n).toContain('it sends nothing by itself');
    }
  });
});
