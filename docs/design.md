# Design notes

How it looks, how it talks, and why it looks like something you'd find at the bottom of a carrier bag.

## It's a receipt

The joke is that you owe advertisers nothing, and a receipt is the obvious place to say so.

![The receipt picture, with example figures: white paper, a red stub with the number of ads dodged, a black bar reading "Owed to advertisers $0.00", and a barcode](pictures/receipt-now.png)

So every page follows the paper: flat, with thin rules, dotted lines that lead to a figure, and figures that line up. Corners are small. Nothing floats, glows or fades from purple to blue.

A test keeps it that way. It turns down gradients, pill buttons, emoji and hype.

The pictures you can share have rules of their own. The gaps between the parts are equal, and lines start on the same edge. On the two plainer pictures, a line that's too long gets smaller letters, so nothing is squashed. Tests measure that too.

## The mark

A dark tile, a white lowercase "n", and a red full stop. The full stop is the point. An ad was offered, and the answer was no.

An earlier version was a red tile with a capital N. It looked like two much larger companies had had a child.

## Colour

| Colour | Where | Why |
|---|---|---|
| White and near black | Almost everything | It's paper and ink |
| Red | The full stop, the stub, whatever is happening now | One loud thing at a time, and never the button that lets an ad in |
| Deeper red | Filled buttons | White words on the brighter red were too hard to read |
| Green | "All is well" | Always next to words, never on its own |

We check that the text is easy to read on its background, in light and in dark. In both, a box is a little lighter than the page it lies on. It's meant to look like paper on a counter.

The pages arrive light, and you can have them dark, or let them follow your browser. The cover on the video is always dark, because it's sitting on a video.

## Gaps

In Settings, the popup and the welcome page, gaps go up in eights: 8, 16, 24, 32, 40 and 48 pixels. A 4 is allowed for small things that belong together, like a title and the line that explains it, and a 12 inside boxes and cards. Every page of Settings has the same room above it as below it: 32. On the welcome page it's 24 on each side of a section (16 in a low window). A test turns down any gap that isn't a multiple of 4.

## Lettering

Text comes in a short list of sizes: 12, 14, 16, 20, 28 and 48, and 64 for the first line of the welcome page (it shrinks with the window, down to 40). One page used to have ten.

Typewriter letters appear in one place, the receipt picture. We once used them for every figure and small line, and the pages began to read like a computer talking to itself.

## How it talks

Dry, short and mildly unimpressed. It should sound like a friend on the sofa.

| We used to say | Now it says |
|---|---|
| try 1 · refreshing in a moment | It'll refresh in a moment. |
| dodged in 12s · 2 refreshes | Gone in 12 seconds, after two refreshes. |
| queue open · covered until the ad ends | It won't refresh with a queue open. The ad stays hidden until it ends. |
| Could not save that. Try again. | That didn't save. Have another go. |

We check every line against these:

1. Write a sentence that a person would say.
2. Keep every fact.
3. Say what it means for you, then stop.
4. Never make the viewer the joke.

## The jokes

On screen the jokes are called roasts, and a set of them is a pack. There are six: Mildly Unimpressed, No Mercy, Corporate Passive-Aggressive, Very British, All-American and Desi Hinglish. You can write your own too.

The first one is the one you start with. Jokes change as a fight goes on, because the line that works on the first try is unbearable on the ninth. And none comes back until the others in its group have had a turn.

## For people who can't see it, or don't use a mouse

Buttons and switches are real ones, so a keyboard can reach them, and a screen reader ought to know what they are. The cover is announced in words, movement is reduced if your computer asks for that, and "Mute and cover" exists partly for anyone who finds the refreshing too much.

We've tried the keyboard. **We haven't yet tried a real screen reader**, and we'd love to hear from somebody who uses one.
