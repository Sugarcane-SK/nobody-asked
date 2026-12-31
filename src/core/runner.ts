// Glues the pure state machine to the outside world through two small ports. The runner owns no
// timers: whoever embeds it calls tick() on an interval (and on DOM mutations). That keeps it
// deterministic under test, including a simulated hard reload (a second runner on the same store).

import {
  DEFAULT_CONFIG,
  freshState,
  leftEpisode,
  letItPlay as letItPlayStep,
  MAX_EPISODE_AGE_MS,
  parseState,
  resetEpisode,
  serializeState,
  step,
  wakeState,
  type Config,
  type Effect,
  type EpisodeState,
  type Sample,
  type StepResult,
} from './state-machine';

/** Everything the engine needs from (and does to) the YouTube page. */
export interface PlayerPort {
  read(now: number): Sample;
  mute(): void;
  /** Undo our own muting only; never touch audio we did not silence. */
  restoreAudio(): void;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  /** Reload the page. null = keep the URL as it is; a number = resume at that many seconds. */
  refresh(resumeSeconds: number | null): void;
}

/** Where state survives a hard reload (sessionStorage in the real extension). */
export interface StatePort {
  load(): string | null;
  /** False where it could not be kept. */
  save(raw: string): boolean | void;
}

export interface RunnerDeps {
  player: PlayerPort;
  store: StatePort;
  config?: Config;
  rand?: () => number;
  now?: () => number;
  /** Called for every effect, before it is carried out (logging, overlay, stats). */
  onEffect?: (effect: Effect) => void;
  /** This page is a copy of a tab that is still open: what it brought along is that one's to finish and to count. */
  copied?: boolean;
  /** Has the user asked to leave the next ad alone (a one-shot the caller owns)? 'ask': see Sample.skip. */
  skipNext?: () => boolean | 'ask';
}

export interface Runner {
  tick(): void;
  letItPlay(): void;
  reset(): void;
  /** Brought back whole by the Back button. Has another page of this tab counted the ad meanwhile, then it starts afresh here. */
  back(): void;
  /** Switched back on: forget what was remembered and leave an ad already on screen alone. */
  wake(): void;
  getState(): EpisodeState;
}

// How old a saved episode may be and still be a reload in progress. It lives with the engine, which
// uses the same bound for what it remembers after a timeout.
export { MAX_EPISODE_AGE_MS };

/** How often a change in playback position alone is written to storage. */
export const POSITION_WRITE_EVERY_MS = 5_000;

/**
 * The state without its fast-moving parts, to tell "something real changed" apart: the playback
 * position, and the video length (on a live stream the length grows as the stream goes on) with
 * the point its growth is measured from.
 */
const signature = (s: EpisodeState): string =>
  serializeState({ ...s, lastGoodTime: 0, lastGoodAt: 0, mainDuration: null, growLen: null, growAt: 0, lenAt: 0, edge: null, edgeHere: false, edgeSaid: null, calmStartTime: null });

/**
 * After a refresh is issued the old document keeps running until the new one commits, and it still
 * shows the ad. Ticks in that window must not act on it, or the episode would be pushed back from
 * 'awaiting' to 'dodging' (and saved that way) just before the page is replaced. If the navigation
 * never happens, ticks resume after this long and the engine simply tries again. Long, because trying again
 * throws away a page that is only slow; shorter where the ad is over and the video already plays.
 */
export const NAVIGATION_GRACE_MS = 60_000;
export const GRACE_NO_AD_MS = 20_000;
/** YouTube's ad marker can blink: one look without it does not mean that the ad is over on the old page, two do. */
const BLINK_MS = 100;

export function createRunner(deps: RunnerDeps): Runner {
  const { player, store } = deps;
  const cfg = deps.config ?? DEFAULT_CONFIG;
  const rand = deps.rand ?? Math.random;
  const now = deps.now ?? Date.now;

  const raw = store.load();
  const stored = parseState(raw, cfg.maxReloads);
  let state: EpisodeState = stored ?? freshState(null);
  /** Sent on the first tick: the listener is not ready for them while this is being made. */
  let first: Effect[] = [];
  // what was saved cannot be read: should it have left the tab muted, nothing else will undo that
  if (raw !== null && stored === null) player.restoreAudio();
  // A restored tab can bring back sessionStorage from long ago. An episode that old is not a
  // reload in progress, it is a leftover: start clean instead of resuming it.
  // Age counts from the latest refresh, not the episode's start: a long fight on a slow connection
  // is still a live episode as long as it keeps refreshing.
  // (One from a time still to come is not: the clock may have been set back while our own refresh was on its way.)
  if (state.phase !== 'idle' && now() - Math.max(state.episodeStart, state.awaitingSince) > MAX_EPISODE_AGE_MS) {
    state = freshState(null);
    // The abandoned episode may have muted the page; nothing else will ever undo that.
    player.restoreAudio();
  }
  // Was this page loaded by the engine's own refresh? Only then does what it remembered describe
  // this page. The engine always saves 'awaiting' before it refreshes (or 'letting-play' with a
  // hold, if "let this one play" was pressed as the refresh went out). 'dodging' with refreshes
  // already done is a slow refresh of ours landing after the old page had started the next try;
  // it keeps its count so the reload ceiling still holds.
  // Anything else is a page the viewer loaded: a reload of their own, the same video opened at a
  // different t=, a restored tab. The position remembered from the page before is not where this
  // page is, and using it would throw them back to it (or make a pre-roll look like a mid-roll, or
  // like a post-roll). Start clean; the position is learned again from this page as it plays. Until
  // then an ad counts as a pre-roll, which reloads the address exactly as it is.
  // What is kept is what stays true of the video whoever loaded the page: its length, and that it
  // is a live stream. The refresh count after a timeout is not kept: a page the viewer loaded ends
  // the streak, like any other new start.
  // And only the first page after it: once that one has shown its video or an ad (`landed`), the next load of the
  // page is the viewer's own, or a copy of the tab.
  const ownRefresh =
    !state.landed &&
    (state.phase === 'awaiting' ||
      (state.phase === 'letting-play' && state.holdForAd) ||
      // or so slow that the old page had covered the ad by then (the limit reached, or the viewer typing): it still counts
      ((state.phase === 'dodging' || state.phase === 'covering') && (state.reloads > 0 || state.gaveUp)));
  // A late refresh landing: the new page is where a refresh has just gone out, whatever the old one was about to do.
  // Left at 'dodging', the first look at it (no ad yet) would end the episode and lose the count.
  if ((state.phase === 'dodging' || state.phase === 'covering') && ownRefresh) state = { ...state, phase: 'awaiting' };
  // The waiting starts here, however long this page took to come.
  if (ownRefresh) state = { ...state, awaitingSince: now() };
  // A stream is only refreshed at its live edge, and that is where the new page starts.
  if (ownRefresh && state.edge !== null) state = { ...state, edge: { time: Math.max(1, state.lastGoodTime), at: now() } };
  let arriving = ownRefresh;
  if (!ownRefresh) {
    if (deps.copied !== true) first = leftEpisode(state, now());
    // An ad the page before had muted (dodging, or covering) is not this page's: give the sound back.
    // The same when the page before ended idle: its wait may have run out on a page with no video
    // yet, where the un-mute could only be put off, and that page is gone. This does nothing unless
    // the tab still carries a mute of ours. (A leftover episode has already asked, just above.)
    if (state.phase !== 'idle' || stored?.phase === 'idle') player.restoreAudio();
    const clean = { ...freshState(state.videoId), mainDuration: state.mainDuration, live: state.live, stuck: state.stuck };
    if (serializeState(clean) !== serializeState(state)) store.save(serializeState(clean));
    state = clean;
  }
  let lastSaved = serializeState(state);
  let lastSignature = signature(state);
  let lastWriteAt = 0;
  let navigatingUntil: number | null = null;
  let goneSince: number | null = null; // on that old page: no ad to be seen since

  function apply(result: StepResult): void {
    state = result.state;
    // Persist BEFORE carrying out effects: a 'refresh' destroys this script, so the next page
    // load must already find the up-to-date state in storage.
    const raw = serializeState(state);
    let kept = true;
    if (raw !== lastSaved) {
      const t = now();
      if (lastWriteAt > t) lastWriteAt = t; // the clock was set back: do not wait for it to catch up
      const sig = signature(state);
      // While a video just plays, only the playback position moves, and it moves on every tick.
      // Writing that seven times a second is pointless: save it now and then, and save everything
      // else (phase, counters, resume target) the moment it changes.
      if (sig !== lastSignature || t - lastWriteAt >= POSITION_WRITE_EVERY_MS) {
        kept = store.save(raw) !== false;
        lastSaved = raw;
        lastSignature = sig;
        lastWriteAt = t;
      }
    }
    // A listener that throws (the toast, the stats) must not stop the effects themselves: the
    // un-mute or refresh still happens, and the first error is handed to the caller afterwards.
    let listenerError: unknown;
    let listenerFailed = false;
    for (const effect of result.effects) {
      try {
        deps.onEffect?.(effect);
      } catch (err) {
        if (!listenerFailed) listenerError = err;
        listenerFailed = true;
      }
      switch (effect.type) {
        case 'mute':
          player.mute();
          break;
        case 'restore-audio':
          player.restoreAudio();
          break;
        case 'nudge-play':
          player.play();
          break;
        case 'pause':
          player.pause();
          break;
        case 'seek':
          player.seek(effect.seconds);
          break;
        case 'refresh':
          if (!kept) {
            // the next page could not know how many there had been: this one doesn't go out, and doesn't count
            state = { ...state, reloads: state.reloads - 1 };
            break;
          }
          navigatingUntil = now() + NAVIGATION_GRACE_MS;
          player.refresh(effect.resumeSeconds);
          break;
        case 'ask-skip':
        case 'announce':
        case 'held':
        case 'covered':
        case 'cleared':
        case 'timed-out':
        case 'gave-up':
        case 'let-it-play':
        case 'ad-ended':
        case 'left':
          break; // informational: consumed by onEffect
      }
    }
    if (listenerFailed) throw listenerError;
  }

  return {
    tick() {
      const t = now();
      if (first.length > 0) {
        const effects = first;
        first = [];
        apply({ state, effects });
      }
      const seen = player.read(t);
      if (navigatingUntil !== null) {
        // the clock was set back: the wait is never longer than the grace itself
        if (navigatingUntil - t > NAVIGATION_GRACE_MS) navigatingUntil = t + NAVIGATION_GRACE_MS;
        // This page is already on its way out, unless the viewer has gone to another video in it meanwhile.
        goneSince = seen.adShowing ? null : Math.min(goneSince ?? t, t);
        const until = goneSince === null || t - goneSince < BLINK_MS ? navigatingUntil : navigatingUntil - NAVIGATION_GRACE_MS + GRACE_NO_AD_MS;
        if (t < until && (seen.videoId === null || seen.videoId === state.videoId)) return;
        navigatingUntil = goneSince = null;
        // The new page never came and the ad ran out on this one: it was over first, not dodged.
        if (!seen.adShowing && state.phase === 'awaiting' && !state.gaveUp && seen.videoId === state.videoId) state = { ...state, phase: 'dodging', refreshAt: t + state.waitMs };
      }
      if (arriving && (seen.adShowing || seen.duration !== null)) {
        arriving = false;
        state = { ...state, landed: true };
      }
      apply(step(state, { ...seen, skip: deps.skipNext?.() ?? false }, cfg, rand));
    },
    letItPlay: () => apply(letItPlayStep(state)),
    reset: () => apply(resetEpisode(state, now())),
    back() {
      if (state.phase === 'idle' || store.load() === lastSaved) return;
      navigatingUntil = null;
      const { state: idle, effects } = resetEpisode(state, now());
      apply({ state: idle, effects: effects.filter((e) => e.type !== 'left') });
    },
    wake() {
      navigatingUntil = null;
      const woken = wakeState(player.read(now()));
      apply({ state: woken, effects: woken.phase === 'covering' ? [{ type: 'mute' }, { type: 'announce', reloads: 0, kind: woken.kind, cover: true }] : [] });
    },
    getState: () => state,
  };
}
