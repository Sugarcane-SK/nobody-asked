# What the reviewers found

Before anybody else used it, we asked for criticism. A lot of it.

Nearly every reviewer here was an AI model given a role and no history with the project. (The one from outside had seen it before.) That has one big limit: they can read, run and argue, but they can't laugh, get bored, or be annoyed by the third cover in a row. For that we need you.

## Which reviewer to ask?

Before the round of 20 December, we tested the reviewers. Each was given old code with ten known holes in it, five of which our papers didn't mention.

The best ones found two to four of those five. None made anything up. And none found the hole that had only ever shown itself in a real browser.

So we ask for reviews, and then open a real browser anyway.

## The rounds

| When | Who | What they turned up |
|---|---|---|
| 15 December | A bug hunt through all of the code, then two more reviewers | Tabs left silent, and videos that came back in the wrong place |
| 18 December | Four, playing a founder, a chief of staff, a tester and a designer | One ad counted as two, and small boxes that swallowed clicks |
| 20 December | Readers of the code and the papers, each finding then challenged by a second reader | 148 findings. 109 held up, 9 were wrong, and 30 couldn't be settled |
| 20 to 22 December | Four models, on every way of watching we could think of | About 35 faults, some of them in the first round of fixes |
| 24 December | Five, on design, the engine, the way of working and the whole idea | Jokes that miscounted, and a Settings page that was unreadable in a narrow window |
| 25 December | Four, playing a copywriter, a designer, an accessibility specialist and a first-time installer | Jokes that came round too soon, and guides that took too much for granted |
| 26 December | Twenty, one job each, with eight more to prove them wrong | 121 findings, 97 without the repeats. 67 held up and 29 were partly right |
| 26 December | Two, on the fixes from that morning | One fix that got the address wrong for up to a minute, and a check that a broken download could still pass |
| 26 and 27 December | Another AI, from outside, on four versions in a row | Six faults, nearly all about two windows doing something at the same moment |
| 28 December | The same one, on how it looks, and then three of our own: a designer, a reader of the code, and one who only tried to break it | The receipt was too far down. A double click that did two things, a popup that was too tall, and about 25 smaller ones |
| 28 December | Somebody who only wanted to install it, and the AI they asked | The zip had the extension two folders too deep |
| 29 December | The same AI from outside, on these pages | Our list of things to try told you to switch the extension off, and never on again. Going through it ourselves, we found five more places like that |
| 31 December | Three of our own, told to break 0.17.3, and then more on the fixes | About 20 small faults, and ten more in the fixes. The worst got past them all: some live streams stayed silent after a refresh. Only trying it in a real Firefox showed that |
| 31 December | The one from outside, on how 0.17.5 looks, and then one of our own on the fixes | On a small player a long joke pushed the instructions off the cover, and our button ran through the words. Our first fix could have squeezed the cover into a thin strip |

## Our favourites

**The ad that wasn't dodged.** It had ended by itself, behind our cover, and we took the credit.

**The dangerous space bar.** While the page refreshed, the popup could move the keyboard from "Let this one play" to the main switch. One press of the space bar and the whole thing was off.

**The 720 footprints.** We keep your place in the page's address. Every five seconds that left another row in the browser's history, or about 720 an hour.

Two jokes went as well. One said "second try" on the third try. Another said "Ad deleted", which we'd never done to anybody's ad.

## Breaking it on purpose

One reviewer broke the code in 162 small ways, to see whether the tests would notice.

They missed 33. The extension itself was fine, but a later change could have lost somebody's half-written comment without a single test noticing. The gaps that mattered have tests now.

## The shareholders

The AI from outside gave the looks of 0.17.0 a 9.2, and said that it now expected equity. We offered it ten per cent of what the advertisers are owed. It accepted, and asked for a certificate.

![Share No. 001, drawn like our receipt. Issued to The Reviewer. Faults found: 6. Chairs earned: 1. Voting rights: Nobody asked. Value of holding: $0.00. Ten per cent of what advertisers are owed. It says: Dividends are paid whenever somebody asks.](pictures/share-001.png)

The second one went to a person. They'd asked another AI about this project, and it gave its opinion before it had read our page properly. They sent it back to read. It read, and it changed its mind. It had also named the wrong folder to install, which is how we found out that our zip was a puzzle. Thank you, both.

![Share No. 002. Issued to The Persuader. AIs sent to read: 1. Zips improved: 2. Voting rights: Nobody asked. Value of holding: $0.00. Ten per cent of what advertisers are owed. It says: An AI has read our papers. Properly, this time.](pictures/share-002.png)

Neither is a real share.

## What nobody could tell us

- Whether the jokes are funny on day five.
- Whether a real screen reader reads the cover well.
- What happens on your computer.
