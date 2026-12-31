# The numbers so far

Every number here has a source.

## Real ads, in one person's own Chrome

These come from the extension's own log, saved on 28 December 2026.

| When | Version | What happened |
|---|---|---|
| 20 to 28 December | 0.14.2 to 0.17.1, with a wait of 3.5 to 4.3 seconds | 51 ads were logged. It refreshed 47 of them, and **46 went**: 42 before a video, 3 in the middle and 1 at the end. One came back. Another 3 were only covered, and 1 was over at once |
| 18 December | 0.13.6, with no wait | 7 of 7 went, after 7 to 23 refreshes each |
| 12 to 14 December | Up to 0.12 | 4 of 4 went, all before a video. Most other ads in the log from those days were our own pretend ones, so they aren't counted |

**The one that came back** was an ad after the end of a video, on 20 December. By then the page had been scrolled down, so the ad was covered to its end.

An early note of ours says eight out of eight. That was the first night on 0.14.2, before this ad was counted.

## What that tells us

- **It takes about eleven seconds.** That's the middle figure when the 46 are put in order. All but one took between 6 and 17 seconds.
- **One took 102.6 seconds.** We can't prove why. The page waits on purpose while an ad is paused, and back then it also waited while somebody was typing. The owner, whose browser it was, thinks it was probably something like that.
- **Three times it took longer than the ad would have.** Two of those ads were 10 seconds long. The third was the slow one above.
- **It lands in the right place.** In the middle of a video, it was never more than 0.3 seconds off. That's only three ads, though.
- **Before a video, the first refresh hardly ever does it.** It worked once in 42. Another 40 took two, and 1 took three. We don't know why.
- **Waiting seems to help.** With no wait it took 7 to 23 refreshes. With one, it took 1 to 3. Different days and few ads, so take it as a hint.

Many ads can be skipped by hand after 5 seconds. The log doesn't say which. So nothing here shows that this is quicker than pressing Skip.

## Real ads, in a test browser with nobody signed in

| Version | What we saw |
|---|---|
| 0.14.0 | Four ads before videos. Each was muted within a tenth of a second and covered for about 3 to 4 seconds, and all four went |
| 0.14.0 | One ad in the middle of a video. It went after one refresh, and the video came back at the right second |

## This version

**0.17.4 is new, and hasn't met a real ad in an ordinary browser yet.** 0.17.5 is the same but for a few capitals, 0.17.6 but for how the cover is laid out on small players, and 0.17.7 but for a picture and its caption in the demo. It waits and refreshes as before. What's different is the sound after a refresh, live streams, and how some rare cases are counted.

On 31 December we tried it signed out, in a hidden Edge, on real YouTube pages with a pretend ad. After the refresh the video was silent until it played, and had its sound back within about 0.15 seconds. On a real live stream, a refresh at the live point landed there again. From half an hour behind, the ad was covered and the page stayed where it was. That's one try each.

**0.17.2 and 0.17.3 deal with ads exactly as 0.17.1 did.** The script that runs on the page is the same, so what follows goes for those three.

**0.17.1 has met three real ads**, in the small hours of 28 December, in the same Chrome as above. They're in the table. All three played before a video, and all three went after two refreshes. The ads were 15, 37 and 54 seconds long, and the video was back after 9.5 to 10.3 seconds.

**In the middle of a video, we have no numbers for it.** Its maker watched ads being dodged there earlier that night, on a version just before it. That was in a private window, where nothing is counted, so it isn't in any table here.

**0.16.0 met three as well**, on the evening of 26 December, with the same result. We were still making small fixes that evening, so the 0.16.0 download is a little newer than what they met. We have no numbers for the versions in between. They refresh in exactly the same way.

Before 0.16.0 went out, we tried it with pretend ads:

- **In a real Firefox**, the ad was muted, covered and refreshed away, and the video came back in the right place.
- **In a real Edge**, the ad was covered in full screen, and the page refreshed outside it.

In one of those Firefox runs, YouTube asked the test browser to prove it wasn't a bot. The rest of that run still worked.

## What we haven't measured

- Anybody else's computer.
- A Mac. It has been tested there, in Chrome, but we have no numbers.
- Linux, Opera or Brave.
- An ordinary Firefox. Our test switches off its rule against videos that start by themselves, so your video may wait for a click after a refresh.
- A real ad in a live stream. We've only tried a pretend one, on one stream.
- More than a couple of ads after the end of a video.
- How it gets on with an ad blocker, or with a screen reader.
