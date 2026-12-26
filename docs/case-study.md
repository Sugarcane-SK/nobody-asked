# "Ads get through"

One short report, and everything that came out of it. It's told in the order it happened.

## The report

On 19 December the owner, who was its only user, wrote that ads in the middle of videos were getting through. Ads after the end of a video had never been dealt with at all. That was on purpose, since there was no video left to go back to.

They added one instruction: "Do not skip any other loopholes."

## The trouble with a promise

Nobody Asked sends nothing anywhere. We like that promise, but it means we can't go and look when something breaks. All we had was one sentence and one log.

We also couldn't make it happen again. In a test browser the very same version dodged a real ad in the middle of a video, and landed on the right second.

Our best explanation was a YouTube tab that had stayed open while the extension was updated, which leaves the old script stranded. We never proved it.

## What we did about it

If you can't find the hole, close every hole you can think of.

We listed ten ways an ad could get past: a "let the next ad play" that somebody pressed and forgot, the miniplayer, a video opened in a background tab, and so on. We closed them one at a time, each with a test.

Ads after a video were dealt with too: refreshed away, with the viewer left at the end of what they had just watched.

## Then we were wrong

Later that day we checked it on a real page. Refreshing sends you back to the top. The end of a video is precisely when people scroll down to pick the next one.

So the rule changed. If you've scrolled, the ad is only covered.

That rule was wrong as well. It counted 100 pixels as "scrolled", which is a glance. Five days later the owner found ads that stayed covered for no reason they could see. Now it takes more than half of the video out of view, and scrolling back up brings the refresh back.

## What else turned up

- Reviewing the fixes turned up eight faults, and then six more in the repairs. The worst sat inside a fix: the cover could have stayed up after an ad had finished.
- One way through was only found because somebody looked twice at an odd test run that had refreshed fourteen times and was still going.
- The first real ad after a video was refreshed once, came back, and was covered to its end. The owner then noticed that the last three seconds of the video had played twice. That took another version to put right.
- Our own count was wrong too. [The story](story.md) has that one.

## What we took from it

- If you can't make a fault happen again, say so. Fix the likely causes, and write down what would tell them apart next time.
- Fixes need reviewing too.
- Reading the code never showed us what one evening with a real page did.

We still don't know which ad it was, or how it got through.
