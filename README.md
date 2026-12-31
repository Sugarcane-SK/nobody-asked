# Nobody Asked

Ad starts. Nobody asked. Refresh.

**Nobody Asked is a free, open-source browser extension for Chrome and Firefox.** When a YouTube ad plays, it mutes the ad, covers it with one dry line, refreshes the page and puts you back where you were. If the ad is still there, it tries again.

You know the move. You've been doing it by hand.

![The cover on a video. In large letters: "Somebody paid for this. It wasn't us." Under it, "It'll refresh in a moment." and a button, "Let this one play"](docs/pictures/cover.png)

Rather not have the page refreshed? Choose "Mute and cover" in Settings. The ad stays silent and hidden until it ends.

- **Runs in** Chrome 110 or newer, and in Firefox 142 or newer, on a computer. In Firefox we've only tried it on pretend ads.
- **Asks for** one permission, and runs on www.youtube.com only.
- **Speaks** English only, with one optional set of jokes in Hinglish.
- **Sends** nothing by itself. There's no account and no tracking. The share buttons open another site, and only when you press one.
- **Has no AI inside.** It follows fixed rules. AI did write most of it, and [we say how](#how-it-was-made).

## Read this first

YouTube's [help page](https://support.google.com/youtube/answer/14129599) says that blocking ads goes against its terms. YouTube may stop videos from playing for people who keep doing it. Its [terms](https://www.youtube.com/static?template=terms) also let it suspend an account for a serious or repeated breach.

We don't know whether YouTube counts this as ad blocking. Only use it if you're comfortable with that.

And a word for the people who make the videos. Those ads are part of how they get paid. If you love somebody's work, there are better ways to pay them than sitting through an ad. Go and find one.

## Install it

You don't need a GitHub account for this, or any other. Get the zip for your browser from the [newest release](https://github.com/Sugarcane-SK/nobody-asked/releases/latest). The one with "firefox" in its name is for Firefox. You can leave the ones called "Source code".

**Do you have an older version already?** Stop here. These steps are for a first time, and could start your numbers from zero. Updating is a little different, in [Chrome](docs/install-chrome.md#updating-to-a-newer-version) and in [Firefox](docs/install-firefox.md#updating-to-a-newer-version).

**In Chrome**

1. Move the zip somewhere you'll keep, such as Documents, and unzip it into a folder of its own. On Windows, right-click it and choose "Extract All". On a Mac, double-click it.
2. Open `chrome://extensions`, and switch on "Developer mode" at the top right.
3. Press "Load unpacked", and pick the folder you just unzipped. Leave that folder where it is from now on.

**In Firefox**, 142 or newer

1. Move the zip somewhere you'll keep. There's no need to unzip it.
2. Open `about:debugging`, and choose "This Firefox".
3. Press "Load Temporary Add-on", and pick the zip.

Firefox forgets it each time you close the browser, because Mozilla hasn't signed it yet. You'll have to load it again, and your numbers and settings may be gone. The Firefox guide says what you can save. It isn't in the Chrome store yet either.

**Then reload any YouTube tabs you have open.** It only joins pages that load after you install it.

Stuck? The full guides are here, for [Chrome](docs/install-chrome.md) and for [Firefox](docs/install-firefox.md). They're in the zips too, as `HOW-TO-INSTALL.txt`.

## Does it work?

These are one person's real ads, in an ordinary Chrome, from 20 to 28 December 2026, on versions 0.14.2 to 0.17.1. It has been tested in Chrome on a Mac too, but we have no numbers from there.

| What | How many |
|---|---|
| Ads in the log | 51 |
| Ads it refreshed | 47. Of those, 46 went, and 1 came back and was covered |
| When those 46 came | 42 before a video, 3 in the middle, 1 at the end |
| Ads it only muted and covered | 3 |
| Ads that ended before it could refresh | 1 |
| Refreshes it usually took | 2 |
| Until the video was back | About 11 seconds |

It spares you the ad, not the wait. Three times it took longer than the ad would have.

**This version, 0.17.6, deals with ads exactly as 0.17.4 did. Both are new, and we have no numbers for them yet.** They refresh ads in the same way as 0.17.1 did, and 0.17.1 has met three of them. All three played before a video, and all three went after two refreshes, with the video back in about 10 seconds. Earlier that night, a version just before it was seen dodging ads in the middle of a video too, but in a private window, where nothing is counted. [All the numbers](docs/measurements.md) are here, along with what we haven't measured.

![The video, back after an ad. At the top of it, a small dark slip: "Gone. Like it never happened. Gone in 10 seconds, after two refreshes." Above the video: "It's gone, and you're back where you were. An example. It can take longer."](docs/pictures/back.png)

The video is a drawing. The slip on it is what you'd see.

You also get a receipt.

![A sample receipt. Ad time not watched, 25 minutes and 10 seconds or more. Refreshes spent, 82. Longest argument, 9. Times surrendered, 0. Owed to advertisers, $0.00. On a red stub: 36 ads dodged](docs/pictures/receipt-sample.png)

These figures are made up. Yours will have your own.

## It tries not to be a nuisance

- **Typing something?** A comment, a search, anything. It won't refresh. The ad is only muted and covered.
- **In full screen, or down in the comments?** It covers the ad, so you keep your place.
- **YouTube offers a Skip button?** You can see it, and press it, through the cover.
- **Want to watch the ad?** Press "Let this one play". We won't ask why.
- **An ad that won't leave?** After 40 refreshes it stops trying, and keeps the ad covered. You can change that number.

It deals with ads that play in the video itself. Banners, sponsored tiles, YouTube Music and sponsor messages inside a video are left alone.

## What it keeps

It keeps your settings, your numbers and a log of your last 100 ads, all on your own computer. An open tab remembers which video is on and where you were. It never keeps video titles, links or anything about your account. [The whole list](docs/privacy.md) is short.

## Questions people ask

**Is there an extension that refreshes YouTube when an ad plays?**
Yes, this one, and it isn't the only one. YouTube Ad Punisher, YTAdSkip and Reroll refresh too. This one comes with jokes.

**Does refreshing the page get rid of a YouTube ad?**
Often, but seldom at the first go. For one person, over nine days in December 2026, 46 of the 47 ads it refreshed went away. It usually took two refreshes.

**How do I get rid of YouTube ads without an ad blocker?**
YouTube Premium is the surest way, and it's within the rules. Refreshing the page often works too, and this does it for you.

**Is it an ad blocker?**
No. An ad blocker usually keeps the ad from appearing at all. Here the ad does start, and then it's muted, covered and refreshed away.

**Can it just mute and hide YouTube ads?**
Yes. Choose "Mute and cover" in Settings. The page doesn't refresh, and the ad stays silent and hidden until it ends.

**Will I lose my place in the video?**
You shouldn't. It goes back to where the ad cut in. If a refresh would cost you something, such as a queue or a half-written comment, it only covers the ad.

**Is it safe to install?**
It asks for one permission, runs on YouTube only, and you can read all of the code. But no store has checked it, and as far as we know nobody outside the project has read it all. YouTube may not like it either: [read this first](#read-this-first).

**Is there a funny ad blocker for YouTube?**
This isn't an ad blocker, but it has jokes. Six sets of them, and room for your own.

**Does it work on a phone?**
No. Only on a computer.

## Read more

- [How it got here](docs/story.md): the whole story, wrong turns included.
- [Is it for you?](docs/is-it-for-you.md) What else you could do about ads.
- [What changed, version by version](CHANGELOG.md).
- [All the papers](docs/README.md), from the requirements to the jokes.

## Something like this exists already

It does. [YouTube Ad Punisher](https://github.com/antonpictures/youtube-punisher) refreshes the page too, and it's much better known.

Going by its page on 26 December 2026, it doesn't mention muting the ad at once, covering it, leaving you alone while you type, or Firefox. If you only want the refresh, use that one.

The closest to this one is [Reroll](https://chromewebstore.google.com/detail/edpbcaoflhdemlnhfemnpkoidhdjanmj). Going by its page on 29 December 2026, it mutes and covers the ad too, and it's in the Chrome store. Ads in the middle of a video cost $9 there, once. [We know of a few more](docs/research.md).

## Build it yourself

You need Node 24, from 24.15 on. We built and tested it with Node 24.16.0 and npm 11.13.0, on Windows.

```
npm ci
npm run verify
```

That checks everything and makes two folders, `dist` for Chrome and `dist-firefox` for Firefox.

- **In Chrome**, open `chrome://extensions`, switch on Developer mode, press "Load unpacked" and choose `dist`.
- **In Firefox**, open `about:debugging`, choose "This Firefox", then "Load Temporary Add-on", and pick `dist-firefox/manifest.json`.

To make the zips as well, run `npm run build` and then `node scripts/package.mjs`. The ones people download are in `release`, and the ones for the stores in `release/store`.

You don't have to wait for an ad to see it. Press "Play the demo" on the welcome page.

Would you like to help? [CONTRIBUTING.md](CONTRIBUTING.md) says how, and what we'd turn down.

## How it was made

[Sugarcane SK](https://github.com/Sugarcane-SK), one person, had the idea, made the decisions and tried it on real ads. [Claude](https://claude.com), Anthropic's AI, wrote most of the code, the tests and the words, and reviewed them too. "We" in these papers means that person and the AI.

Another AI has reviewed it seven times. Four were for faults in the code, and turned up six. One was for how it looks, with a second look after that. One was for these pages, and turned up a list of tests that told you to switch the extension off, and never on again. The last was for how 0.17.5 looks, and turned up two faults on small players: a long joke that pushed the instructions off the cover, and a button that ran through the words. All of that is fixed. It gave the looks of 0.17.0 a 9.2 out of 10, and 0.17.5 a 9.5. After the 9.2, it said it now expected equity. We've offered it ten per cent of what the advertisers are owed, which is $0.00. It accepted. [Its share](docs/reviews.md#the-shareholders) hangs beside that of somebody who sent another AI back to read all this.

As far as we know, no other person has looked through the code yet. If you do, please tell us what you find.

## Licence

Copyright (C) 2026 Sugarcane SK.

[GPL-3.0-or-later](LICENSE). Use it, change it and share it. If you pass on a changed version, share its code too, under the same licence.

This has nothing to do with YouTube or Google. Nobody asked them either.
