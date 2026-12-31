// The one command that says whether a change is safe to hand on: npm run verify
// Runs every automatic gate in order and stops at the first failure. Everything is local.
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { firefoxManifest } from './firefox-manifest.mjs';

/**
 * The page script loads on every YouTube page, so it has a size budget. Raised 60 KB to 70 KB earlier,
 * and to 80 KB on 2026-12-15 after the bug-fix round (0.13.4): the script is not minified (so it can be
 * read), and the fixes added about 8 KB of real code. Raised to 81 KB on 2026-12-18 (0.13.13), with the owner's yes: the
 * page script took two correctness fixes in one day (the ad is re-muted the instant YouTube switches the sound back on;
 * the check for a returning ad follows the roast and a "dodged" keeps the refresh count) after unused code was removed
 * first, and was 42 bytes under 80 KB. Raised to 83 KB on 2026-12-18 (0.14.0): four independent
 * reviews found fixes that live in the page script (an ad that comes back after "dodged" counted once,
 * the cover saying a refresh is coming, the next page not repeating the last roast, the small boxes letting clicks
 * through, the typing message announced) and the fixes from their own review; together about 1.7 KB, leaving about
 * 40 bytes. A fix needs code trimmed first, or this limit raised with a reason.
 * Raised to 84,000 on 2026-12-19 (0.14.1): ads at the end of a video are refreshed away instead of let through, and the
 * other ways an ad could get through were closed (the miniplayer, the next ad of a break after "let this one play", a tab
 * left open over an update, switching on during an ad, a forgotten "let the next ad play"). About 1 KB, and an ad waiting in an unopened tab is not refreshed yet. About 2 bytes left: the next change needs trimming or a raise.
 * Raised to 84,500 on 2026-12-19 (0.14.2): an ad after the end of a video is covered, not refreshed, when the page is
 * scrolled down (owner's decision). About 0.3 KB, leaving about 200 bytes.
 * Raised to 86,500 on 2026-12-20 (0.14.3): holes found by outside reviews (the ad marker flickering, the place kept through the
 * miniplayer, a channel's live page, the count on slow connections). About 1.5 KB, leaving about 600 bytes.
 * Raised to 101,000 on 2026-12-20 (0.14.5): every flow found by the hunt: the end of a video not playing
 * twice, what a refresh would lose given back or not risked, other players, the viewer's own mute, pause, jump and comment, slow
 * pages, sleep, and a log that keeps what was cut short. About 13 KB, the largest raise so far.
 * Raised to 104,000 on 2026-12-24 (0.15.1): seven faults from the owner's second laptop: how much of
 * the video is in view, the gap between two ads, the reason on the cover and in the log, an answer for the popup. About 2.9 KB, leaving about 190 bytes.
 * Raised to 105,000 on 2026-12-24 (0.15.2): an ad the browser stops in a hidden tab goes on (owner). About 0.45 KB.
 * Raised to 110,000 on 2026-12-25 (0.15.5): 64 new jokes, the order they are shown in, the refresh that waits for the keyboard, and
 * the words for screen readers. About 5 KB, half of it jokes, leaving about 500 bytes.
 * Raised to 111,000 on 2026-12-25 (0.15.8): plain sentences on the cover, in the log and in the popup's messages.
 * About 0.6 KB of words.
 * Raised to 112,000 on 2026-12-26 (0.16.0): checks that keep failing let the viewer go, and a page brought back with Back reads the settings again. About 0.7 KB.
 * Raised to 113,000 on 2026-12-26 (0.16.0): sentences and jokes that no longer sound like a bot, and numbers in words (tests/no-bots.test.ts). About 0.75 KB.
 * Raised to 113,500 on 2026-12-26 (0.16.0): the last review before the release. An ad the browser won't start, storage that fills up, a cover left
 * behind by an update, and a lock that is never let go. About 0.6 KB.
 * Raised to 117,500 on 2026-12-26 (0.16.1): what you clear stays cleared, and "Let this one play" reaches one tab, however many are open
 *. About 4 KB, a good part of it comments on why.
 * Raised to 118,500 on 2026-12-27 (0.16.2): a window with no ad answers the popup too, and an ad keeps the time it was over. About 0.5 KB.
 * Raised to 119,000 on 2026-12-27 (0.16.4): an ad asks the background script whether the press of "let the next ad play" is its own. About 1 KB.
 * Raised to 128,500 on 2026-12-31 (0.17.4): every fault of the full check and every known leftover that could be mended:
 * real live streams, an ad that comes back, the limit, silence after a refresh, K on the cover. About 9 KB, a third of it comments on why.
 * Raised to 131,200 on 2026-12-31 (0.17.6): the cover's four rows, its smallest sizes, and room beside the Skip button. About 3 KB.
 * It is still left unminified so it can be read. Raise it again only with a reason written here.
 */
const CONTENT_BUDGET_BYTES = 131_200;
const BUNDLES = ['content', 'options', 'welcome', 'popup', 'background', 'theme'];

const run = (args) => spawnSync(process.execPath, args, { stdio: 'inherit' }).status === 0;

const gates = [
  ['types', () => run(['node_modules/typescript/bin/tsc', '--noEmit'])],
  ['tests (unit, integration, stress, privacy, look and words)', () => run(['node_modules/vitest/vitest.mjs', 'run'])],
  ['build', () => run(['build.mjs'])],
  ['bundles parse', () => BUNDLES.every((name) => run(['--check', `dist/${name}.js`]))],
  [
    'page script size',
    () => {
      const size = statSync('dist/content.js').size;
      console.log(`content.js is ${size} bytes (budget ${CONTENT_BUDGET_BYTES})`);
      return size <= CONTENT_BUDGET_BYTES;
    },
  ],
  [
    'version matches',
    () => {
      const source = JSON.parse(readFileSync('manifest.json', 'utf8')).version;
      const built = JSON.parse(readFileSync('dist/manifest.json', 'utf8')).version;
      console.log(`manifest ${source}, dist ${built}`);
      return source === built;
    },
  ],
  [
    'firefox build',
    () => {
      // same files as dist/ apart from the manifest, which must be the Firefox one
      const chromeManifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
      const expected = JSON.stringify(firefoxManifest(chromeManifest));
      const built = JSON.stringify(JSON.parse(readFileSync('dist-firefox/manifest.json', 'utf8')));
      const sameFiles = BUNDLES.every((name) => readFileSync(`dist/${name}.js`).equals(readFileSync(`dist-firefox/${name}.js`)));
      const chromeUntouched = JSON.stringify(JSON.parse(readFileSync('dist/manifest.json', 'utf8'))) === JSON.stringify(chromeManifest);
      console.log(`firefox manifest as expected: ${built === expected}, same scripts: ${sameFiles}, chrome manifest untouched: ${chromeUntouched}`);
      return built === expected && sameFiles && chromeUntouched;
    },
  ],
];

for (const [name, gate] of gates) {
  console.log(`\n=== ${name} ===`);
  if (!gate()) {
    console.error(`\nVERIFY FAILED at: ${name}`);
    process.exit(1);
  }
}
console.log('\nVERIFY PASSED. Still by hand: reload the extension and run the real-page checks (docs/harness.md).');
