# How the parts fit together

This one is for people who are about to change the code. Everybody else will have more fun with [the story](story.md).

It covers the engine and the script that runs on YouTube's page. The cover, Settings, the numbers, the log and the popup aren't described here.

AI assistants wrote it in December 2026 and checked it against the code. If the two disagree, believe the code.

In the code, a refresh is called a reload, and a joke is a roast.

The short version: one part decides, one part acts, and only one file knows what YouTube looks like.

## The parts

| Part | Does | Must not |
|---|---|---|
| `src/core/state-machine.ts` | Holds the rules. `step(state, Sample, Config, rand)` returns a new `EpisodeState` and a list of `Effect`s. | Touch the DOM, timers or storage. |
| `src/core/runner.ts` | Carries out effects through `PlayerPort` (the page) and `StatePort` (saved state). On load, decides whether this page is its own refresh. | Own timers. Its embedder calls `tick()`. |
| `src/content/detector.ts` | The only file that knows YouTube's markup: `#movie_player`, the classes `ad-showing` and `ad-interrupting`, the Skip button names. Builds each `Sample`, mutes and un-mutes. | Keep what the viewer types. It checks only "empty or not". |
| `src/content/index.ts` | Wires settings, stats, history, overlay and sound to the runner. Ticks every 150 ms (`TICK_MS`) and when the player's class changes. | Let a failed stats or history write affect watching. |
| `src/background.ts` | Sets the toolbar badge, opens the welcome page on install, and hands one press of "Let the next ad play" to one page (`src/core/skip-desk.ts`). | Remember anything. It recomputes from storage. |

There are two main stores. [Privacy](privacy.md) has the full list of what's kept.

- **Tab `sessionStorage`:** The engine's working state (video id included), the mute note, and when the tab was last in front.
- **Extension storage:** Settings, stats, history, when those two were last cleared, and popup flags. The history records built in `index.ts` carry no id, title or link.

The popup and the page talk through extension storage. There's one exception: a page sends the background script a message to ask whether its ad may have the press of "Let the next ad play". Several windows can want it at the same moment, and storage can't settle that. The locks that tabs share can't either, because a private window doesn't see them (we tried, in Edge).

The manifest asks for `storage` only and runs on `https://www.youtube.com/*`.

## The life of one ad (a mid-roll, default mode)

1. `poll` (the 150 ms timer) or the class observer calls `safeTick`. That calls `coverNow()`, which sets `config.cover` and `config.coverWhy`, and it sets `config.waitChoicesMs` (the roast's reading time from `overlay.prepare`, or the fixed wait). Then it calls `runner.tick()`.
2. `port.read(now)` returns a `Sample` with `adShowing` true.
3. `step` calls `onAd` in phase `idle`. It fixes the video's position (`seekTarget`, else `estimatePosition`) and names the `kind` (`pre`, `mid` or `post`). It checks `streak` against `maxReloads` and the `skip` flag. (If the button was pressed, `skip` is `'ask'` first: the ad is muted, the effect `ask-skip` goes out on each step, and nothing is decided until the background script has said yes or no. After a second without an answer it's a no.) Otherwise the phase becomes `dodging`, with effects `mute` and `announce` and `refreshAt = now + waitMs`.
4. Ticks stay in `dodging` until `refreshAt`. If `typing` is true at any moment until then, the phase becomes `covering` with `why: 'draft'`, and no refresh goes out for that ad. If the ad is paused, or the keyboard is on the cover's button, effect `held` goes out once and the refresh waits. If the ad ends first, the effect is `ad-ended` and the phase is `idle`.
5. When the wait is over, the effect is `refresh` with `resumeSeconds`. The phase becomes `awaiting` and `reloads` goes up by one.
6. `apply` saves the state first, then carries out the refresh. `navigatingUntil` stops ticks on the dying page for `NAVIGATION_GRACE_MS` (60 s; 20 s once the ad is over; at once if the viewer opens another video). If the new page never comes and the ad runs out on this one, the phase goes back to `dodging`, so it's logged as `ad-ended` and not as a dodge. `port.refresh` replaces the address with the one from `buildResumeUrl`.
7. On the new page, `createRunner` loads the saved state through `parseState`. It sees `awaiting` and that no page has shown its video since the refresh (`landed` is false), so `ownRefresh` is true and the episode carries on.
8. `onNoAd` handles `awaiting`:
   - Never played: `nudge-play` after `stalledNudgeMs`.
   - Playing more than a second behind `resumeTarget`: `seek` after `seekFixAfterMs`.
   - Ad back: `dodging` again, same episode, count kept.
   - No playback for `awaitTimeoutMs` (30 s): `timed-out`.
9. Once the video plays ad-free, `calmSince` is set. `index.ts` shows the "checking" box and sets `clearAfterMs` to its reading time.
10. When that time has passed and the position has moved, the effects are `cleared` and `restore-audio`. The phase returns to `idle` through `remembered()`. That keeps the refresh count in `streak` for 60 s (`COUNT_AFTER_DODGE_MS`), marked `dodged`, so the same ad returning isn't counted twice.
11. On `cleared`, `index.ts` calls `overlay.cleared`, `recordCleared` and `addEpisode`, and plays the sound if it's on. The small box says something like "Gone in 12 seconds, after two refreshes."

## States

```mermaid
stateDiagram-v2
    state "letting-play" as letting_play
    [*] --> idle
    idle --> dodging: ad spotted (mute, announce)
    idle --> covering: ad spotted, cover applies
    idle --> letting_play: skip flag, and this page was given the press
    dodging --> awaiting: wait over (refresh)
    dodging --> covering: cover applies by now
    dodging --> idle: ad ended by itself (ad-ended)
    dodging --> letting_play: letItPlay()
    awaiting --> dodging: ad is back
    awaiting --> covering: ad is back, and cover applies or the limit is reached (gave-up)
    awaiting --> letting_play: letItPlay()
    awaiting --> idle: cleared, or timed-out
    covering --> idle: ad ended (covered)
    covering --> letting_play: letItPlay()
    letting_play --> idle: ad over
    letting_play --> dodging: next ad in the same break
```

Not drawn:

- A new video or `resetEpisode` sends any phase to `idle`.
- `wake()` starts in `covering` if an ad is on screen.
- After `letting-play`, the next ad in the same break re-enters as if from `idle`, so it can also land in `covering` or `letting-play`. In `covering`, the rest of the break stays covered.
- "Cover applies" means `cfg.cover` is on, or the video is mostly scrolled out of view, the viewer is typing, a live stream is watched from behind, or the refresh limit is reached. Only the scrolling one ends early: `covering` goes back to `dodging` once the video is in view again. `why` keeps the reason.
- When the ad marker goes while an ad is hidden, `dodging` and `covering` last up to half a second longer, unless what plays has the main video's own length. They can last longer while what plays still has the ad's length.

## What survives a reload, and why

The content script restarts on every hard reload, so the state must be read back from storage.

- **Kept** (`sessionStorage`, key `nobody-asked:run:v1`): `videoId`, `phase`, `kind`, `reloads`, `episodeStart`, `lastGoodTime`, `seen`, `mainDuration`, `live`, `resumeTarget`, `refreshAt`, `awaitingSince`, `adSeconds`, `holdForAd`, `unsettled`, `gaveUp`, `finishAt`, `landed`, `quiet`, `again`, `waitMs`, `backAt`, `streak`.
- **Reset by `parseState`:** Everything that describes what was just observed (`calmSince`, `stalledSince`, `sawPlaying`, `arrived`, `seekTarget`, the `stale*` and `grow*` fields, `held`, `why`, `from`). The code calls these meaningless across a reload.
- **Trusted only after our own refresh:** Phase `awaiting`, `letting-play` with `holdForAd`, `dodging` or `covering` with `reloads > 0` (or with `gaveUp`), and only while `landed` is false. On any other page the runner starts clean and keeps only the video id, its length and `live`. A stale position could throw the viewer back.
- **Dropped by age:** An episode older than `MAX_EPISODE_AGE_MS` (10 minutes since its latest refresh) is dropped and the audio is restored.
- **Checked for range:** `reloads` must be a whole number from 0 to 40 (or `maxReloads`, if that is higher), because the page can write to this storage too. A count above the limit is treated as having reached it.
- **The mute note** (`MUTE_KEY`): the viewer's own mute state before we muted. The page that finds the ad gone is not the page that muted, so the note must cross the reload. It lasts 60 minutes.

## Why it's built this way

1. **The engine is a pure function.** That way the whole loop can be tested without a browser. The alternative was rules mixed up with page calls and timers.
2. **At the refresh limit, the ad is covered, not played.** `maxReloads` is a "sanity ceiling". Until 0.14.3 we let the ad play at that point, for fear of covering the real video by mistake. The button on the cover answers that.
3. **Ads are detected by class names.** We tried `player.getAdState()`, and it returned -1 during a real ad.
4. **Working state lives in the tab, not in extension storage.** This keeps the video id out of extension storage.
5. **The added `t=` stays in the address.** We tried removing it, and on real YouTube a manual reload then started the video from the beginning.

## Where it's weakest

- **YouTube's markup.** If the class names change, ads aren't detected and nothing is logged.
- **The page shares the tab's storage.** It can read the working notes and change them. A page that rewrote `reloads` to 0 would pass the range check.
- **Known gaps left open:**
  - The `t=` in the address can be up to a minute behind the video.
  - In Shorts an ad can only be covered, and we've never seen a real one there.
  - In a live stream watched from behind, an ad is only covered. Whether it's a stream at all is read from YouTube's own markup, so a renamed class would hide that too.
- **The evidence is thin.** All the numbers come from one person. The real-page check uses a pretend ad. The reviewers so far were AI models.

## What this taught us

- Save state before the action that destroys the page, and decide on load whether that state is yours.
- Keep everything that knows YouTube's page in one file, and keep the rules out of it.
- Try it in a real browser. That's how we found a gap of 36 milliseconds in the miniplayer.

