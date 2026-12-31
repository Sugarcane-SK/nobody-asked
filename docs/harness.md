# The checks, and what they'd miss

The extension follows fixed rules, with no AI inside. This page lists the checks a change goes through before it reaches your computer, and what each of them would miss.

## One command

```
npm run verify
```

It checks these in order, and stops at the first failure:

1. The types.
2. All the tests.
3. The build, and whether the browser could read the result.
4. The size of the script that runs on YouTube's page. The limit, and the reason for each raise, are in `scripts/verify.mjs`.
5. The version number of the build, which has to match the source.
6. The Firefox build.

`npm run package` does all of that, then makes four zips, two to load by hand and two for the stores, and checks what's inside them.

## What each check catches, and what it can't

| Check | Where | Catches | Can't catch |
|---|---|---|---|
| Unit tests | `tests/*.test.ts` | A wrong rule in one part | Parts that don't talk to each other |
| Page script tests | `tests/content.test.ts` | A popup or settings message that never reaches the engine | How the real YouTube behaves |
| Stress test | `tests/stress.test.ts`, and two more like it that run beside it | Timing faults across refreshes, in 1,500 random sessions | Anything our pretend YouTube doesn't do |
| Bad data | Also in `tests/stress.test.ts` | Damaged settings or imported files | Data that is valid but silly |
| Privacy | `tests/privacy.test.ts`, `tests/page-privacy.test.ts` | The usual ways to contact a server, an extra permission, unsafe HTML, a title or link being stored | An address that somebody hides on purpose in the page script |
| Look and words | `tests/ui-style.test.ts`, `tests/plain-words.test.ts` | Gradients, emoji, hype, "time saved", and lines that sound like a log | Whether it's any good to look at |
| The papers | `tests/papers.test.ts` | The requirements, the changelog, the front page or the numbers not naming this version, or a different count of ads on the five pages that give it | Any other number, and any other sentence that is out of date |
| Every screen | A script of our own, which isn't in the public copy, and then somebody looking | A popup that is too tall, words that are cut off, faint or on top of each other | The real toolbar popup, and what a typeface does on your computer |
| Real browser | `scripts/smoke/` | A real refresh, and landing in the right place | A real ad. Ours is a pretend one |
| Fresh eyes | A reviewer who didn't write it | What the author took for granted | What only a browser shows |
| You | "Report a problem" | Everything else | Nothing, but it takes a while |

**One rule for new tests:** Break the code on purpose, once, and watch the test fail. A test that can't fail proves nothing. We've caught weak ones this way.

## On a real page, in Chrome

1. Run `npm run build`, and load the `dist` folder in Chrome. If it's loaded already, press the round arrow on its card.
2. Open a YouTube video in a tab of its own.
3. Press F12 and choose "Console". To run one of the files below, paste what's in it there and press Enter. Chrome may ask you to type "allow pasting" first.

**A refresh**

1. Run `scripts/smoke/state.js` in the console, and check that `currentBuild` is true.
2. Run `scripts/smoke/force-ad.js`. It makes a pretend ad.
3. The page refreshes after 3 to 5 seconds. Run `state.js` again every few seconds. It shows the phase `awaiting`, with `muted` false.
4. About 8 to 12 seconds after the pretend ad began, the phase is `idle`, and the small box says something like "Gone in 7 seconds, after one refresh."

**"Mute and cover"**

1. Choose it in Settings, and run `force-ad.js`.
2. Run `state.js` within 6 seconds. The phase is `covering`, `muted` is true, and the cover says "It's muted and hidden until it's over."
3. Afterwards the phase is `idle`, `muted` is false, and the page was never refreshed.

**Typing**

1. Click into the comment box, type a few letters, and run `force-ad.js`. Keep typing.
2. The cover stays, and the page doesn't refresh. It still doesn't when you stop typing.
3. Do the same in the search box.

## Firefox

`npm run build` also writes `dist-firefox/`. The files are the same as in `dist/`, with a manifest made for Firefox by `scripts/firefox-manifest.mjs`. A test keeps the two in step.

`npm run smoke:firefox` tries it in a real Firefox:

1. It starts a Firefox of its own, with no window and a new, empty profile.
2. It loads the add-on, and checks the welcome page, Settings, the popup and the badge.
3. It makes a pretend ad on a real YouTube page, and watches the mute, the cover, the refresh and the return.
4. It closes that Firefox and deletes the profile.

Add `--no-youtube` to leave out the third step. It isn't part of `npm run verify`, because it needs Firefox and the internet.

`npm run smoke:fullscreen` does the same for full screen, in an Edge of its own. It checks that the ad is covered, that Skip can be pressed through the cover, and that nothing refreshes.

YouTube sometimes asks these test browsers to prove they aren't a bot. When that happens, stop and try another day. Don't look for a way around it.

Some things are different in Firefox:

- There's no share window on a computer, so that button hides itself. Copy and Download still work.
- An add-on that Mozilla hasn't signed is temporary. You load it again after each restart.
- Settings can't open the browser's page for private windows, so there's no switch for it.
- After a refresh, the video may wait for a click.

The Mozilla pages behind this:
- [Background scripts](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background)
- [Settings for one browser](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings)
- [Access to websites](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions)
- [Saying what data you collect](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/)
- [Moving to Manifest V3](https://extensionworkshop.com/documentation/develop/manifest-v3-migration-guide/)
- [Temporary add-ons](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

## When somebody says "it broke"

It sends us nothing, on purpose, so we have to ask.

1. Ask for the text from **Report a problem** (Settings, "About & Privacy"). It has the version, the browser, the settings and the last ten ads, each in a sentence.
2. Read what happened to each ad, using the table below.
3. Make it happen again in a test, then fix it, then run `npm run verify`.
4. Raise the version, run `npm run package`, and release the new zip.

| The report says | It means |
|---|---|
| "The video didn't come back" | The page refreshed, and the video never started |
| "Gave up" | The ad kept coming back until the limit |
| "The ad was over first" (the diary says "over before the first refresh") | It ended before a refresh could deal with it, or the refreshed page never came |
| "Muted and covered" | It was hidden to its end. If it was refreshed first, the line says how often. The reason, if we know it, is in brackets |
| "9 seconds behind", or "ahead" | The video came back in the wrong place |
| No ads at all | A private window, the extension switched off, a tab from before it was installed, Shorts (where we've never seen it meet an ad), or YouTube has changed its page. Ask which before you assume the last one. If it is, look in `src/content/detector.ts` |

## Making a release

1. Put the new version in `manifest.json`, `package.json` and `package-lock.json`, and write what changed in `CHANGELOG.md`. Read the requirements, the front page and the numbers again. A test fails until they name the new version.
2. Run `npm run package`. It runs every check first, then makes both zips and `SHA256SUMS.txt` in `release/`.
3. Load it in a browser, and let it meet a real ad.
4. Tag the commit `v` and the version, such as `v0.16.0`. Make a release from that tag, with both zips and `SHA256SUMS.txt`. The two in `release/store` are for the stores. They don't go on the releases page.

Never upload zips made before the last change to the code. We've nearly done it.

## What a person still does by hand

- Publishing anything.
- Reloading the extension. Chrome only allows that by hand.
