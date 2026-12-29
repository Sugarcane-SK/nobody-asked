# How it got here

Fifteen days, from a daft idea to something you can download. We've left the mistakes in, because those are the parts worth reading.

A word on who did what. One person had the idea, made the decisions and watched a great many videos in the name of testing. That's [Sugarcane SK](https://github.com/Sugarcane-SK), called "the owner" from here on. AI assistants wrote most of the code, the tests and the words, this page included. "We" means all of us.

## The idea (12 December)

An ad starts. Your hand is already on the refresh button. The page comes back, sometimes without the ad, and you carry on.

The owner did this every day. So why not have the browser do it, mute the thing first, and say something dry while you wait?

It all rested on one question: does refreshing really get rid of an ad? We built a small experiment before we built a product. By the evening there was a working version, and the first real ads were going away after two or three tries.

There was also a number we didn't enjoy. **One 15-second ad took 16 seconds to dodge.**

So this was never going to save anybody time. What it spares you is the ad: the sound, the picture and the man shouting about mattresses. Nothing in the extension may claim "time saved", and a test fails if it does.

## Finding a face (13 and 14 December)

The first screens looked like every other page made by a machine: rounded cards, pill buttons, a little gradient.

The better idea was sitting in the card you could share with your numbers on it. It looked like a till receipt. So the receipt became the look of everything: flat paper, thin rules, dotted lines and figures that line up. It suits something that likes to say "Owed to advertisers: $0.00".

The next day we drew three completely new looks anyway. The owner turned down all three and asked us to improve the one we had.

## The great hurry (15 to 18 December)

The owner wanted ads gone at once, so we cut the wait before each refresh in three steps, down to nothing at all.

It felt right, and it was a mistake. With no wait, one ad came back until the **23rd** refresh. By hand, the owner needed four or five.

The answer came from the jokes. They vanished before anyone could read them, so the owner asked for the page to wait as long as the joke takes to read: three to five seconds. Since then nearly every ad has gone after two refreshes.

We still can't tell you why. It may be the wait, or it may be luck and a different week. There are too few ads to say, and [the measurements](measurements.md) show how few.

## The ad you could still hear (18 December)

We muted the ad, and you could still hear it.

Something was switching the sound back on, about a tenth of a second after we'd switched it off. It was probably YouTube's own player, though we never proved it. In one recording the ad could be heard in 11 of 12 checks.

Now the extension mutes it again the moment the sound returns.

It turns out that "we muted it" and "it's silent" are two different claims. The second one is the one to check.

## The number we had to take back (20 December)

For a few hours our notes said "29 of 29 real ads dodged, sixteen of them in the middle of a video". Wonderful.

Then the owner exported the full log. It covered nine days and many versions, and most of those sixteen were pretend ads from our own testing. The real figure for that version was eight.

We took the claim down, wrote the correction next to it, and changed the summary so that it always says which days and versions it covers.

You'd think that would cure us. On 26 December a draft of the README said that all 40 ads we'd refreshed had gone. A reader went back to the log and found a 41st, which had come back.

## Everything a refresh can break (19 to 24 December)

Refreshing a page sounds harmless until you list what goes missing:

- A comment you were writing.
- The queue you had lined up.
- Your place in the comments.
- Full screen.
- Picture in picture, the small floating window.

In each of those cases the extension no longer refreshes. The ad is muted and covered, so nothing is lost. The floating window is the exception: there it's only muted, because nothing can be drawn on top.

Some faults were odder. Ads at the end of a video played the last three seconds twice. A video that ended a moment too early started again from the beginning. Scroll down by a hair and the cover stayed for the whole ad.

Some of the worst were found by one person watching videos and thinking, hang on. Others came from reviewers who'd been asked what a refresh could break. The tests had been perfectly happy.

## Christmas Day (25 December)

Six versions, and most of them were about words and paper.

First, the receipt. A redraw the night before had pushed it off the top of the picture, so it looked trimmed.

![The receipt after its first redraw. The paper runs off the top edge, where there should be torn teeth](pictures/receipt-first.png)

Then the owner asked for the paper to look a bit newer. We drew three options:

![The old receipt and three new ones. A is cleaner, B has a red tear-off stub, and C has a black bar and a barcode](pictures/receipt-options.png)

The answer was "can you combine B and C?", and here it is:

![The receipt as it is now: white paper, a red stub with the number of ads dodged, a black bar that says "Owed to advertisers $0.00", and a barcode](pictures/receipt-now.png)

The barcode is a proper one. It says NOBODY ASKED. (The figures in these pictures are examples, or include our own pretend ads.)

The same day the owner looked at the history page and asked: "why are these looking like a bot message board?" They had a point. It was full of lines like "try 1 · refreshing in a moment". So we read every line in the extension again, and rewrote 90 of them as something a person might say. The log became a diary.

There had also been a light look all along. It followed the browser, and nobody had ever been told. Now there's a setting, and a day later light became the look you start with, because it's the nicer one.

## Twenty reviewers (26 December)

Before letting strangers near it, we asked twenty AI reviewers to pull it apart, one job each. Then eight more tried to prove them wrong.

They came back with 121 findings, some of them the same ones, and nearly all held up at least in part. [The full count](reviews.md) is in its own paper.

We fixed twenty things. The best catch was about an ad we'd taken credit for. If a refreshed page never arrived, the ad ran out by itself behind the cover, and we counted it as dodged. The log now says that it was over before a refresh.

Then we had the fixes reviewed too. Two of them needed fixing again, the same afternoon.

## Where it stands

For one person, in Chrome, from 20 to 28 December, it refreshed 47 ads and got rid of 46 of them. It has been tested on a Mac too.

It hasn't met your computer yet. If you try it, [tell us what you saw](https://github.com/Sugarcane-SK/nobody-asked/issues). That's worth more than another twenty reviewers.

## In figures, when 0.16.0 came out

| What | How many |
|---|---|
| Days from the idea to this version | 15 |
| Versions, from 0.13.0 on | 34 |
| Lines of code | About 7,500 |
| Tests | About 1,600, in more than twice as many lines as the code |
| Permissions it asks for | 1 |
| Ads owed an apology | 0 |

Every version is in [What changed, version by version](../CHANGELOG.md).
