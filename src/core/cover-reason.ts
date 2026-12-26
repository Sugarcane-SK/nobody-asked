// Why an ad is only covered, not refreshed away. One word for the log, a few for the viewer. Nothing about the video.

/** Each finishes "It won't refresh ...", on the cover. */
export const COVER_WORDS = {
  mode: 'in this mode', // chosen by the viewer, so the cover does not give it as a reason
  'full-screen': 'in full screen',
  scrolled: 'with the page scrolled down',
  queue: 'with a queue open',
  shuffled: 'in a shuffled playlist',
  draft: "while something's half written",
  'small-window': 'with picture in picture on',
  'other-player': 'outside a video page',
  live: "while you catch up on a live stream",
  'no-storage': "while it can't keep its place",
  'switched-on': 'for an ad that was already playing',
  limit: 'any more for this one',
} as const;

export type CoverReason = keyof typeof COVER_WORDS;

/** Why an ad was only covered, after "because". */
export const BECAUSE: Record<Exclude<CoverReason, 'mode'>, string> = {
  'full-screen': 'you were in full screen',
  scrolled: 'the page was scrolled down',
  queue: 'you had a queue open',
  shuffled: 'the playlist was on shuffle',
  draft: 'you had something half written',
  'small-window': 'picture in picture was on',
  'other-player': "it wasn't on a video page",
  live: 'you were catching up on a live stream',
  'no-storage': "it couldn't keep its place",
  'switched-on': 'the ad was already playing',
  limit: 'it had used up its refreshes',
};
