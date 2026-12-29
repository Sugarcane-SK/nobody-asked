# Product requirements

What Nobody Asked is meant to do, how we know whether it does, and what it will never do.

Up to date for version 0.17.3, on 29 December 2026. The first edition was put together after the fact, for 0.16.0, from the decisions and the code, and tidied for reading. Where an old plan and the code disagreed, the code won.

## The problem

You open a video. An ad starts. You refresh the page, because sometimes that makes it go away.

It's a small thing, but you do it by hand, again and again, with the ad shouting at you while you do.

Nobody Asked does the refreshing for you, and mutes and covers the ad while it's at it.

## Who it's for

- **First, the person who asked for it.** It began as one person's daily annoyance, and all the numbers still come from that person.
- **Next, people who already refresh by hand** and would rather not install an ad blocker or pay for Premium. We think they exist, but we haven't checked.

It isn't for phones, for Safari, or for anyone who wants ads to vanish without a wait. [Is it for you?](is-it-for-you.md) says so too.

## What people want from it

The first three are the owner's own words, tidied up, and so is the one about private windows. A reviewer brought up having several windows open. The rest are our guesses about other people.

| When | I want | Do they get it? |
|---|---|---|
| An ad starts | To never sit through it, or hear it | Muted and covered at once. Gone after about eleven seconds |
| I'm typing and an ad starts | To keep my words | Yes |
| I want to show a friend | A funny picture to send, with no account | Yes |
| An ad won't go away | A way out | Yes. "Let this one play", or the main switch |
| I'm watching in full screen | To stay there | Yes. The ad is covered instead |
| YouTube is open in several windows | One press to mean one ad, and a count that stays right | Yes. Tried with eight windows of pretend YouTube |
| I'm in a private window | What happens there to stay there | Yes. If your browser lets it in, ads are dodged there, and never counted |
| I read what it may do | Proof that it isn't spying on me | One permission, open code, and [a list of what it keeps](privacy.md) |
| I install it | To be done in a few minutes | Nearly. The folder you unzip is the one you load, and Firefox takes the zip as it is. In Chrome there's still a hidden switch |
| YouTube changes something | To be told | No. This one is still missing |

## What good looks like

| Goal | How we'd know | Today |
|---|---|---|
| You don't hear or see the ad | Muted and covered the moment it's spotted | Four real ads were muted within a tenth of a second. The refreshed page can let out a first moment of sound |
| The ad goes away | The log of real ads | 46 of the 47 ads it refreshed, for one person |
| You're back where you were | How far off the video lands | Within a second on the real ads we've checked in the middle of a video, and there are few of those |
| It works for others | Reports from other people | Tested on a Mac, in Chrome. No written reports about ads by 29 December, good or bad. One about installing: an AI sent somebody to the wrong folder |
| It stays honest | No claim without a source | A test bans the words "time saved" from the extension. Another checks that our count of ads is the same on every page that gives it |

## What it must do

**Working** means seen on real YouTube. **Tested** means our tests pass, but we haven't seen it on a real ad.

| It must | State |
|---|---|
| Spot an ad before, during or after a video | Working. Only a couple of real ones after a video |
| Mute it at once, and give the sound back afterwards | Working. After more than an hour asleep, you may have to switch it on yourself |
| Cover it with one line, and wait 3 to 5 seconds so you can read it | Working |
| Refresh, and carry on from the same second | Working |
| Try again if the ad is still there, up to 40 times, then keep it covered to its end | Trying again is working. Reaching the limit is only tested, because no ordinary ad has got that far |
| Leave you in full screen, with YouTube's Skip button within reach | Tested in full screen. Skip has been seen on a real ad |
| Never refresh over a comment, a reply or a chat message you've started | Tested |
| Cover the ad while you type a search | Tested, and tried on YouTube's own search box with a pretend ad |
| Cover, and not refresh, wherever a refresh would cost you something: a queue, a shuffled playlist, picture in picture, a live stream you're watching more than a minute late | Tested. In picture in picture the ad is only muted, because nothing can be drawn on top |
| Let an ad play when you ask, and only that one | Tested, also with ads starting in eight windows at once |
| Offer "Mute and cover", which never refreshes | Working. It counts the ads it covers, and puts the settings for refreshing out of the way |
| Dodge ads in a private window if your browser allows it, and never count them | Working. Real ones have been seen going there |
| Keep your numbers right when several tabs save at once, and keep cleared what you clear | Tested in a real Edge and a real Firefox, with pretend ads |
| Install the way anybody would guess | Tried with the real zips, in Edge and Firefox. An update keeps your numbers in both, if you follow the guide |
| Run in Chrome and in Firefox 140 or newer | Working in Chrome. Tested in a real Firefox, with a pretend ad |
| Offer six sets of jokes, and let you write your own or load them from a file | Working. "Save pack" stays in view while you write |
| Show your numbers, and a picture of them to share | Working. Until the first dodge there's a sample, and it says so (not in "Mute and cover", where nothing is ever dodged) |
| Make it easy to tell us that something broke | Tested. One button copies a report, and another opens the page to post it on. Nobody had by 29 December |
| Look right in every state, light or dark, in a wide window or a narrow one | We go through every screen before a release. The real toolbar popup and other people's typefaces can still surprise us |

## Rules it has to keep

1. **One permission.** It asks for `storage`, and runs on www.youtube.com only.
2. **Nothing leaves your computer unless you send it.** No account, no counting of users, no requests of its own.
3. **No titles, links or video ids in what it stores.** The open tab holds the current video's id, because that's how you get your place back.
4. **No AI inside.** It follows fixed rules that anybody can read.
5. **No false claims.** It says "ads not watched", and never "time saved".
6. **The jokes are about the ad**, never about you.

Rules 1, 2, 3 and 5 have tests of their own. So does this page: if it doesn't name the version in the code, the tests fail. It once fell behind for nearly three days before anybody noticed.

## What it won't do

- Block ads. It refreshes, or it covers.
- Touch banners, sponsored tiles, YouTube Music, or sponsor messages inside a video.
- Run on phones or in Safari, for now.
- Ask you to sign in, or to pay to make it work.

## Decisions worth knowing about

| Decision | Why | What it replaced |
|---|---|---|
| Wait until the joke has been read | Jokes nobody can read are a waste, and without a wait it took 7 to 23 refreshes | No wait at all, and then a short one you could choose |
| Cover the ad in full screen | A refresh throws you out of it | Refreshing anyway, which is still a setting |
| After 40 refreshes, cover the ad to its end | You asked not to see it | Letting it play |
| Cover while less than half of the video is in view | You're reading the comments, and a refresh would jump to the top | Covering after a scroll of 100 pixels, which was far too little |
| Keep the limit at 40 | "Until the ad is gone" was the whole idea. Reviewers suggested 10 | Nothing. It's a setting |
| Light by default | It looks better | Following the browser |
| Never count ads in a private window | One switch is easier to understand than two | A second switch, for counting them |
| The receipt first, and "Reset stats" last | You're more likely to want to share it than to throw it away | The other way round |
| The extension at the top of the zip | Somebody asked an AI how to install it, and it guessed the outer folder. So would we | Two folders further in, as the guide said |
| Red for what you came for | The loudest button in the popup used to be the one that lets the ad in | Red for whatever came first |
| Put away the settings that do nothing | You had to read them to find out that you could skip them | Greying them out |

## What could go wrong

| Risk | What we do about it |
|---|---|
| YouTube changes its page, and ads are no longer spotted | Everything we know about that page is in one file, so it's quick to mend. Nothing warns us, though. You'd notice first |
| YouTube puts ads inside the video itself | Nothing helps then. The idea would be finished |
| YouTube takes many refreshes for a robot | The wait and the limit slow it down. On 24 and 26 December YouTube asked our test browser to prove it wasn't a bot. [We can't say why](threat-model.md) |
| YouTube decides this counts as ad blocking | We don't know. The README says so near the top |
| It works for one person only | That's what your report is for |

## Still open

- Why does the first refresh before a video hardly ever do it? It has worked once in 42. If we knew, the wait might be shorter.
- How does it do in the middle of a video? We've counted three ads there, and all three went. That's not many.
- Does the video start again by itself after a refresh in an ordinary Firefox?
- How does installing go for somebody who has never seen this? We know of one try, from a distance.
- How does it get on beside an ad blocker, or with a screen reader?
