# The numbers so far

Every number here has a source.

## Real ads, in one person's own Chrome

These come from the extension's own log, saved on 26 December 2026.

| When | Version | What happened |
|---|---|---|
| 20 to 26 December | 0.14.2 to 0.15.7, with a wait of 3.5 to 4.3 seconds | 45 ads were logged. It refreshed 41 of them, and **40 went**: 36 before a video, 3 in the middle and 1 at the end. One came back. Another 3 were only covered, and 1 was over at once |
| 18 December | 0.13.6, with no wait | 7 of 7 went, after 7 to 23 refreshes each |
| 12 to 14 December | Up to 0.12 | 4 of 4 went, all before a video. Most other ads in the log from those days were our own pretend ones, so they aren't counted |

**The one that came back** was an ad after the end of a video, on 20 December. By then the page had been scrolled down, so the ad was covered to its end.

An early note of ours says eight out of eight. That was the first night on 0.14.2, before this ad was counted.

## What that tells us

- **It takes about eleven seconds.** That's the middle figure when the 40 are put in order. All but one took between 6 and 17 seconds.
- **One took 102.6 seconds.** We can't prove why. The page waits on purpose while an ad is paused, and back then it also waited while somebody was typing. The owner, whose browser it was, thinks it was probably something like that.
- **Three times it took longer than the ad would have.** Two of those ads were 10 seconds long. The third was the slow one above.
- **It lands in the right place.** In the middle of a video, it was never more than 0.3 seconds off. That's only three ads, though.
- **Before a video, the first refresh hardly ever does it.** It worked once in 36. Another 34 took two, and 1 took three. We don't know why.
- **Waiting seems to help.** With no wait it took 7 to 23 refreshes. With one, it took 1 to 3. Different days and few ads, so take it as a hint.

Many ads can be skipped by hand after 5 seconds. The log doesn't say which. So nothing here shows that this is quicker than pressing Skip.

## Real ads, in a test browser with nobody signed in

| Version | What we saw |
|---|---|
| 0.14.0 | Four ads before videos. Each was muted within a tenth of a second and covered for about 3 to 4 seconds, and all four went |
| 0.14.0 | One ad in the middle of a video. It went after one refresh, and the video came back at the right second |

## This version

**We have no numbers for 0.16.1 to 0.17.1.** They fix mistakes and tidy the pages, and refresh exactly as 0.16.0 did. On 28 December the person who makes this watched one of them dodge real ads, some in the middle of a video. That was in a private window, where nothing is counted, so it isn't in any table here. 0.17.1 itself came out after that.

**0.16.0 met three**, on the evening of 26 December, in the same Chrome as above. All three played before a video, and all three went after two refreshes. The video was back after 10 to 14 seconds. They aren't in the table, and we were still making small fixes that evening, so the 0.16.0 download is a little newer than what they met.

Its tests pass. Earlier that day we tried it with pretend ads:

- **In a real Firefox**, the ad was muted, covered and refreshed away, and the video came back in the right place.
- **In a real Edge**, the ad was covered in full screen, and the page refreshed outside it.

In one of those Firefox runs, YouTube asked the test browser to prove it wasn't a bot. The rest of that run still worked.

## What we haven't measured

- Anybody else's computer.
- A Mac, Linux, Opera or Brave.
- An ordinary Firefox. Our test switches off its rule against videos that start by themselves, so your video may wait for a click after a refresh.
- Live streams.
- More than a couple of ads after the end of a video.
- How it gets on with an ad blocker, or with a screen reader.
