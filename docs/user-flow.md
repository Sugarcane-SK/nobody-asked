# The flow, screen by screen

What you see from the moment you install it, and what it decides along the way.

## From an ad to your video

```mermaid
flowchart TD
    A[You're watching a video] --> B{An ad starts}
    B --> C[Muted and covered, with one dry line]
    C --> D{Would a refresh cost you something?}
    D -- Yes --> E[It stays muted and covered until it ends]
    D -- No --> F[It waits 3 to 5 seconds, so you can read the line]
    F --> G{Did you press Let this one play?}
    G -- Yes --> H[The ad plays, with sound]
    G -- No --> I[The page refreshes]
    I --> J{Is the ad still there?}
    J -- Yes, and fewer than 40 refreshes --> C
    J -- Yes, after 40 refreshes --> E
    J -- No --> K[Your video carries on where it was]
    E --> K
    H --> K
```

A refresh would cost you something when:

- You're in full screen.
- You've scrolled down to the comments. The ad is refreshed after all if you scroll back up.
- You're typing something, or you've left a comment half written.
- You have a queue, or a shuffled playlist.
- The video is in the miniplayer, or in picture in picture. In picture in picture the ad is only muted, because nothing can be drawn on top.
- You've paused or gone back in a live stream, and you're more than a minute behind.
- You're watching a stream on the channel's own page.

The cover says why. For example: "It won't refresh with a queue open. The ad stays hidden until it ends."

If you've paused the ad, or the keyboard is on "Let this one play", it waits until you're done.

## Before the first ad

| Screen | What you see | What it's there for |
|---|---|---|
| Welcome page | A short hello and a button, "Play the demo". Three steps under it light up as they happen | You see the cover once, on a pretend video, so the first real one is no surprise |
| Toolbar icon | A small badge that says ON | It's running, and you didn't have to ask |

The first test version had neither. You installed it and nothing happened, possibly for several videos. That was the worst part of it.

## During an ad

| Moment | On the video | What you can do |
|---|---|---|
| The ad is spotted | A dark cover, one line in large letters, and "It'll refresh in a moment." | Read it, or press "Let this one play" |
| The page has refreshed | A small box for 3 to 4 seconds: "That's one refresh. Let's see if it worked." | Nothing. The video is playing |
| The ad is gone | "Gone in 12 seconds, after two refreshes." | Carry on |
| The ad came back | The cover again, with another line and "Second go." | The same as before |
| It's only covered | The line stays, with the reason under it | Press YouTube's Skip button when it appears. The cover makes room for it |

## The toolbar popup

It answers one question, "is it working?", in one sentence. "It's on, with nothing to dodge." or "It's dodging an ad. Second go."

The main switch is at the top. Under it is a single slip, set out like a receipt: that sentence, then your numbers, then "Let the next ad play". Press that and it says "One ad gets in", and until when. It runs out after 30 minutes if no ad comes. The choice of jokes is below the slip.

The first time, a red button offers you the demo. While there's an ad, "Let this one play" is a plain one, because letting it in isn't what you came for. If you've only ever covered ads, your number is the ads you covered. Over a private window it tells you nothing about the ads there.

## Settings

It shows one page at a time, and the menu at the side takes you between them.

| Page | What's in it |
|---|---|
| What It Does | The main switch, and the choice between "Refresh" and "Mute and cover". Next come the settings that only matter if it refreshes: full screen, how long to wait and when to give up. With "Mute and cover" on, they're put away. Light or dark, a chirp and private windows are at the end |
| Stats & Sharing | The receipt picture (called "Your Card" there), to copy, share or download. Below that, you choose what goes on it and where to post it, and then come your numbers. Before the first dodge there is a sample receipt, except in "Mute and cover" |
| Roasts | This is what the jokes are called there. Six packs of them, and one row that opens an editor for writing your own, or for loading a pack from a file. "Save pack" and "Preview a line" stay in view while you write |
| Dodge History | Your last 100 ads, told as a diary with a box for each day, or drawn as a chart. No titles, no links |
| About & Privacy | What it knows about you, what to expect, "Report a problem", and a button that opens the page to post it on |

## Why it works this way

1. **Say what is happening, and why.** A cover without a reason looks like a fault.
2. **Always leave a way out.** "Let this one play" is on every cover. Now and then an ad has a good dog in it.
3. **When in doubt, don't refresh.** An ad you can't see or hear is a nuisance. A lost comment is much worse.
