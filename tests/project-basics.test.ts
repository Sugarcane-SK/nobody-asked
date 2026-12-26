/** @vitest-environment jsdom */
// The ordinary things around the code, from a check against the stores' and GitHub's own lists (26 December 2026).
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import { DEFAULT_PACK } from '../src/core/roasts';
import { firefoxManifest } from '../scripts/firefox-manifest.mjs';

const json = (f: string): Record<string, unknown> => JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>;

it('the manifest says which Chrome it needs, the same one the build is made for', () => {
  const least = json('manifest.json')['minimum_chrome_version'];
  expect(least).toBe('110');
  expect(readFileSync('build.mjs', 'utf8')).toContain(`target: 'chrome${String(least)}'`);
  expect(firefoxManifest(json('manifest.json'))).not.toHaveProperty('minimum_chrome_version');
});

it('the manifest links to the project, and only that', () => {
  expect(json('manifest.json')['homepage_url']).toBe('https://github.com/Sugarcane-SK/nobody-asked');
});

it('package.json says which Node it needs', () => {
  expect(json('package.json')['engines']).toEqual({ node: '^24.15.0 || >=26' });
});

// Google asks for 96 by 96 of picture with 16 clear pixels on each side: developer.chrome.com/docs/webstore/images
it('the store icon has 16 clear pixels all round, and the small ones fill their square', () => {
  const edges = (size: number): [number, number] => {
    const png = readFileSync(`assets/icons/icon-${size}.png`, 'latin1');
    const long = (at: number): number => [0, 1, 2, 3].reduce((n, i) => n * 256 + png.charCodeAt(at + i), 0);
    let data = '';
    for (let at = 8; at < png.length; at += 12 + long(at)) if (png.slice(at + 4, at + 8) === 'IDAT') data += png.slice(at + 8, at + 8 + long(at));
    const rows = inflateSync(Uint8Array.from(data, (c) => c.charCodeAt(0)));
    const filled = Array.from({ length: size }, (_, x) => x).filter((x) => (rows[(size / 2) * (size * 4 + 1) + 1 + x * 4 + 3] ?? 0) > 0);
    return [filled[0] ?? -1, filled.at(-1) ?? -1];
  };
  expect(edges(128)).toEqual([16, 111]);
  for (const size of [16, 32, 48]) expect(edges(size)).toEqual([0, size - 1]);
});

it('the cover says it is in English and reads left to right, whatever language YouTube is in', () => {
  document.body.innerHTML = '<div id="movie_player"></div>';
  createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay: () => {} }).spotted(0, 'pre');
  const host = document.getElementById(HOST_ID);
  expect([host?.lang, host?.dir]).toEqual(['en', 'ltr']);
});

it('the licence travels with the download', () => {
  expect(readFileSync('scripts/package.mjs', 'utf8')).toMatch(/LICENSE\.txt/);
  expect(existsSync('LICENSE') || existsSync('public-only/LICENSE')).toBe(true);
});
