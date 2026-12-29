# Helping

## The most useful thing

Try it, and tell us what you saw. So far, all our numbers come from one person's ads.

1. In Settings, open "About & Privacy" and press "Copy report" beside "Report a problem".
2. Read what it copied.
3. Paste it into a [new issue](https://github.com/Sugarcane-SK/nobody-asked/issues), with a line about what happened. You need a free GitHub account for that.

"It worked" is worth sending too. We'd probably frame it.

## If ads are suddenly not spotted at all

YouTube has probably changed its page. Everything we know about that page is in `src/content/detector.ts`. That's the place to look.

## Changing the code

1. Run `npm ci`, then `npm run verify`. It should pass before you start.
2. Write a test that fails, and then the change that makes it pass.
3. Run `npm run verify` again, and try it on a real page. [docs/harness.md](docs/harness.md) shows how.

`npm run smoke:firefox` and `npm run smoke:fullscreen` try it in a real browser. They need the internet. The first needs Firefox and the second needs Edge. If a script can't find the browser, the notes at the top of it say how to point it there.

[docs/architecture.md](docs/architecture.md) explains how the parts fit together.

## Jokes

New ones are very welcome. Keep them short, dry, and British or American first. Make fun of the ad, and leave the viewer alone.

## What we'd turn down

- Another permission, a request to any server, an account, or anything that counts users. The tests refuse most of these too.
- Storing video titles, links or ids.
- The words "time saved". Nobody has measured it. "Ads not watched" is true.
- Gradients, emoji and hype. It looks like a receipt on purpose.

## The small print

By sending a change, you agree to share it under this project's licence, GPL-3.0-or-later.
