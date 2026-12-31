# What changed, version by version

The newest is at the top. Everything before 0.16.0 was private: one person used it, and it changed several times a day. It's here for anyone who enjoys watching a thing go wrong in small steps. The longer story is in [docs/story.md](docs/story.md).

## 0.17.7, 1 January 2027

The demo on the welcome page. When the pretend ad had gone, your video was a black box. So was the ad, and you could hardly tell that anything had happened.

- **Your video is a tent in the mountains now.** We drew it ourselves, so nobody's work is in it.
- **It only says that it's back once the ad has gone.** It used to say so while the slip above it was still asking.

Nothing has changed in how it deals with an ad. If you've seen the welcome page already, there's no hurry.

## 0.17.6, 31 December 2026

The cover on small players. Our outside AI reviewer sent two pictures: a long joke of one's own took away "Press K to start it" at 300 pixels wide, and at 396 the button's edge ran through the words above it. So we measured the cover at every size, with every message, and found more of the same.

- **The logo, the joke, the message and the button each have a row of their own now,** so none of them can lie on another. On wide, low players the message used to touch the button, even with our own jokes.
- **"It's paused, so it waits. Press K to start it." always stays.** On the very smallest players it's the joke that gets cut short.
- **YouTube's Skip button no longer cuts through the words.** On players up to about 700 pixels wide it could. They now step aside for it.
- **The joke is in the middle.** It sat to the left whenever the message under it was the wider of the two.
- The slip that says "Did that work?" fits a very small player, whatever's written on it.

Nothing has changed in how it deals with an ad. If you watch in a large player, you won't notice a thing.

## 0.17.5, 31 December 2026

Capitals. The full name is "Nobody Asked: Ad Dodger for YouTube™" now, one joke in "No Mercy" starts and ends like a sentence, and a long history no longer says "1 was cut short", like a counter. Nothing has changed in how it deals with an ad, so if you have 0.17.4, there's no hurry.

## 0.17.4, 31 December 2026

Nobody reported anything this time. We ran every check we have, asked three AI reviewers to break it, and then went through the list of small faults we'd been living with. We found about thirty, most of them rare, and mended what we could.

**On YouTube**

- **Live streams are recognised now.** Our way of spotting one didn't work on the real stream we tried. A refresh could put you hours back for a moment, and anyone watching from behind lost their place. At the live point the ad is now refreshed away and you land live again. From more than a minute behind, it's covered.
- **After a refresh you hear nothing until the video is back.** The ad used to get a first moment of sound in.
- **"Press K to start it" works** while the keyboard is on our own button. It didn't, and that was the only instruction on the screen.
- **Tab goes to "Let this one play" first**, before YouTube's own buttons, which are hidden under the cover.
- **The limit is the limit.** On a very slow page it could refresh once more than you'd allowed, and then lose count.
- **If YouTube's ad marker ever gets stuck**, it stops refreshing after two videos and only covers, until a video plays again.
- The red square on the cover pulses only while something is being done. A very long joke of your own fits a very small player.

**In the numbers**

- **The history no longer says an ad is gone when it came back and won.** That took a fight of more than five minutes. Your stats had it right.
- "Longest argument" counts an ad that came back as one argument. A dodge isn't taken back because of a different ad. Copying a tab in the middle of an ad doesn't count it twice.
- "Let this one play", pressed when the ad had already gone, no longer counts against the dodge.
- "Let the next ad play" isn't lost when the page closes just as it's asked.

**In Settings and the rest**

- What's wrong with a joke pack stays written under the box until you've put it right.
- Two Settings tabs can't undo each other's changes.
- The welcome page says all of what the history keeps, and the demo ends with a sentence that makes sense.
- Export sits beside Import, new groups are announced to screen readers, and the pages no longer jump sideways.
- Firefox has to be 142 or newer. Mozilla's own checker now finds nothing at all to say.

We've tried all this with pretend ads, and on a real live stream. It hasn't met a real ad in an ordinary browser yet.

## 0.17.3, 29 December 2026

This one is about getting ready for the browsers' own stores. It isn't in either of them yet. Nothing has changed in how it deals with an ad.

- **A longer name:** "Nobody Asked: ad dodger for YouTube™". We know of two other things called Nobody Asked, and neither is for YouTube. The popup and our own pages go on saying the short one.
- **A smaller promise.** The line under the name, the welcome page and Settings all said that it refreshes until the ad is gone. One in 47 didn't go.
- **It says sooner what it keeps.** The welcome page tells you about the log, and that the log knows why an ad was only covered. Settings says so as well.
- **No page says any more that nothing is ever sent.** The share buttons put your number, and a joke if you chose one, in the address of the site you pick, when you press one. The guides and the safety page had forgotten that.
- **Two more zips for whoever builds it**, for the stores, without the guide about loading it by hand.

## 0.17.2, 29 December 2026

Somebody wanted to install this, and asked an AI how. It told them to load the folder they'd just unzipped, which is what anybody would guess, and it was wrong. The right one was two folders further in.

- **The folder you unzip is now the folder you load.** That's for Chrome.
- **Firefox takes the zip as it is.** You don't have to unzip it at all.
- **The front page has the steps**, and says that you don't need a GitHub account.
- **Updating in Chrome keeps your numbers**, as before. The guide now says how to find the folder you started with. You copy the new files over the old ones, and there's nothing to delete first. We tried it from 0.17.1 in a real Edge.
- **Updating in Firefox can keep them too.** Our old guide told you to remove the old one first, and that threw your numbers away. That was our mistake. Load the new zip while the old one is still there. We tried both ways in a real Firefox.
- **Use the guide in the new zip.** The old one sends you to a folder called "extension" inside the new zip, and there isn't one any more.

The extension itself is the same as 0.17.1, down to the last joke. If you have that one, there's no need to hurry.

There are also [two shareholders](docs/reviews.md#the-shareholders) now. It's a long story, and not a valuable one.

## 0.17.1, 28 December 2026

The same reviewer, same day. Three small things, and we've done two of them.

- **"Save pack" stays in view while you write your own jokes.** It used to be about 2,000 pixels below the first one. "Preview a line" shows its joke right there too.
- **The popup fits with other typefaces as well.** We'd measured it with ours. On the reviewer's computer it came out one pixel too tall, and once we knew where to look we found a state that was worse. The button now says "One ad gets in, until 2:22 am. Undo", and one joke is shorter.

The third was a bigger picture of the receipt in very narrow windows. "Download image" gives you that.

## 0.17.0, 28 December 2026

The same reviewer again, this time on how it looks. Then we were asked how many more faults we were going to let other people find, which was fair. So this time we went through every page ourselves, in every state, before letting it out.

What's different:

- **The receipt comes first.** Under Stats & Sharing you see the picture and its buttons straight away. Your numbers and "Reset stats" are below. Until your first dodge there's a sample, and it says so.
- **Red is for what you came for.** In the popup, the loudest button during an ad used to be the one that lets the ad in. It's a plain one now.
- **Settings that don't apply are gone.** With "Mute and cover" on, the refresh settings are put away until you want them back.
- **If you only cover ads, you see how many you covered**, not how many you didn't dodge.
- **Your own jokes:** Loading a pack from a file is at the top now, and there's no number box that only took a zero.
- **The welcome page says what happens in full screen.** So does the wait: your video is usually back in ten to fifteen seconds.
- **Reporting a problem** has a button that takes you there.

What was wrong:

- **Double-clicking "Turn back on" also let the next ad play.** It doesn't any more.
- **The popup could be taller than the browser allows**, over a private window for example, and got a scrollbar.
- **The welcome page went on about the old mode** after you'd changed it in Settings.
- **"Talked to the cover" in the chart** made people think. It says "Covered until it ended".
- **Two Settings tabs, changed in the same instant,** could end up showing different things. The same went for resetting your numbers just as an ad was being counted, and for typing while a pack was being saved.
- **Smaller things:** A comma in numbers from a thousand up, a very long word cut off at the edge of the cover, a demo button that was hard to read, a logo slightly out of line, "Today" that stayed today after midnight, and three jokes that were too long for the popup.

How ads are spotted, muted and refreshed hasn't changed.

## 0.16.4, 27 December 2026

The same reviewer again, two more finds. At this point they've earned a chair.

- **"Let the next ad play" lets one ad play.** If ads started in several YouTube windows within a few thousandths of a second of each other, one press could let more than one through. With eight windows it was sometimes all eight. Now the windows ask, and only one gets a yes. The ad is silent while it waits for the answer, for less than a tenth of a second when we timed it. If that ad is over before the answer comes, your press is kept for the next one.
- **The popup doesn't guess about private windows.** It asks the browser whether the window is private. If the answer took longer than a third of a second, it went ahead as if it wasn't, and could offer you the ad of another window. Now it only says "It's on." until it knows.

Tried in Edge and Firefox with eight windows of pretend YouTube, two of them private. 0.16.3 failed the same test in both.

## 0.16.3, 27 December 2026

Nobody had to tell us this time. We went looking.

- **Firefox keeps count properly.** With YouTube open in several tabs, two ads that ended at the same moment could be saved over each other, and one went missing from your numbers and your log. With eight windows finishing at once, most of them did. Firefox had been turning down our way of making the tabs take turns, very politely, since the first version. Chrome was never affected.
- **The popup is honest about private windows.** Over one of those it used to say there was nothing to dodge, even while it was dodging something. Now it says that what happens there stays there, and it doesn't offer you the ad of some other window either. The button on the cover works as before.
- **One switch for Incognito.** Settings had a switch for counting ads there, and a paragraph on how to get it to work there in the first place. Now there's one switch, and it shows whether it works there. Only your browser can change that, so pressing it takes you to the right page. Ads there are never counted any more. If you'd asked for that, the numbers you have stay, and nothing new joins them. (Firefox doesn't let us open that page, as far as we know, so it has no switch.)
- **The popup starts counting from when you open it**, which matters if your computer takes its time.

How we looked: theatre mode, full screen, the miniplayer, picture in picture, scrolled down, ads before, during and after, two in a row, playlists, live, Shorts, the next video, two windows, tabs in the background, private windows, muted or not. We tried every three of those together, wherever they can go together, on pretend YouTube pages in Edge and Firefox. That's 223 runs. (Picture in picture was only tried in Edge.)

## 0.16.2, 27 December 2026

The same reviewer looked at 0.16.1 and found two more. We've stopped being surprised.

- **The popup talks about the YouTube window you were just in, ad or no ad.** If that one was playing a video and another window had an ad, the popup used to tell you about the other one, and "Let this one play" let that ad through. Now it says there's nothing to dodge.
- **If you open the popup over some other site**, it says that the ad is in one of your YouTube windows. The same goes for a private window you haven't asked it to count: that one tells the popup nothing, on purpose.
- **An ad it had finished with before you pressed Clear or Reset stays cleared**, even if the saving was slow.

Tried in a real browser with pretend YouTube pages, with ads in five windows and none in the sixth. 0.16.1 got that wrong every time.

## 0.16.1, 26 December 2026

Two mistakes, both found by a reviewer within hours of 0.16.0 going public. Fair play.

- **"Let this one play" lets one ad play.** With several YouTube windows in view, one press in the popup used to let the ad through in all of them. Now it's one window only, even if that page is busy refreshing. (If the one you were just in had no ad, it could still pick another. That's fixed in 0.16.2.)
- **What you clear stays cleared.** If a YouTube tab was saving an ad at the very moment you pressed Clear or Reset, the old history or the old numbers could come back. They can't any more. An ad being saved at that exact moment may go with them.

Both were tried in a real browser with up to 30 pretend YouTube tabs open. The version before failed the same test, which is how you know it's a test.

## 0.16.0, 26 December 2026

**The first public version.**

What you'll notice:

- The popup, Settings and the welcome page are light when you first open them. Dark is one click away, in Settings.
- If you're typing when an ad shows, that ad is only muted and covered. Typing a search used to hold the refresh off for ten seconds, and then it went ahead anyway. Your search was none of its business.
- Settings asks before another set of jokes replaces the one you wrote. Yours might be the good ones.
- "Play the demo" is in view on a small laptop, and it's as wide as the pretend ad.
- The name is now "Nobody Asked", with capitals, everywhere except the receipt. The receipt keeps all of it in capitals, like a till.
- Settings, the popup and the welcome page have even gaps, and small text that's easier to read. "How it behaves" in Settings is now called "What It Does". The arrows in the drop-downs no longer lean on the edge. The boxes for writing your own lines have lost the little handle in the corner, because you can just scroll.
- Settings shows one page at a time, and the menu at the side takes you between them. It used to be one very long page, and finding the dark look meant walking past everything else. The Back button works too.
- Everything in Settings comes in boxes, with what matters most at the top. In dark, the boxes stand out from the page and the small text is easier to read.
- The popup is a single slip. It says whether it's working first, then your numbers, then the one button you might want.
- Dodge History has a box for each day, with how many ads turned up that day. There's a chart too, for anyone who wondered how many ads had to be told twice.
- On the welcome page, the three steps light up as the demo plays them.
- The keyboard no longer lands on the main switch when "Let this one play" goes away.
- The three stats pictures have been tidied up. The gaps are even and the edges line up. On Classic, "ads dodged" now sits beside the number, and the other figures stand in a row under it.
- On the Classic picture, the name is no longer all in capitals.
- We went through every line again and took out anything that sounded like a phone menu, a help desk or a self-checkout. A few dozen jokes were rewritten on the way.
- The install guides are clearer, and written for anybody.

What you won't notice, though it matters:

- An ad that ran out before the refreshed page arrived is no longer counted as dodged. It wasn't.
- An ad that came back just after a dodge is counted the same way everywhere.
- If an ad survives a refresh and ends up covered, it now counts as one we didn't dodge. So does an ad you left behind after a refresh. The history used to leave these out, and claim it had got rid of every one.
- A dodge leaves far fewer rows in your browser's history.
- The browser itself now stops the popup, Settings and the welcome page from contacting anything.
- Ad lengths in the log are shown and exported to a tenth of a second.
- If our own check on the page keeps breaking, the cover and the mute now let go after a few seconds. Before, they'd have stayed until you pressed the button.
- If your settings can't be read, the popup and Settings say so, instead of showing an empty page.
- The licence comes with every download.
- Every download is opened again and checked, file by file, before it's saved.

## 0.15, 24 and 25 December: the look, the words and the jokes

- **0.15.8** Nothing sounds like a bot any more. 90 lines were rewritten, and the log of ads became a diary.
- **0.15.7** A new receipt picture, with a red tear-off stub and a barcode that says NOBODY ASKED.
- **0.15.6** On a very small player the joke no longer runs into the button.
- **0.15.5** 64 new jokes, and none comes back before the others have had a turn. The page waits while the keyboard is on "Let this one play".
- **0.15.4** Eight things used to work without telling you. Now they tell you.
- **0.15.3** A setting for light or dark. The receipt got its torn top edge back.
- **0.15.2** Opening another tab during an ad no longer stalls it.
- **0.15.1** Scrolling down a little no longer means the ad stays. It's only covered while less than half of the video is in view, and the cover now says why.
- **0.15.0** The receipt picture was redrawn, with the number of ads as the headline. It also lost its top edge, which nobody noticed until the next day.

## 0.14, 18 to 24 December: every way in we could think of

- **0.14.9** Small things from the design reviews: clearer names, and better words for screen readers.
- **0.14.8** Seven faults found by five reviews. Jokes no longer claim an ad was "deleted".
- **0.14.7** The gap around YouTube's Skip button follows the button's own rounded shape, so the ad can't peep out at the corners.
- **0.14.6** If you've scrolled down to the comments, the ad is covered and you keep your place.
- **0.14.5** The big one. The end of a video no longer plays twice. A refresh won't cost you a queue, a shuffled playlist, a comment you're writing or picture in picture.
- **0.14.4** After 40 refreshes the ad stays muted and covered. Before this, it was allowed to play.
- **0.14.3** The cover no longer lifts for a moment in the middle of an ad.
- **0.14.2** If you've scrolled down, an ad after the end of a video is covered instead of refreshed.
- **0.14.1** Ads after the end of a video are dealt with too, along with several other ways an ad could slip through.
- **0.14.0** The page waits until you've had time to read the joke, 3 to 5 seconds.

## 0.13, 14 to 18 December: getting the timing right

- **0.13.13** The small box goes straight from "checking" to "dodged", with no gap.
- **0.13.11 and 0.13.12** The ad stays silent. The sound was being switched back on a tenth of a second after we had muted it.
- **0.13.10** The popup marks round numbers with one dry line: 10 ads, 25, 50 and so on.
- **0.13.8 and 0.13.9** You can choose how long it waits. The boxes stay as long as they take to read.
- **0.13.7** Ads in private windows aren't counted, unless you ask for it in Chrome.
- **0.13.6** Six fixes from a review.
- **0.13.5** In full screen the ad is covered, so you aren't thrown out of it.
- **0.13.4** A hunt through all of the code, and a long list of fixes: sound left off, places lost, counts that drifted.
- **0.13.1 to 0.13.3** The wait before a refresh was cut, step by step, to nothing. This was a mistake. See 0.14.0.
- **0.13.0** Firefox. "Mute and cover", which never refreshes. No refresh while you're typing.

## 0.2 to 0.12, 12 to 14 December: the first weekend

- **0.11 and 0.12** Fixes from reviews, new colours inside the same look, and a button to share the picture.
- **0.6 to 0.10** Six sets of jokes, three designs for the stats picture, "Report a problem", and the receipt look.
- **0.5** The toolbar popup.
- **0.4** A log of your ads, kept on your computer. Colours that are easier to read.
- **0.3** The welcome page, the icon and the badge.
- **0.2** The first one that worked: spot the ad, mute it, cover it, refresh, carry on.
