# Privacy

Last updated on 29 December 2026.

**It sends us nothing.** We have no servers and no accounts. GitHub tells us how often a zip was downloaded, and a store would tell us roughly how many people have it. Neither says who they are. It keeps a few things on your own computer, and sends nothing by itself.

(Chrome's store would call some of that "web history", "user activity" and "website content", though none of it comes to us: which video is open in a tab and where you were in it, when your last 100 ads came and how long they were, and why one was only covered, such as the page being scrolled down.)

It does refresh the YouTube page you're on. YouTube sees that as you loading the page again.

## What stays on your computer

These are kept in your browser's own store for this extension:

- **Your settings**, your choices for the stats picture, and any jokes you wrote.
- **Your numbers.** Ads dodged, ads covered, refreshes, ad time not watched, the longest run, how often it gave up, when it began counting, and the last round number (50 ads, say) the popup made a remark about.
- **A log of your last 100 ads.** When each one came, whether it was before, during or after the video, what happened to it and why, how many refreshes it took, the seconds involved, whether it was the same ad coming back, and which version met it.
- **Which jokes you've seen lately**, as numbers, so that none comes back too soon.
- **Short notes between the popup and the page**, such as "an ad is being dodged now". Each one carries a number the page made up for itself and when you last had it in front, so that a press in the popup reaches that page and no other. After you press "Let the next ad play", a page with an ad also asks the extension whether the press is for that ad. All it sends is the question, and the time of the press if it gives it back.
- **When you last cleared the history or reset your numbers**, so that nothing older can come back.
- **A second copy of your light or dark choice**, so that a page doesn't flash white before it turns dark.

It does **not** keep video titles, links, searches or anything about your account.

## What stays in the open tab

While a YouTube tab is open, that tab holds a small note of its own. It has the video's id, your place in it, how the refreshing is going, whether the extension muted it, and a number for the last joke. It also has when you last had that tab in front, and, for a moment during a refresh, the number the page made up for itself. In a private window it has a number for each joke shown in that tab. While the page refreshes, it also notes for a moment whether the video was on loop.

That's how you get your place back. YouTube's own page can read that note, and the joke on the screen.

The note belongs to the tab. Close the tab and it ends, unless your browser reopens the tab for you. The browser may keep its own copy until it next starts.

## The address, and your browser's history

A refresh puts your place in the video into the page's address, as `t=` and a number. Your browser's own history may keep that address, as it does for any page you visit. While that video plays on, it updates the number about once a minute, and each change may leave a row there too.

## What you type

It notices that you're typing, and whether the box is empty, so that it doesn't refresh over your words. What you type is never kept or sent.

## Private windows

It only runs there if you allow it. It deals with ads there, but never counts or logs them, and those pages tell the popup nothing about them. So that the popup can say so, it asks your browser one thing when you open it: is this window private? Settings asks one thing too: is the extension allowed in private windows? Neither answer is kept.

Up to 0.16.2 you could ask it to count them in Chrome. Whatever it counted then is still in your numbers and your log, until you clear them.

## What leaves your computer

Only what you send yourself.

- **The share buttons** open X, LinkedIn or Reddit in a new tab, with your number of ads dodged and a joke if you chose one. Your picture is copied, ready to paste. After that, their rules apply.
- **Share image** hands the picture and the text to your computer's own share window.
- **Post it on GitHub**, beside "Report a problem", is a plain link to this project's page for that. Nothing goes with it. You paste the report in yourself.
- **Copy, Download, Export history and Report a problem** put text or a file on your computer. The report holds your numbers, your settings, your browser and system, and when each of your last ten ads came and what happened to it. The history file holds the time of every ad in the log. Read them before you send them to anyone.
- **The browser's console** gets a line now and then about what the extension is doing: times, counts and your place in the video. It's for finding faults, it has no titles or links, and it goes when you close the tab.

## What it may do

- **Storage**, for the lists above.
- **Access to www.youtube.com**, to spot an ad, mute it, cover it and refresh the page.

## Google's rules on this

It isn't in the Chrome Web Store yet, but we already keep to its [User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use rules. What it keeps is used only for what this page describes.

## Taking it off

Remove the extension and everything it stored goes with it. The small notes in open tabs stay until you close those tabs.

## Questions

Open an [issue](https://github.com/Sugarcane-SK/nobody-asked/issues). You need a free GitHub account for that. Anybody can read what you post, so leave out anything private.
