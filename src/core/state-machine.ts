// The dodge engine as a pure function. No DOM, no timers, no storage: every input arrives as a
// Sample, every output is a new state plus a list of effects for the caller to carry out.
// That makes the whole "ad appears -> mute -> refresh -> resume -> repeat" loop unit-testable.

import type { CoverReason } from './cover-reason';

export type Phase =
  | 'idle' // watching normally
  | 'dodging' // ad spotted and muted; the refresh goes out after the chosen wait
  | 'awaiting' // refreshed; waiting to see whether the ad is gone
  | 'letting-play' // the viewer said: let this ad play
  | 'covering'; // "mute and cover" mode, or past the refresh limit: the ad is muted and hidden until it ends by itself; no refresh

/** 'pre' = the ad came before the video started; 'mid' = it interrupted playback; 'post' = it came as the video ended. */
export type AdKind = 'pre' | 'mid' | 'post';

export interface Config {
  /** Ad-free playback needed after a refresh to call the episode cleared. */
  clearAfterMs: number;
  /** After a refresh, give up waiting if the video never plays (no ad, no playback). */
  awaitTimeoutMs: number;
  /** Not playing and no ad for this long after a refresh: nudge the player to play. */
  stalledNudgeMs: number;
  /**
   * Playing, but more than a second behind where we asked it to resume (YouTube applying its own
   * stale saved position, say): after this long, seek forward to the right spot ourselves.
   */
  seekFixAfterMs: number;
  /**
   * Waits to choose from before refreshing, one for each try. [0] = none. The
   * product sets this from the "Wait before refreshing" setting.
   */
  waitChoicesMs: readonly number[];
  /**
   * Sanity ceiling, not a product limit: if a false ad detection ever caused a runaway loop,
   * stop and cover the ad to its end instead of reloading forever.
   */
  maxReloads: number;
  /**
   * An ad that starts this close to the end of the video is a post-roll. It is refreshed away like any
   * other (owner, 2026-12-19), landing POST_REPLAY_SEC before the end so the viewer stays at the end.
   */
  postRollWindowSec: number;
  /**
   * "Let this one play" was pressed just as a refresh went out: after this much ad-free playback on
   * the new page, take it that the ad is not coming back.
   */
  letPlayWaitMs: number;
  /**
   * "Mute and cover" mode: never refresh. An ad is muted and covered until it ends by itself.
   * Read on every step, so it can change in the middle of an ad: switched on, a refresh that was
   * about to happen does not; switched off, an ad already being covered is seen out as it is.
   */
  cover: boolean;
  /** Why, where it is not the mode the viewer chose. */
  coverWhy?: CoverReason | null;
  /** The keyboard is on the cover's own button: the page must not refresh under it. */
  hold?: boolean;
}

export const DEFAULT_CONFIG: Config = {
  clearAfterMs: 8000,
  awaitTimeoutMs: 30000,
  stalledNudgeMs: 3000,
  seekFixAfterMs: 1500,
  // The only pause before a refresh is the chosen wait (waitChoicesMs); maxReloads is what stops a
  // runaway loop. (The old jitter and backoff settings were all zero and were removed on 2026-12-18.)
  waitChoicesMs: [0],
  maxReloads: 40,
  postRollWindowSec: 5,
  letPlayWaitMs: 8000,
  cover: false,
};

/** After refreshing an ad at the end of the video: how much of the end is played again. */
const POST_REPLAY_SEC = 3;
/** The id a visible player has where the address names no video: the miniplayer, or a channel's live page. */
export const MINIPLAYER_ID = 'miniplayer';
/** How long the ad marker must be gone before the ad is taken to be over, where the length cannot tell. */
const MARKER_OFF_MS = 500;
/** Back at the end after a refresh: the longest the video is held still while the page finishes loading. */
const HOLD_MAX_MS = 10_000;
/** A stream watched from further behind than this is covered, not refreshed: a refresh lands at the live edge. */
const LIVE_BEHIND_SEC = 60;
/** A tab in the background is looked at about once a second. (Further apart, too much can have happened between two looks to say what was what.) */
const SLOW_LOOK_MS = 2500;
/** How long YouTube's mark of a stream has to be there, or gone, to be believed. */
const MARK_LASTS_MS = 1000;
/** By how much its "live" badge can lag behind what the viewer does (5 s was not enough once, seen 2026-12-31). */
const BADGE_LATE_MS = 15_000;
/** A stream whose length has stood still this long while it plays is over: an ordinary video with an end. */
const STREAM_OVER_MS = 60_000;
/** An ad this near the place of the one just dodged is that same ad, back again. */
const SAME_PLACE_SEC = 30;
/** After moving to another video the old ad plays on under the new address for about a second (seen 2026-12-20). */
const OLD_AD_MS = 3000;
/** No tab is looked at less often than once a minute while it runs, so a longer gap is a computer that slept. */
const ASLEEP_AFTER_MS = 90_000;
/** An ad has to have played this far for a stop to be the viewer's pause: a browser stops a muted one that starts in a background tab (seen 2026-12-24). */
const AD_RAN_SEC = 0.5;
/** This close to the end counts as ended. */
const AT_END_SEC = 0.5;

/** The longest wait ever accepted from stored state. */
const MAX_WAIT_MS = 5000;

export interface EpisodeState {
  /** The wait before the next refresh, chosen at each try. */
  waitMs: number;
  /** This ad came back after a "dodged": it was already counted as dodged once. */
  again: boolean;
  /** Then: what it had cost by that time, and what was credited for it. */
  earlier: Earlier | null;
  /** Watch-page video id, or null when not on a watch page. */
  videoId: string | null;
  phase: Phase;
  kind: AdKind;
  /** Refreshes performed so far in the current episode (an episode = one ad, however many tries). */
  reloads: number;
  episodeStart: number;
  /**
   * Last position (seconds) of the MAIN video seen while no ad was on screen. YouTube reuses the
   * same <video> element for ads, so currentTime during an ad is the ad's own time.
   */
  lastGoodTime: number;
  /** This video has been seen past its first second: an ad at the start is then the viewer's own replay. */
  seen: boolean;
  /** Wall-clock time (ms) of that sample, and whether the video was playing then. */
  lastGoodAt: number;
  lastGoodPlaying: boolean;
  /** Playback speed at that sample (1 = normal), used to estimate the position after a gap. */
  lastGoodRate: number;
  /**
   * Where the viewer has just seeked to, while no settled sample of that place has been seen yet.
   * If an ad shows first, this is where the main video is. Never saved: it describes this page only.
   */
  seekTarget: number | null;
  /**
   * Length of the MAIN video, learned only while no ad is on screen (during an ad the shared
   * <video> element reports the ad's length instead). null = not known (live streams, not loaded).
   */
  mainDuration: number | null;
  /**
   * This video's length has been seen to grow in step with the clock: it is a live stream, and its
   * "end" is not an end. Learned from samples only, kept for as long as the video id stays the same.
   */
  live: boolean;
  /** The length, and the time it was read, that growth is measured from. null = nothing to measure from. */
  growLen: number | null;
  growAt: number;
  /** Where the latest refresh told the video to resume. null = "left the URL as it was". */
  resumeTarget: number | null;
  refreshAt: number;
  awaitingSince: number;
  calmSince: number | null;
  calmStartTime: number | null;
  stalledSince: number | null;
  /** Length of the first ad of this episode (the one we avoided watching), when measurable. */
  adSeconds: number | null;
  /**
   * The video has been seen playing since the latest refresh. After that, "not playing" means the
   * user paused it, so we must not nudge it back into playing. Reset on every refresh and reload.
   */
  sawPlaying: boolean;
  /**
   * After a refresh, playback has been seen at (or past) the resume point. From then on the
   * resume worked: a later rewind is the user's own and must not be undone, and a pause is not a
   * failure. Reset on every refresh and reload.
   */
  arrived: boolean;
  /** When that was, since the last refresh: how long the viewer waited for the video. */
  backAt: number | null;
  /** The position and length of the video just left: samples that still match them are ignored. */
  staleTime: number | null;
  staleDuration: number | null;
  /** When that position was read: a stream's length may have grown since, but only by that much. */
  staleAt: number;
  /** Asked to let the ad play while we had not yet seen whether it is back after a refresh. */
  holdForAd: boolean;
  /** The last refresh timed out before the video was back: a position near zero is the page's, not the viewer's. */
  unsettled: boolean;
  /** The ad marker has been gone since then, with something still playing that is not known to be this video. */
  offSince: number | null;
  /** In the miniplayer: the video it was opened from, as long as that is the one in it. Never kept across a reload. */
  from: string | null;
  /** The refresh limit was reached: what is left of this break is covered, and no longer refreshed or logged. */
  gaveUp: boolean;
  /** The refresh is due but is being held back for the viewer (see the 'held' effect). Never kept across a reload. */
  held: boolean;
  /** ...because they paused it, and not because of the keyboard. */
  heldPaused: boolean;
  /** Why the ad was last covered instead of refreshed. Never kept across a reload. */
  why: CoverReason | null;
  /** After refreshing an ad at the end: where the video had got to. It goes on from there, so the end does not play twice. */
  finishAt: number | null;
  /** When the video was first seen back with that still to do. */
  finishSince: number | null;
  /** The page of the latest refresh has shown its video or an ad: what is loaded after that, the viewer loaded. */
  landed: boolean;
  /** Length of the ad on screen now or last (`adSeconds` is the episode's first). */
  adLen: number | null;
  /** Muted for an ad in a tab nobody has opened, with no episode to give the sound back at its end. */
  quiet: boolean;
  /** Idle, with an ad muted that is being asked about (`ask-skip`): hidden like any other, only not decided yet. */
  asking: boolean;
  /** The ad on screen has been seen playing on this page: paused after that, the viewer paused it. */
  adRan: boolean;
  /** The ad on screen is as long as the video, so a length cannot tell the two apart. (At the video's own place it is the video.) */
  twin: boolean;
  /** "Let this one play": the time jumped back at this moment, which may be the next ad of the break. */
  jumpAt: number | null;
  /** Where the live edge of a stream was, and when that was: it moves on with the clock. null = the page has not said. */
  edge: { time: number; at: number } | null;
  /** That was read on this page. Every page counts a stream's time from anew, so one from the page before says no more than "live". */
  edgeHere: boolean;
  /** When a stream's length last changed, or was last not to be seen changing (paused, or an ad on). */
  lenAt: number;
  /** A length under the ad marker that may still be the video's own: not taken for the ad's until it has lasted. */
  doubt: { len: number; until: number } | null;
  /** YouTube's mark of a live stream has come, or gone, since then. Believed once it stays so for a second. */
  markSince: number | null;
  /** The badge has said "live" since then, without a break, while the clock says that it is not. */
  edgeSaid: number | null;
  /** What plays has not looked like this video since then: an ad may be on with its marker still to come. */
  oddSince: number | null;
  /** The new page had started somewhere else than at the beginning, and was sent back there. Once is enough. */
  sentBack: boolean;
  /** Limits reached one after the other with no video in between. Kept from one video to the next. */
  stuck: number;
  /** When the engine last looked. Never kept across a reload. */
  lookedAt: number;
  /** The ad of the video just left, still on screen: no ad of the new one. `hidden`: muted and covered until it goes. */
  oldAd: { len: number; until: number; hidden: boolean } | null;
  /**
   * Refreshes already spent on this video's ad in episodes that ended in a timeout, and when. An ad
   * that shows again on the same page within MAX_EPISODE_AGE_MS carries on from this count, so slow
   * reloads cannot outrun maxReloads. `reloads` itself still counts one episode only. Giving up
   * ends it, and so does a page the viewer loaded (the runner starts clean there).
   */
  streak: Streak | null;
}

/** The rounds of an ad that came back after a "dodged". */
export interface Earlier {
  /** Refreshes spent on it before. */
  reloads: number;
  /** The seconds its dodge was credited with, and when that was. */
  seconds: number | null;
  at: number;
}

export interface Streak {
  reloads: number;
  at: number;
  /** For a dodged one: see EpisodeState.earlier. */
  ad?: Earlier;
  /** Remembered from a "dodged" (not a timeout): an ad that comes back now is that same ad, already counted. */
  dodged?: boolean;
  /** Which ad it was. One at another place in the video, or at its end, is another ad. */
  kind?: AdKind;
  pos?: number;
}

/**
 * How long something remembered about an ad stays usable: a saved episode (the runner), and the
 * refresh count after a timeout.
 * Generous: even 40 slow refreshes finish well inside this.
 */
export const MAX_EPISODE_AGE_MS = 10 * 60_000;

/**
 * How long ad-free playback must last before the refresh count remembered from the last ad is dropped. A fixed 8 s,
 * not the check (clearAfterMs), which the page script can shorten to follow the "checking" roast.
 */
const STREAK_CLEAR_MS = 8000;

/** How long the refresh count is kept after a "dodged" (after a timeout it is kept for MAX_EPISODE_AGE_MS). */
const COUNT_AFTER_DODGE_MS = 60_000;

/** One observation of the page. */
export interface Sample {
  now: number;
  videoId: string | null;
  adShowing: boolean;
  /** video.currentTime (the ad's time while an ad is showing). */
  time: number;
  seeking: boolean;
  /** Not paused, not seeking, and time > 0. */
  playing: boolean;
  /**
   * Length in seconds of the ad on screen, read from the shared <video> element's duration;
   * null when no ad is showing or the length is not known yet.
   */
  adDuration: number | null;
  /** video.duration while NO ad is showing (the main video's length); null otherwise or if unknown. */
  duration: number | null;
  /**
   * The user asked (in the toolbar popup) to leave the NEXT ad alone. The runner fills this in from
   * a stored flag; the engine consumes it by letting the next freshly spotted ad play.
   * 'ask': pressed, but another window may have an ad on too. An ad is then muted and asked for (`ask-skip`), and
   * nothing is decided until this is true or false.
   */
  skip?: boolean | 'ask';
  /**
   * The viewer is typing in a text field that has text in it. An ad met while true is covered to its end,
   * not refreshed, whatever the box is for (owner, 2026-12-26).
   */
  typing?: boolean;
  /** The video is mostly scrolled out of view: a refresh would send the page back to the top, so the ad is covered for as long as that lasts (owner, 2026-12-22 and 24). */
  scrolled?: boolean;
  /** The tab is in the background and its video has no length yet: browsers load nothing before the tab is first opened. */
  asleep?: boolean;
  /** YouTube's page has finished loading. Until then a video that reaches its end starts again from 0:00 (seen 2026-12-20). */
  ready?: boolean;
  /** YouTube's own word that this is a live stream, and whether what is on screen is live. (The second lags behind a jump by some seconds.) */
  stream?: 'edge' | 'behind';
  /** Paused, and not because it has run out. */
  paused?: boolean;
  /** An ad that shows and hasn't begun: still at 0:00, and waiting for somebody to press play. */
  unstarted?: boolean;
  /** The viewer has just used the mouse or a key: a jump now is theirs, not the page's. */
  touched?: boolean;
  /**
   * video.playbackRate while no ad is showing. Optional: absent, not finite, or outside 0.25..4
   * counts as 1 (normal speed).
   */
  rate?: number;
}

export type Effect =
  | { type: 'mute' }
  | { type: 'restore-audio' }
  /** May this ad have the press of "let the next ad play"? Sent on every step until `skip` says so. */
  | { type: 'ask-skip' }
  /** An ad was just spotted. `reloads` = refreshes already done, so the upcoming try is reloads + 1. */
  | { type: 'announce'; reloads: number; kind: AdKind; cover?: boolean }
  /** The refresh is due but the viewer has paused the ad, or has the keyboard on the cover's button: it waits until they go on. Sent once for each reason. */
  | { type: 'held'; paused: boolean }
  /** Reload the page. resumeSeconds null = keep the URL as it is (pre-roll: nothing to resume). */
  | { type: 'refresh'; resumeSeconds: number | null; reloads: number }
  | { type: 'nudge-play' }
  | { type: 'pause' }
  /** Playback resumed behind the target: jump to `seconds`. */
  | { type: 'seek'; seconds: number }
  | {
      type: 'cleared';
      /** The same ad as the "dodged" just before it: not a second ad. */
      again?: boolean;
      earlier?: Earlier;
      reloads: number;
      kind: AdKind;
      durationMs: number;
      /** Where playback actually resumed minus where we asked it to. null when not applicable. */
      /** From spotting the ad to the video playing without it again (before the checking period). */
      backMs?: number;
      /** The wait before its last refresh. */
      waitMs?: number;
      resumeDeltaSec: number | null;
      /** Seconds of ad we did not have to sit through (first ad of the episode), if measured. */
      adSeconds: number | null;
    }
  | { type: 'timed-out'; again?: boolean; earlier?: Earlier; reloads: number; kind: AdKind; durationMs: number; adSeconds: number | null }
  /** `total`: with the refreshes of earlier tries at the same ad, which are in the log already. */
  | { type: 'gave-up'; again?: boolean; earlier?: Earlier; reloads: number; total: number; kind: AdKind; durationMs: number; adSeconds: number | null }
  /** The user pressed "let it play" in the middle of an episode. */
  | { type: 'let-it-play'; reloads: number; kind: AdKind; adSeconds: number | null; skipped?: boolean; covered?: boolean; again?: boolean; earlier?: Earlier }
  /**
   * "Mute and cover" mode: the ad ran to its end, silent and hidden. It was not avoided, so this is
   * never counted as a dodge. `reloads` is non-zero only if the mode was switched mid-episode.
   */
  | { type: 'covered'; again?: boolean; earlier?: Earlier; reloads: number; kind: AdKind; durationMs: number; adSeconds: number | null }
  /** The viewer went to another video or page, reloaded, or switched the extension off, with refreshes already spent. */
  | { type: 'left'; again?: boolean; earlier?: Earlier; reloads: number; kind: AdKind; durationMs: number; adSeconds: number | null; waitMs?: number }
  /** The ad finished or was skipped by itself before (another) refresh was needed. */
  | { type: 'ad-ended'; again?: boolean; earlier?: Earlier; reloads: number; kind: AdKind; durationMs: number; adSeconds: number | null };

export interface StepResult {
  state: EpisodeState;
  effects: Effect[];
}

export function freshState(videoId: string | null): EpisodeState {
  return {
    videoId,
    phase: 'idle',
    kind: 'pre',
    reloads: 0,
    waitMs: 0,
    again: false,
    earlier: null,
    episodeStart: 0,
    lastGoodTime: 0,
    seen: false,
    lastGoodAt: 0,
    lastGoodPlaying: false,
    lastGoodRate: 1,
    seekTarget: null,
    mainDuration: null,
    live: false,
    growLen: null,
    growAt: 0,
    resumeTarget: null,
    refreshAt: 0,
    awaitingSince: 0,
    calmSince: null,
    calmStartTime: null,
    stalledSince: null,
    adSeconds: null,
    sawPlaying: false,
    arrived: false,
    backAt: null,
    staleTime: null,
    staleDuration: null,
    staleAt: 0,
    holdForAd: false,
    unsettled: false,
    offSince: null,
    from: null,
    gaveUp: false,
    held: false,
    heldPaused: false,
    why: null,
    finishAt: null,
    finishSince: null,
    landed: false,
    adLen: null,
    quiet: false,
    asking: false,
    adRan: false,
    twin: false,
    jumpAt: null,
    edge: null,
    edgeHere: false,
    lenAt: 0,
    doubt: null,
    markSince: null,
    edgeSaid: null,
    oddSince: null,
    sentBack: false,
    stuck: 0,
    lookedAt: 0,
    oldAd: null,
    streak: null,
  };
}

/** How far behind the live edge a place in a stream is, in seconds. null where only its length can say. */
const behindEdge = ({ edge }: EpisodeState, at: number, now: number): number | null => (edge === null ? null : edge.time + (now - edge.at) / 1000 - at);

/** What a result says about an ad that had been dodged before. */
const before = ({ again, earlier }: Pick<EpisodeState, 'again' | 'earlier'>): { again: true | undefined; earlier?: Earlier } => ({ again: again || undefined, ...(again && earlier !== null ? { earlier } : {}) });

/**
 * Idle again, but remembering the refreshes this ad has cost. If it comes back (after a timeout, or after a check that
 * was too short), it carries on counting towards the limit instead of starting from nothing.
 */
function remembered(state: EpisodeState, now: number, cfg: Config, lasts = MAX_EPISODE_AGE_MS, dodged = false): EpisodeState {
  const spent = Math.min(state.reloads + (state.streak?.reloads ?? 0), Math.max(MOST_RELOADS, cfg.maxReloads));
  // `at` is when it expires from, so a shorter life is a count remembered as if from earlier
  // once dodged, still the same ad: a timeout of its return keeps the mark (but not one of another ad, met since)
  const mark = dodged || state.again;
  const was = state.earlier;
  const ad: Earlier = { reloads: (was?.reloads ?? 0) + state.reloads, seconds: was === null ? state.adSeconds : was.seconds, at: was?.at ?? now };
  return { ...toIdle(state), streak: { reloads: spent, at: now - (MAX_EPISODE_AGE_MS - lasts), ...(mark ? { dodged: true, ad } : {}), kind: state.kind, pos: state.resumeTarget ?? state.lastGoodTime } };
}

function toIdle(state: EpisodeState): EpisodeState {
  return {
    ...state,
    phase: 'idle',
    reloads: 0,
    episodeStart: 0,
    resumeTarget: null,
    refreshAt: 0,
    awaitingSince: 0,
    calmSince: null,
    calmStartTime: null,
    stalledSince: null,
    adSeconds: null,
    sawPlaying: false,
    arrived: false,
    backAt: null,
    holdForAd: false,
    offSince: null,
    gaveUp: false,
    held: false,
    heldPaused: false,
    again: false,
    earlier: null,
    sentBack: false,
    jumpAt: null,
    adRan: false,
    streak: null,
  };
}

/** What is logged when an episode is cut short by the viewer. Nothing, where nothing was spent on it. */
function leaving(state: EpisodeState, now: number): Effect[] {
  if (state.reloads === 0 || state.gaveUp || !(['awaiting', 'dodging', 'covering'].includes(state.phase) || state.holdForAd)) return [];
  return [{ type: 'left', ...before(state), reloads: state.reloads, kind: state.kind, durationMs: Math.max(0, now - state.episodeStart), adSeconds: state.adSeconds, waitMs: state.waitMs }];
}
export { leaving as leftEpisode };

/** The result of an episode whose ad is gone. */
function cleared(state: EpisodeState, now: number, resumeDeltaSec: number | null): Effect {
  return {
    type: 'cleared',
    ...before(state),
    reloads: state.reloads,
    kind: state.kind,
    durationMs: now - state.episodeStart,
    waitMs: state.waitMs,
    ...(state.backAt === null ? {} : { backMs: state.backAt - state.episodeStart }),
    resumeDeltaSec,
    adSeconds: state.adSeconds,
  };
}

const timedOut = (state: EpisodeState, now: number): Effect => ({ type: 'timed-out', ...before(state), reloads: state.reloads, kind: state.kind, durationMs: now - state.episodeStart, adSeconds: state.adSeconds });

const letPlay = (state: EpisodeState, adSeconds: number | null, covered = false): Effect => ({ type: 'let-it-play', reloads: state.reloads, kind: state.kind, adSeconds, ...(covered ? { covered: true } : {}), ...before(state) });

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** A gap between samples longer than this means the page was not being watched closely. */
const EXTRAPOLATE_AFTER_SEC = 2;
/** Never assume more playback than this happened unseen (a sleeping laptop is not playback). */
const MAX_EXTRAPOLATION_SEC = 120;

/**
 * Where the main video most likely is right now. A tab in the background is sampled only every
 * second or so (every minute after a while), so when an ad finally shows up, the last good sample
 * can be far behind. If the video was playing at that sample, assume it kept playing at the speed
 * it had then until now (never past the end). The cap makes this err on the early side, which only
 * replays a little. It can still overshoot if playback stalled or was paused unseen.
 */
function estimatePosition(state: EpisodeState, now: number): number {
  if (!state.lastGoodPlaying || state.lastGoodAt <= 0) return state.lastGoodTime;
  const gap = (now - state.lastGoodAt) / 1000;
  if (gap <= EXTRAPOLATE_AFTER_SEC) return state.lastGoodTime;
  // longer than any tab goes unsampled while it plays: a sleeping computer. Replaying a little beats skipping.
  if (gap > MAX_EXTRAPOLATION_SEC) return state.lastGoodTime;
  const unseen = gap;
  // the cap holds in video seconds too: at double speed a pause that was not seen must not be able
  // to throw the viewer further ahead than at normal speed
  const t = state.lastGoodTime + Math.min(unseen * state.lastGoodRate, MAX_EXTRAPOLATION_SEC);
  if (state.mainDuration === null) return t;
  // a stream's length was read at the last sample too, and has grown by the unseen time since
  return Math.min(t, state.live ? state.mainDuration + unseen : state.mainDuration);
}

/** The playback speed a sample reports, or 1 when it reports none or nonsense. */
function rateOf(s: Sample): number {
  const r = s.rate;
  return typeof r === 'number' && Number.isFinite(r) && r >= 0.25 && r <= 4 ? r : 1;
}

/**
 * The computer's clock can be set back (a time sync, a manual correction). Every wait in the
 * engine is "now minus a stored time", which would then be negative and never run out. One rule:
 * a stored time later than now is taken as now, so the wait starts again from this sample. The
 * refresh deadline is the one time that is meant to lie ahead, by no more than the longest pause.
 */
function notLaterThanNow(state: EpisodeState, now: number): EpisodeState {
  const cap = (t: number): number => (t > now ? now : t);
  const capOrNull = (t: number | null): number | null => (t !== null && t > now ? now : t);
  const next: EpisodeState = {
    ...state,
    episodeStart: cap(state.episodeStart),
    lastGoodAt: cap(state.lastGoodAt),
    growAt: cap(state.growAt),
    staleAt: cap(state.staleAt),
    awaitingSince: cap(state.awaitingSince),
    calmSince: capOrNull(state.calmSince),
    backAt: capOrNull(state.backAt),
    stalledSince: capOrNull(state.stalledSince),
    refreshAt: Math.min(state.refreshAt, now + state.waitMs),
    streak: state.streak !== null && state.streak.at > now ? { ...state.streak, at: now } : state.streak,
  };
  const same = (Object.keys(next) as (keyof EpisodeState)[]).every((k) => next[k] === state[k]);
  return same ? state : next;
}

/**
 * Has this video's length grown the way a live stream's does? Called when a new, different length
 * is read. A stream grows by about a second each second (smoothly, or a segment at a time); an
 * ordinary video's length does not grow at all. One jump (an ad's length read for a moment, then
 * the video's) or a slow creep is not that, and only moves the point growth is measured from.
 */
function growth(state: EpisodeState, length: number, now: number): Pick<EpisodeState, 'live' | 'growLen' | 'growAt'> {
  const restart = { live: state.live, growLen: length, growAt: now };
  if (state.growLen === null || state.mainDuration === null || length < state.mainDuration) return restart;
  const grown = length - state.growLen;
  const elapsed = (now - state.growAt) / 1000;
  if (grown > elapsed * 1.5 + 0.5 || grown < elapsed * 0.5) return restart;
  return { live: state.live || grown >= 1, growLen: state.growLen, growAt: state.growAt };
}

/** A computer that slept was not waiting: every time in the state moves on by what was slept. */
function awake(state: EpisodeState, now: number): EpisodeState {
  if (state.phase === 'idle') return state.lookedAt === 0 ? state : { ...state, lookedAt: 0 };
  const gap = state.lookedAt > 0 ? now - state.lookedAt : 0;
  if (gap <= ASLEEP_AFTER_MS) return { ...state, lookedAt: now };
  const on = (t: number | null): number | null => (t === null ? null : t + gap);
  return {
    ...state,
    lookedAt: now,
    episodeStart: state.episodeStart + gap,
    awaitingSince: state.awaitingSince + gap,
    refreshAt: state.refreshAt + gap,
    calmSince: on(state.calmSince),
    stalledSince: on(state.stalledSince),
    backAt: on(state.backAt),
    finishSince: on(state.finishSince),
  };
}

export function step(prev: EpisodeState, s: Sample, cfg: Config, rand: () => number): StepResult {
  const effects: Effect[] = [];
  let state = awake(notLaterThanNow(prev, s.now), s.now);

  // While YouTube moves the player into the miniplayer it has no width for a moment (36 ms, seen 2026-12-20), which
  // looks like no player at all. Only a longer absence is leaving, whatever was seen last.
  if (s.videoId === null && state.videoId !== null) {
    const offSince = Math.min(state.offSince ?? s.now, s.now);
    if (s.now - offSince < MARKER_OFF_MS) return { state: { ...state, offSince }, effects };
  }

  // New video, or we left the watch page: any episode in flight is over, and nothing known about
  // the old video (position, length, live or not, kind of ad) describes the new one.
  if (s.videoId !== state.videoId) {
    const left = state;
    // The next video started after an ad at the end was refreshed away and the end was reached again without it.
    // An ad at the end was gone once the end had come again without it.
    // (Elsewhere the check had not run its course: what that shows is not yet a dodge.)
    const gone = !left.gaveUp && left.phase === 'awaiting' && left.calmSince !== null && left.kind === 'post' && left.mainDuration !== null && left.mainDuration - left.lastGoodTime < AT_END_SEC;
    // (Through the miniplayer the same ad goes on: "let this one play" still holds for it.)
    const same = s.videoId === MINIPLAYER_ID ? left.videoId !== null : left.videoId === MINIPLAYER_ID && left.from === s.videoId;
    const playOn = same && left.phase === 'letting-play' && s.adShowing;
    effects.push(...(gone ? [cleared(left, s.now, null)] : leaving(left, s.now)));
    // The old video's ad plays on for a moment under the new address. It is no ad of the new video, and stays hidden.
    const old = !same && s.adShowing && (left.phase !== 'idle' || left.asking) && s.videoId !== null && left.videoId !== null && left.adLen !== null && s.adDuration !== null && Math.abs(s.adDuration - left.adLen) < 1;
    const hidden = old && left.phase !== 'letting-play';
    if ((left.phase !== 'idle' || left.quiet || left.oldAd?.hidden === true) && !hidden && !playOn) effects.push({ type: 'restore-audio' });
    state = { ...freshState(s.videoId), stuck: left.stuck, oldAd: old && left.adLen !== null ? { len: left.adLen, until: s.now + OLD_AD_MS, hidden } : null };
    if (same) {
      // Into the miniplayer, or opened up again: the same video in the same player, so its place is kept.
      const { lastGoodTime, lastGoodAt, lastGoodPlaying, lastGoodRate, seen, mainDuration, live, edge, edgeHere, growLen, growAt } = left;
      state = { ...state, lastGoodTime, lastGoodAt, lastGoodPlaying, lastGoodRate, seen, mainDuration, live, edge, edgeHere, growLen, growAt, gaveUp: left.gaveUp && s.adShowing, from: s.videoId === MINIPLAYER_ID ? left.videoId : null };
      if (playOn) state = { ...state, phase: left.phase, kind: left.kind, episodeStart: left.episodeStart, adSeconds: left.adSeconds, adLen: left.adLen, calmStartTime: left.calmStartTime };
    } else if (s.videoId !== null && left.videoId !== null) {
      // For a moment the page can already show the new address while the <video> still holds the
      // old video. Remember what the old one looked like, so those samples are not taken as the new
      // one's. A stream has no length, or one that grows, so the length alone cannot be the test.
      if (left.lastGoodTime > 0) {
        // (a position carried over a reload has no reading time on this page: count from now)
        const staleAt = left.lastGoodAt > 0 ? left.lastGoodAt : s.now;
        // (What the miniplayer held is most likely what is opened up now: only a short look away.)
        state = { ...state, staleTime: left.lastGoodTime - (left.videoId === MINIPLAYER_ID ? 7 : 0), staleDuration: left.mainDuration, staleAt };
      } else if (left.staleTime !== null) {
        // two quick changes: the player still holds the video before both
        state = { ...state, staleTime: left.staleTime, staleDuration: left.staleDuration, staleAt: left.staleAt };
      }
    }
    // Leaving the player altogether and coming back is a new start too: nothing is kept across it. An
    // ad already on screen on the way back is then a pre-roll, reloaded at the address as it is
    // (a position kept across it would also override a t= link).
  }
  if (s.videoId === null) return { state, effects };

  if (state.oldAd !== null) {
    if (s.adShowing && s.now < state.oldAd.until && s.adDuration !== null && Math.abs(s.adDuration - state.oldAd.len) < 1) return { state, effects };
    if (state.oldAd.hidden) effects.push({ type: 'restore-audio' });
    state = { ...state, oldAd: null };
  }

  const isLength = (d: number | null): boolean => d !== null && s.duration !== null && Math.abs(s.duration - d) < 1;
  // YouTube's ad marker can drop out for a moment with the ad still playing. Taking that for the video would lift
  // the cover and store the ad's own position as the viewer's. So what plays has to be this video by its length, or
  // the marker has to stay away; and what still has the ad's length is the ad, however long the marker is gone.
  // (Playing: an ad that has finished can stay in the player too, after the end of the video.)
  // (After giving up it has to stay away in any case: a gap between two ads must not start the refreshing again.)
  // While an ad is hidden, anything not known to be the video can be the next ad with its marker still to come: the cover
  // and the mute stay on for that moment, and nothing is learned from it. (Playing without a length is a live stream, no ad.)
  const hiding = state.phase === 'dodging' || state.phase === 'covering' || state.asking;
  if (!s.adShowing && (state.phase !== 'idle' || state.asking) && state.phase !== 'awaiting' && (state.gaveUp || state.twin || (!isLength(state.mainDuration) && ((hiding && !(s.playing && s.duration === null)) || (s.playing && s.duration !== null && (state.mainDuration !== null || state.adLen === null || isLength(state.adLen))))))) {
    const offSince = Math.min(state.offSince ?? s.now, s.now);
    const stillAd = s.playing && state.mainDuration !== null && (isLength(state.adLen) || isLength(state.adSeconds)) && !isLength(state.mainDuration);
    // Asked about, and answered since, with its marker gone meanwhile: it is that ad all the same, and is dealt with as one.
    if (stillAd && state.asking && s.skip !== 'ask') return onAd({ ...state, offSince }, { ...s, adShowing: true, adDuration: s.duration, duration: null }, cfg, rand, effects);
    if (s.now - offSince < MARKER_OFF_MS || stillAd) return { state: { ...state, offSince }, effects };
  }
  if (state.offSince !== null) state = { ...state, offSince: null };

  // The old video's length: the same, or (a stream) grown by no more than the time that has passed.
  const grownSinceLeft = state.staleDuration !== null && s.duration !== null ? s.duration - state.staleDuration : null;
  const oldLength =
    state.staleDuration === null
      ? s.duration === null
      : grownSinceLeft !== null && grownSinceLeft >= 0 && grownSinceLeft <= (s.now - state.staleAt) / 1000 + 1;
  // Likewise a stopped ad left in the player for a moment once its marker is gone (skipped, or run out): not
  // playing, and not this video's length.
  const stillOldVideo =
    (!s.playing && !state.live && s.duration !== null && (state.mainDuration !== null ? !isLength(state.mainDuration) : isLength(state.adLen))) ||
    (state.staleTime !== null && oldLength && s.time >= state.staleTime - 1 && s.time <= state.staleTime + 10);
  if (state.staleTime !== null && !stillOldVideo && !s.adShowing && (s.duration !== null || s.time > 0)) {
    state = { ...state, staleTime: null, staleDuration: null, staleAt: 0 };
  }

  // Another length in the miniplayer is another video: the one it came from is no longer in it.
  // (Playing: a stopped ad can be left in the player for a moment.)
  if (!s.adShowing && s.playing && state.from !== null && !state.live && s.duration !== null && state.mainDuration !== null && !isLength(state.mainDuration)) state = { ...state, from: null };

  // An ad can be in the player a moment before its marker shows. Then the length is not this video's: shorter, or longer and
  // back at the start. Not to be learned from until it has lasted: the video's own place would be lost. (A length that grows
  // with the clock is a stream's.)
  const longer = s.duration !== null && state.mainDuration !== null ? s.duration - state.mainDuration : 0;
  const odd =
    !s.adShowing && !stillOldVideo && !state.live && s.playing && (state.phase === 'idle' || state.phase === 'awaiting') &&
    (longer <= -1 || (longer >= 1 && s.time < 3 && s.time < state.lastGoodTime - 1 && !growth(state, s.duration as number, s.now).live));
  const oddSince = odd ? Math.min(state.oddSince ?? s.now, s.now) : null;
  if (oddSince !== state.oddSince) state = { ...state, oddSince };
  const unsure = oddSince !== null && s.now - oddSince < MARKER_OFF_MS;

  // (An ad is not watched for this, nor a jump: only time in which the badge could have changed its mind counts.)
  if (state.edgeSaid !== null && (s.adShowing || s.seeking)) state = { ...state, edgeSaid: null };
  // A stream's length says little: it can stand still for minutes, an hour ahead of the live edge (seen 2026-12-31). The page
  // itself says that it is one, and once it has said where the edge is, the clock says where it is later.
  if (!s.adShowing && !stillOldVideo && s.time > 0 && !s.seeking) {
    // The mark can be a moment late, or left over from the video before: it counts once it has been so for a second.
    const news = s.stream === undefined ? state.edge !== null : !state.edgeHere;
    const markSince = news ? Math.min(state.markSince ?? s.now, s.now) : null;
    // A jump or a pause shows in the badge some seconds late, and in the clock at once. So the clock is asked, unless the
    // badge goes on saying "live" for longer than that.
    const off = behindEdge(state, s.time, s.now) ?? 0;
    const edgeSaid = s.stream === 'edge' && s.playing && off > 5 ? Math.min(state.edgeSaid ?? s.now, s.now) : null;
    if (markSince !== state.markSince || edgeSaid !== state.edgeSaid) state = { ...state, markSince, edgeSaid };
    if (markSince !== null) {
      // (Where the page before had it for a stream already, there is nothing to wait for.)
      if (s.now - markSince >= MARK_LASTS_MS || (state.live && s.stream !== undefined)) {
        state = s.stream === undefined
          ? { ...state, live: false, edge: null, edgeHere: false, growLen: null, markSince: null }
          : { ...state, live: true, edgeHere: true, edge: { time: s.time + (s.stream === 'edge' ? 0 : 2 * LIVE_BEHIND_SEC), at: s.now }, markSince: null };
      }
    } else if (s.stream !== undefined && (off < 0 || (edgeSaid !== null && s.now - edgeSaid >= BADGE_LATE_MS))) {
      state = { ...state, live: true, edge: { time: s.time, at: s.now } };
    }
  }

  // The main video's length is only readable while no ad is on screen.
  if (state.live && (s.adShowing || !s.playing || s.stream !== undefined) && state.lenAt > 0) {
    // (nothing to be seen of it growing now: only time in which it plays counts)
    state = { ...state, lenAt: s.now };
  }
  if (unsure) {
    // learned once it is clear what this is
  } else if (!stillOldVideo && !s.adShowing && s.duration !== null && s.duration !== state.mainDuration) {
    state = { ...state, ...growth(state, s.duration, s.now), mainDuration: s.duration, lenAt: s.now };
  } else if (state.lenAt === 0 && !s.adShowing && s.duration !== null) {
    state = { ...state, lenAt: s.now }; // (after a reload the saved length may be read again unchanged)
  } else if (state.live && !s.adShowing && s.playing && s.duration !== null && state.lenAt > 0 && s.now - state.lenAt > STREAM_OVER_MS) {
    state = { ...state, live: false };
  }

  // Remember where the main video is, but only while no ad is on screen. After a refresh the
  // player may briefly report a position near 0 before it seeks, so while awaiting we ignore
  // anything that jumps backwards by more than a second.
  if (!stillOldVideo && !s.adShowing && !unsure) {
    // The viewer jumps before the new page has found its place: theirs is the place now.
    if (state.phase === 'awaiting' && !state.arrived && s.touched === true && s.seeking && Math.abs(s.time - (state.resumeTarget ?? s.time)) > 2) state = { ...state, arrived: true, resumeTarget: null, finishAt: null };
    const settledPage = state.phase !== 'awaiting' || state.arrived;
    // After the end, back at 0:00 is the viewer's replay, also where the jump itself was too quick to be seen.
    const replay = s.time === 0 && !s.seeking && state.phase === 'idle' && !state.live && state.mainDuration !== null && isLength(state.mainDuration) && state.mainDuration - state.lastGoodTime < AT_END_SEC;
    if (replay) state = { ...state, seekTarget: 0 };
    const nearZero = state.unsettled && s.time < 1;
    if (state.unsettled && s.time >= 1) state = { ...state, unsettled: false };
    if (nearZero) {
      // a slow page after a refresh that timed out, still finding its place: as while awaiting
    } else if (s.seeking) {
      // Mid-seek the element already reports where it is going (the very start included). That is
      // not a settled position yet, but if an ad shows before one is seen, it is where the viewer
      // meant to be. Not while the new page is still finding its own place after a refresh: that
      // seek is the player's.
      if (settledPage && s.time >= 0) state = { ...state, seekTarget: s.time };
    } else if (s.time > 0 && (settledPage || s.time >= state.lastGoodTime - 1)) {
      state = {
        ...state,
        lastGoodTime: s.time,
        seen: state.seen || s.time >= 1,
        lastGoodAt: s.now,
        lastGoodPlaying: s.playing,
        lastGoodRate: rateOf(s),
        seekTarget: null,
      };
    }
  }

  // The first thing ever seen on this page had this very length, a moment ago and in its first seconds (or one look ago, where looks are far apart). Either that was the ad
  // already, with its marker still to come, or the marker is early and this is still the video. So it's nobody's for now.
  if (s.adShowing && state.phase === 'idle' && s.adDuration !== null && state.mainDuration !== null && Math.abs(state.mainDuration - s.adDuration) < 1 && state.lenAt > 0 && state.lastGoodTime < 3 &&
    ((s.now - state.lenAt < 1000 && s.time < 3) || (state.lastGoodAt === state.lenAt && s.now - state.lenAt < SLOW_LOOK_MS && Math.abs(s.time - state.lastGoodTime - (s.now - state.lenAt) / 1000) < 2))) {
    state = { ...state, mainDuration: null, growLen: null, growAt: 0, lenAt: 0, lastGoodTime: 0, lastGoodAt: 0, lastGoodPlaying: false, seen: false, doubt: { len: s.adDuration, until: s.now + MARKER_OFF_MS } };
  }
  const doubted = state.doubt !== null && s.adShowing && s.now < state.doubt.until && s.adDuration !== null && Math.abs(s.adDuration - state.doubt.len) < 1;
  if (state.doubt !== null && !doubted) state = { ...state, doubt: null };

  // The ad class can appear a moment before the <video> swaps, so the "ad length" read then is
  // really a video's: this one's, or the one just left. Counting it would inflate "ad time".
  // (A stream's has grown since it was last read.)
  const isVideoLength =
    s.adDuration !== null &&
    (doubted || [state.mainDuration, state.staleDuration].some((d) => d !== null && Math.abs(d - (s.adDuration as number)) < 1) ||
      (state.live && state.mainDuration !== null && s.adDuration > state.mainDuration && s.adDuration - state.mainDuration < (s.now - state.lastGoodAt) / 1000 + 15));
  const sample = isVideoLength ? { ...s, adDuration: null } : s;
  if (s.adShowing) {
    // a jump still under way when the marker comes on: where it goes is where the viewer is
    if (isVideoLength && s.seeking && state.phase === 'idle' && s.time >= 0) state = { ...state, seekTarget: s.time };
    state = { ...state, adRan: state.adRan || (s.playing && s.time >= AD_RAN_SEC && (!isVideoLength || Math.abs(s.time - state.lastGoodTime) > 2)), twin: isVideoLength && Math.abs(s.time - state.lastGoodTime) > 2, adLen: sample.adDuration ?? (isVideoLength ? null : state.adLen) };
  }
  // the video plays, so the marker does go off: whatever it was stuck on is over
  if (state.stuck > 0 && !s.adShowing && s.playing && !stillOldVideo && !unsure) state = { ...state, stuck: 0 };
  state = finish(state, s, cfg, effects, isLength(state.mainDuration));

  return sample.adShowing ? onAd(state, sample, cfg, rand, effects) : onNoAd(state, sample, cfg, effects);
}

/**
 * Back at the end of the video after refreshing an ad there. The last seconds have been seen, so the video goes on from
 * where it was. Not before the page is ready, though: until then it is held still.
 */
function finish(state: EpisodeState, s: Sample, cfg: Config, effects: Effect[], isVideo: boolean): EpisodeState {
  if (state.finishAt === null || s.adShowing || s.seeking || !isVideo || state.mainDuration === null || s.time <= 0) return state;
  const finishSince = state.finishSince ?? s.now;
  const over = s.now - finishSince > HOLD_MAX_MS;
  const near = s.time >= state.mainDuration - cfg.postRollWindowSec - 1;
  const done = { ...state, finishAt: null, finishSince: null };
  if (near && !over && s.ready === false) {
    if (s.playing) effects.push({ type: 'pause' });
    return { ...state, finishSince };
  }
  if (near && !over && s.time < state.finishAt) effects.push({ type: 'seek', seconds: state.finishAt });
  // (Not an ended video: play() would start that one from 0:00.)
  if (near && s.paused === true) effects.push({ type: 'nudge-play' });
  return near || over ? done : { ...state, finishSince };
}

/** After this many limits in a row, with no video seen playing in between, ads are only covered until one is. */
const STUCK_AFTER = 2;
/** How long after its time a refresh still waits for an ad that hasn't begun, before saying so. */
const UNSTARTED_MS = 1000;

function onAd(
  state: EpisodeState,
  s: Sample,
  cfg: Config,
  rand: () => number,
  effects: Effect[],
): StepResult {
  // One the browser won't start (it blocks videos that start by themselves) would be there again after every refresh: two tries, then it waits.
  // (An ordinary one may take a moment to begin.)
  const slow = s.unstarted === true && state.reloads >= 2;
  const paused = (s.paused === true && state.adRan) || (slow && s.now >= state.refreshAt + UNSTARTED_MS);
  const calmReset = { calmSince: null, calmStartTime: null, stalledSince: null };
  // A refresh sends a page that is scrolled down back to the top: the next video looked for at the end, or the place in
  // the comments, would be lost. So there the ad is covered instead (owner: at the end 2026-12-19, everywhere 2026-12-22),
  // for as long as the video is out of view (2026-12-24). Read on every step, like cfg.cover.
  // And once the refresh limit is reached, whatever is left of that break is covered too.
  const coverWhy = (at = state.lastGoodTime): CoverReason | null => {
    if (cfg.cover) return cfg.coverWhy ?? 'mode';
    // (A marker that never went off would cost every video its full number of refreshes: after two in a row they are only covered.)
    if (state.gaveUp || state.stuck >= STUCK_AFTER) return 'limit';
    if (s.typing === true) return 'draft';
    if (s.scrolled === true) return 'scrolled';
    // (Nothing of it seen yet on this page: no place to lose.)
    return state.live && at >= 1 && (behindEdge(state, at, s.now) ?? (state.mainDuration ?? 0) - at) > LIVE_BEHIND_SEC ? 'live' : null;
  };

  switch (state.phase) {
    case 'letting-play':
      // The ad marker stays on between the ads of one break, so the next ad shows as the time jumping back.
      // "This one" was let play, not that one.
      // (The video itself can be in the player for a moment before the marker goes: no ad until its length or a moment more says so.)
      if (state.calmStartTime !== null && s.time < state.calmStartTime - 1 && (s.adDuration === null || state.mainDuration === null) && s.now - (state.jumpAt ?? s.now) < 300) return { state: { ...state, jumpAt: state.jumpAt ?? s.now }, effects };
      if (state.calmStartTime !== null && s.time < state.calmStartTime - 1) return onAd({ ...toIdle(state), lastGoodPlaying: false, gaveUp: state.gaveUp }, s, cfg, rand, effects);
      // the ad we were asked to leave alone has turned up: from here its end is the end
      if (state.holdForAd && !state.gaveUp) effects.push(letPlay(state, state.adSeconds ?? s.adDuration));
      // (its time counts once its own length is known: the marker can come before the ad does)
      return { state: { ...state, jumpAt: null, holdForAd: false, calmSince: null, calmStartTime: s.adDuration === null ? state.calmStartTime : s.time }, effects };

    case 'covering':
      // Covered only because the video was out of view, and it is back: refreshed after all, as if spotted now
      // (its cost so far and the limit still count). Writing something by now: covered to its end, and the cover says so.
      // And with another reason by now (full screen, a queue): the cover must not go on promising a refresh.
      if (state.why === 'scrolled' && coverWhy() !== 'scrolled') return onAd({ ...state, phase: 'awaiting', held: false }, s, cfg, rand, effects);
      // nothing to do but wait for it to end; pick up its length if it was not known at first
      // (and say so when the viewer has paused it: it will not end like that)
      if (paused && !state.held) return { state: { ...state, held: true }, effects: [...effects, { type: 'held', paused }] };
      if (s.playing && state.held) return { state: { ...state, held: false }, effects: [...effects, { type: 'announce', reloads: state.reloads, kind: state.kind, cover: true }] };
      return { state: state.adSeconds === null && s.adDuration !== null ? { ...state, adSeconds: s.adDuration } : state, effects };

    case 'dodging': {
      // Switched to "mute and cover" with a refresh pending: it is already muted and covered, so
      // just stop short of the refresh.
      const why = coverWhy();
      if (why !== null) {
        effects.push({ type: 'announce', reloads: state.reloads, kind: state.kind, cover: true });
        return { state: { ...state, phase: 'covering', why, held: false, adSeconds: state.adSeconds ?? s.adDuration }, effects };
      }
      // the ad's length is often not known the instant it appears: pick it up while we wait
      // (Nor is there anything to refresh away yet while the ad waits, unstarted, in a tab nobody has opened:
      // it would be there again every time, until the limit was used up for nothing.)
      if (s.now < state.refreshAt || s.asleep || (slow && !paused)) {
        return { state: { ...state, adSeconds: state.adSeconds ?? s.adDuration }, effects };
      }
      // Hold it, muted and covered. If the ad ends first, the usual "ad ended by itself" path takes over and nothing reloads.
      // Paused by the viewer: a refresh would start everything up again.
      // The keyboard is on "Let this one play": it must still be there when it is pressed.
      if (paused || cfg.hold) {
        if (!state.held || state.heldPaused !== paused) effects.push({ type: 'held', paused });
        return { state: { ...state, held: true, heldPaused: paused, adSeconds: state.adSeconds ?? s.adDuration }, effects };
      }
      // The limit has been reached meanwhile: the last refresh never brought its page, or the viewer has lowered it.
      if (state.reloads + (state.streak?.reloads ?? 0) >= cfg.maxReloads) return onAd({ ...state, phase: 'awaiting', held: false }, s, cfg, rand, effects);
      const reloads = state.reloads + 1;
      // A pre-roll means the main video never played, so there is no position to resume to:
      // keep the URL exactly as it was (it may carry the user's own ?t=).
      // Unless the viewer went back to the start themselves: the address may still carry an older t=.
      const at = Math.floor(state.lastGoodTime);
      const resumeSeconds =
        state.kind === 'pre'
          ? state.seen ? 0 : null
          : state.kind === 'post' && state.mainDuration !== null
            ? Math.max(0, Math.min(at, Math.floor(state.mainDuration) - POST_REPLAY_SEC))
            : at;
      // At the live edge of a stream there is no place to go back to: a time in the address puts the viewer hours back (seen
      // 2026-12-31). So none is given, and one that is there goes.
      const atEdge = state.live && state.edge !== null && state.kind !== 'pre';
      effects.push({ type: 'refresh', resumeSeconds: atEdge ? 0 : resumeSeconds, reloads });
      return {
        state: {
          ...state,
          ...calmReset,
          phase: 'awaiting',
          held: false,
          sentBack: false,
          sawPlaying: false,
          arrived: false,
          backAt: null,
          reloads,
          landed: false,
          adRan: false,
          finishAt: state.kind === 'post' && state.mainDuration !== null ? Math.min(state.lastGoodTime, Math.round((state.mainDuration - 0.1) * 10) / 10) : null,
          finishSince: null,
          resumeTarget: atEdge ? null : resumeSeconds,
          awaitingSince: s.now,
          adSeconds: state.adSeconds ?? s.adDuration,
        },
        effects,
      };
    }

    case 'idle':
    case 'awaiting': {
      const fresh = state.phase === 'idle';
      // Nobody has opened this tab yet: the ad waits too, and its time starts when they do.
      // (Where the video stopped is settled now, though: later the wait would be taken for playing on.)
      const stopped = state.quiet ? {} : { lastGoodTime: state.seekTarget ?? estimatePosition(state, s.now), lastGoodPlaying: false, seekTarget: null };
      if (fresh && s.asleep === true && s.skip !== true) return { state: { ...state, ...stopped, quiet: true }, effects: [...effects, { type: 'mute' }] };
      if (fresh && s.skip === 'ask') return { state: { ...state, ...stopped, quiet: true, asking: true }, effects: [...effects, { type: 'mute' }, { type: 'ask-skip' }] };
      // An episode starts here, or the ad is let play: either way the sound is no longer this mute's to keep.
      const quiet = state.quiet;
      if (quiet) state = { ...state, quiet: false, asking: false };
      // Fix the position at the moment the ad was spotted. From here on the video element belongs
      // to the ad, so this is the position the main video stopped at (and the refresh resumes at).
      // A seek that had not settled yet says where the viewer was going, which beats where they were.
      const sought = state.seekTarget;
      const position = sought ?? (fresh ? estimatePosition(state, s.now) : state.lastGoodTime);
      const placed = fresh || sought !== null;
      const frozen = placed ? { lastGoodTime: position, lastGoodPlaying: false, seekTarget: null } : {};
      // A live stream has no end: being close to its length is being close to the live edge.
      const atEnd = !state.live && state.mainDuration !== null && state.mainDuration - position <= cfg.postRollWindowSec;
      // Once the video was back after a refresh the viewer may have gone somewhere else in it: judge by where it is.
      const kind: AdKind = placed || state.arrived ? (position < 1 ? 'pre' : atEnd ? 'post' : 'mid') : state.kind;
      // Refreshes this same ad already cost before a timeout count towards the ceiling too, unless
      // that was too long ago to be the same ad.
      const streak = fresh && state.streak !== null && s.now - state.streak.at > MAX_EPISODE_AGE_MS ? null : state.streak;
      const spent = state.reloads + (streak?.reloads ?? 0);
      // the same ad back after a "dodged": its result must not count as a second ad dodged
      // (Elsewhere in the video, or at its end, it is another ad. Its refreshes still count towards the same limit.)
      const sameAd = (streak?.kind ?? kind) === 'post' === (kind === 'post') && Math.abs((streak?.pos ?? position) - position) <= SAME_PLACE_SEC;
      const again = fresh ? streak?.dodged === true && sameAd : state.again;
      const earlier = fresh ? (again ? (streak?.ad ?? null) : null) : state.earlier;
      // Each try takes the wait set for it: the page sets it to the reading time of that try's roast.
      const waitMs = cfg.waitChoicesMs[Math.floor(rand() * cfg.waitChoicesMs.length)] ?? 0;
      // The user said "let the next ad play": do exactly that, once, and say the flag was used.
      if (fresh && s.skip === true) {
        const adSeconds = state.adSeconds ?? s.adDuration;
        effects.push({ type: 'let-it-play', reloads: 0, kind, adSeconds, skipped: true, ...before({ again, earlier }) }, ...(quiet ? [{ type: 'restore-audio' } as const] : []));
        return {
          state: { ...state, ...frozen, ...calmReset, streak, phase: 'letting-play', kind, episodeStart: s.now, adSeconds },
          effects,
        };
      }
      const why = coverWhy(position);
      if (why === null && spent >= cfg.maxReloads) {
        // No more refreshes for this one: it is muted and covered to its end (owner, 2026-12-20). Should the limit ever be
        // reached over something that is no ad, the button on the cover lifts it.
        effects.push(
          { type: 'mute' },
          {
            type: 'gave-up',
            ...before({ again, earlier }),
            reloads: state.reloads,
            total: spent,
            kind,
            durationMs: fresh ? 0 : s.now - state.episodeStart,
            adSeconds: state.adSeconds ?? s.adDuration,
          },
        );
        return {
          state: {
            ...state,
            ...frozen,
            ...calmReset,
            phase: 'covering',
            gaveUp: true,
            stuck: state.stuck + 1,
            why: 'limit',
            kind,
            episodeStart: fresh ? s.now : state.episodeStart,
            // giving up is the end of the streak: whatever comes next starts from nothing
            streak: null,
          },
          effects,
        };
      }
      const reloads = fresh ? 0 : state.reloads;
      if (why !== null) {
        effects.push({ type: 'mute' }, { type: 'announce', reloads, kind, cover: true });
        return {
          state: {
            ...state,
            ...frozen,
            ...calmReset,
            streak,
            phase: 'covering',
            why,
            kind,
            reloads,
            again,
            earlier,
            episodeStart: fresh ? s.now : state.episodeStart,
            adSeconds: state.adSeconds ?? s.adDuration,
          },
          effects,
        };
      }
      const next: EpisodeState = {
        ...state,
        ...frozen,
        ...calmReset,
        streak,
        phase: 'dodging',
        kind,
        reloads,
        again,
        earlier,
        episodeStart: fresh ? s.now : state.episodeStart,
        refreshAt: s.now + waitMs,
        waitMs,
        adSeconds: state.adSeconds ?? s.adDuration,
      };
      effects.push({ type: 'mute' }, { type: 'announce', reloads, kind });
      // Nothing to wait for: reload in this same step rather than on the next tick.
      if (s.now >= next.refreshAt) return onAd(next, s, cfg, rand, effects);
      return { state: next, effects };
    }
  }
}

function onNoAd(state: EpisodeState, s: Sample, cfg: Config, effects: Effect[]): StepResult {
  switch (state.phase) {
    case 'idle': {
      if (state.quiet) {
        effects.push({ type: 'restore-audio' });
        state = { ...state, quiet: false, asking: false, gaveUp: false }; // (a limit reached was for the break that is over)
      }
      // A count remembered from a timeout is for the ad that caused it. Once the video has played
      // ad-free for as long as a dodge needs to be called cleared, that ad is gone.
      if (state.streak === null) return { state, effects };
      const calmSince = s.playing ? (state.calmSince ?? s.now) : null;
      if (calmSince !== null && s.now - calmSince >= STREAK_CLEAR_MS) {
        return { state: { ...state, streak: null, calmSince: null }, effects };
      }
      return { state: calmSince === state.calmSince ? state : { ...state, calmSince }, effects };
    }

    // We had let this ad play and it is over.
    case 'letting-play': {
      // Right after a reload the page script runs before the ad does, so "no ad" does not yet mean
      // "the ad is over". Wait for it, or for enough playback to know it is not coming.
      if (state.holdForAd) {
        const calmSince = s.playing ? (state.calmSince ?? s.now) : null;
        const notComing = calmSince !== null && s.now - calmSince >= cfg.letPlayWaitMs;
        const neverPlayed = s.now - state.awaitingSince > cfg.awaitTimeoutMs;
        if (!notComing && !neverPlayed) {
          if (state.calmSince === null && calmSince !== null) effects.push({ type: 'restore-audio' });
          return { state: { ...state, calmSince, backAt: state.backAt ?? calmSince }, effects };
        }
        // It never came back, so there was nothing to let play: the last refresh had worked, or nobody can tell.
        // What it cost is remembered, as after any other dodge or timeout.
        if (!state.gaveUp) {
          effects.push(notComing ? cleared(state, s.now, null) : timedOut(state, s.now), { type: 'restore-audio' });
          return { state: notComing ? remembered(state, s.now, cfg, COUNT_AFTER_DODGE_MS, true) : remembered(state, s.now, cfg), effects };
        }
      }
      effects.push({ type: 'restore-audio' });
      return { state: toIdle(state), effects };
    }

    // "Mute and cover": the ad has run its course. Uncover, un-mute, and log it as covered.
    case 'covering':
      // (After giving up it is in the log already.)
      if (!state.gaveUp) effects.push(
        {
          type: 'covered',
          ...before(state),
          reloads: state.reloads,
          kind: state.kind,
          durationMs: s.now - state.episodeStart,
          adSeconds: state.adSeconds,
        },
      );
      effects.push({ type: 'restore-audio' });
      return { state: toIdle(state), effects };

    // The ad ended on its own (or the user skipped it) before we acted: nothing left to dodge.
    case 'dodging':
      effects.push(
        {
          type: 'ad-ended',
          ...before(state),
          reloads: state.reloads,
          kind: state.kind,
          durationMs: s.now - state.episodeStart,
          adSeconds: state.adSeconds,
        },
        { type: 'restore-audio' },
      );
      return { state: toIdle(state), effects };

    case 'awaiting': {
      // Not known to be the video yet: it may be the ad again, with its marker still to come.
      if (state.oddSince !== null && s.now - state.oddSince < MARKER_OFF_MS) return { state: { ...state, calmSince: null, calmStartTime: null }, effects };
      // (A last refresh that came after the old page had given up is in the log already.)
      const log = (result: Effect): void => void effects.push(...(state.gaveUp ? [] : [result]), { type: 'restore-audio' });
      const target = state.resumeTarget;
      // only until the resume point has been reached once: after that, going back is the user's choice
      const behind = !state.arrived && s.playing && target !== null && s.time < target - 1;
      // An ad at the end comes back, if it does, when the video ends again. So while the last seconds play
      // nothing is called dodged; the check starts at the end, where the position has no reason to move.
      const left = state.kind === 'post' && !behind && !state.live && state.mainDuration !== null ? state.mainDuration - s.time : Infinity;
      if (left < AT_END_SEC) {
        const calmSince = state.calmSince ?? s.now;
        const next: EpisodeState = { ...state, calmSince, calmStartTime: s.time, stalledSince: null, sawPlaying: true, arrived: true, backAt: state.backAt ?? s.now };
        if (s.now - calmSince < cfg.clearAfterMs) return { state: next, effects };
        log(cleared(next, s.now, null));
        return { state: remembered(next, s.now, cfg, COUNT_AFTER_DODGE_MS, true), effects };
      }
      // (paused there by the viewer: the same, for as long as they like)
      if ((s.playing || state.arrived) && left <= cfg.postRollWindowSec && (s.playing || s.now - state.awaitingSince <= cfg.awaitTimeoutMs)) {
        return { state: { ...state, calmSince: null, calmStartTime: null, stalledSince: null, sawPlaying: true, arrived: true, resumeTarget: null, backAt: state.backAt ?? s.now }, effects };
      }
      // The viewer had gone back to the beginning, and the new page starts further on, at a place YouTube remembered itself.
      // (Further than it can have played by now, and not because the viewer has just jumped there.)
      if (target === 0 && !state.arrived && !state.sentBack && !state.live && s.playing && s.touched !== true && s.time > 10 + ((s.now - state.awaitingSince) / 1000) * 2) {
        return { state: { ...state, sentBack: true }, effects: [...effects, { type: 'seek', seconds: 0 }] };
      }
      if (!s.playing || behind) {
        // A tab nobody has opened loads nothing: that is no failure, and there is nothing to start.
        if (s.asleep === true) return { state: { ...state, awaitingSince: s.now }, effects };
        if (s.now - state.awaitingSince > cfg.awaitTimeoutMs && state.arrived) {
          // it resumed fine and the user paused it: that is a dodge, not a timeout
          log(cleared(state, s.now, null));
          return { state: remembered(state, s.now, cfg, COUNT_AFTER_DODGE_MS, true), effects };
        }
        if (s.now - state.awaitingSince > cfg.awaitTimeoutMs) {
          log(timedOut(state, s.now));
          // The ad may well still be there (a slow reload looks just like this): keep the count.
          return { state: { ...remembered(state, s.now, cfg), unsettled: !state.arrived && target !== null }, effects };
        }
        const stalledSince = state.stalledSince ?? s.now;
        let next: EpisodeState = {
          ...state,
          calmSince: null,
          calmStartTime: null,
          stalledSince,
          sawPlaying: state.sawPlaying || s.playing,
        };
        if (behind && target !== null) {
          if (s.now - stalledSince > cfg.seekFixAfterMs) {
            effects.push({ type: 'seek', seconds: target });
            next = { ...next, stalledSince: s.now };
          }
        } else if (!state.sawPlaying && s.now - stalledSince > cfg.stalledNudgeMs) {
          // never started since the refresh: a nudge is fine. Once it has played, a stop is the
          // user's pause, and ours to leave alone.
          effects.push({ type: 'nudge-play' });
          next = { ...next, stalledSince: s.now };
        }
        return { state: next, effects };
      }

      // A seek back by more than a second starts the check over from there, so a big jump cannot hold "dodged" back.
      const seekedBack = state.calmStartTime !== null && s.time < state.calmStartTime - 1;
      const calmSince = seekedBack ? s.now : (state.calmSince ?? s.now);
      const calmStartTime = seekedBack ? s.time : (state.calmStartTime ?? s.time);
      // The position has to move too (a buffering video is not ad-free playback), at the speed it is playing.
      if (s.now - calmSince >= cfg.clearAfterMs && s.time - calmStartTime >= Math.min(1, rateOf(s))) {
        const delta = state.resumeTarget === null ? null : round1(calmStartTime - state.resumeTarget);
        log(cleared({ ...state, backAt: state.backAt ?? calmSince }, s.now, delta));
        return { state: remembered(state, s.now, cfg, COUNT_AFTER_DODGE_MS, true), effects };
      }
      return {
        // after the viewer seeks there is no resume landing left to measure: resumeDeltaSec is then left out
        state: { ...state, calmSince, calmStartTime, stalledSince: null, sawPlaying: true, arrived: true, backAt: state.backAt ?? s.now, ...(seekedBack ? { resumeTarget: null } : {}) },
        effects,
      };
    }
  }
}

/** The user pressed "let it play": stop dodging this ad. */
export function letItPlay(state: EpisodeState): StepResult {
  if (state.phase === 'idle' || state.phase === 'letting-play') return { state, effects: [] };
  // the video is back and no ad is on screen: there is nothing to let play, and the dodge stands
  if (state.phase === 'awaiting' && state.arrived) return { state, effects: [] };
  // Whether there is an ad to let play is not known yet after a refresh: it goes into the log when it turns up, or doesn't.
  const waits = state.phase === 'awaiting';
  return {
    state: {
      ...state,
      phase: 'letting-play',
      calmSince: null,
      calmStartTime: null,
      stalledSince: null,
      holdForAd: waits,
      held: false,
    },
    // (given up on: in the log already)
    effects: [{ type: 'restore-audio' }, ...(state.gaveUp || waits ? [] : [letPlay(state, state.adSeconds, state.phase === 'covering')])],
  };
}

/** Abort whatever is in flight (for example when the extension is switched off). */
export function resetEpisode(state: EpisodeState, now = state.episodeStart): StepResult {
  const held: Effect[] = state.finishSince !== null ? [{ type: 'nudge-play' }] : [];
  const free = { ...toIdle(state), finishAt: null, finishSince: null };
  const quiet: Effect[] = state.quiet || state.oldAd?.hidden === true ? [{ type: 'restore-audio' }] : [];
  if (state.phase === 'idle') return { state: held.length + quiet.length > 0 ? { ...free, quiet: false, asking: false, oldAd: null } : state, effects: [...quiet, ...held] };
  return { state: free, effects: [...leaving(state, now), { type: 'restore-audio' }, ...held] };
}

// ---- persistence: the content script restarts on every hard reload, so state lives in storage ----

// What is saved goes to the tab's sessionStorage, and it includes the id of the video on the watch
// page, also while nothing is being dodged (idle). It is cleared to null on a page that is not a
// watch page. Nothing of it goes to extension storage.
export function serializeState(state: EpisodeState): string {
  // an unsettled seek only describes this page: it stays in memory
  return JSON.stringify({ ...state, seekTarget: null, lookedAt: 0 });
}

const PHASES: readonly string[] = ['idle', 'dodging', 'awaiting', 'letting-play', 'covering'];
const KINDS: readonly string[] = ['pre', 'mid', 'post'];
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** More than any setting allows: a count above this was not written by us. */
const MOST_RELOADS = 40;

/** The rounds of one ad together can be more than one round may have. */
const MOST_ROUNDS = 1000;
function parseEarlier(v: unknown): Earlier | null {
  const { reloads, seconds, at } = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  if (!isNum(reloads) || !Number.isInteger(reloads) || reloads < 0 || reloads > MOST_ROUNDS || !isNum(at)) return null;
  return { reloads, at, seconds: isNum(seconds) ? seconds : null };
}

function parseEdge(v: unknown): EpisodeState['edge'] {
  const { time, at } = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return isNum(time) && isNum(at) && time > 0 && at > 0 ? { time, at } : null;
}

/** The refresh count carried over a timeout: a whole number from 0 to the ceiling and a real time, or nothing. */
function parseStreak(v: unknown, maxReloads: number): Streak | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const reloads = o['reloads'];
  const at = o['at'];
  if (!isNum(reloads) || !Number.isInteger(reloads) || reloads < 0 || reloads > Math.max(MOST_RELOADS, maxReloads)) return null;
  if (!isNum(at) || at < 0) return null;
  const ad = parseEarlier(o['ad']);
  return { reloads, at, ...(ad === null ? {} : { ad }), ...(o['dodged'] === true ? { dodged: true } : {}), ...(KINDS.includes(o['kind'] as string) ? { kind: o['kind'] as AdKind } : {}), ...(isNum(o['pos']) ? { pos: o['pos'] } : {}) };
}

/**
 * Parse stored state. Returns null for anything malformed so the caller can start fresh.
 * `maxReloads` is the ceiling in force: a state whose refresh count is not a whole number from 0
 * to MOST_RELOADS is malformed. One above the ceiling (lowered meanwhile) is kept: the ceiling is then reached.
 */
export function parseState(raw: string | null, maxReloads: number = DEFAULT_CONFIG.maxReloads): EpisodeState | null {
  if (raw === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const videoOk = o['videoId'] === null || typeof o['videoId'] === 'string';
  if (
    !videoOk ||
    typeof o['phase'] !== 'string' ||
    !PHASES.includes(o['phase']) ||
    typeof o['kind'] !== 'string' ||
    !KINDS.includes(o['kind']) ||
    // a count that cannot be true (the page can write to this storage too) would defeat the ceiling
    !isNum(o['reloads']) ||
    !Number.isInteger(o['reloads']) ||
    o['reloads'] < 0 ||
    o['reloads'] > Math.max(MOST_RELOADS, maxReloads) ||
    !isNum(o['episodeStart']) ||
    !isNum(o['lastGoodTime']) ||
    !(o['resumeTarget'] === null || isNum(o['resumeTarget'])) ||
    !isNum(o['refreshAt']) ||
    !isNum(o['awaitingSince'])
  ) {
    return null;
  }
  return {
    videoId: o['videoId'] as string | null,
    phase: o['phase'] as Phase,
    kind: o['kind'] as AdKind,
    // (the limit may have been lowered in the middle of a fight: then it is reached, and what was spent stays spent)
    reloads: o['reloads'],
    episodeStart: o['episodeStart'],
    lastGoodTime: o['lastGoodTime'],
    seen: o['seen'] === true,
    // older saved states have no mainDuration
    mainDuration: isNum(o['mainDuration']) && o['mainDuration'] > 0 ? o['mainDuration'] : null,
    live: o['live'] === true,
    // growth is measured again from the first length this page reports
    growLen: null,
    growAt: 0,
    // what was "playing at the last sample" says nothing about a freshly loaded page
    lastGoodAt: 0,
    lastGoodPlaying: false,
    lastGoodRate: 1,
    seekTarget: null,
    resumeTarget: o['resumeTarget'] as number | null,
    refreshAt: o['refreshAt'],
    awaitingSince: o['awaitingSince'],
    // older saved states have no adSeconds
    adSeconds: isNum(o['adSeconds']) ? o['adSeconds'] : null,
    // observation-timing fields are meaningless across a reload
    calmSince: null,
    calmStartTime: null,
    stalledSince: null,
    sawPlaying: false,
    arrived: false,
    staleTime: null,
    staleDuration: null,
    staleAt: 0,
    holdForAd: o['holdForAd'] === true,
    unsettled: o['unsettled'] === true,
    offSince: null,
    from: null,
    gaveUp: o['gaveUp'] === true,
    finishAt: isNum(o['finishAt']) && o['finishAt'] > 0 ? o['finishAt'] : null,
    finishSince: null,
    landed: o['landed'] === true,
    adLen: null,
    quiet: o['quiet'] === true,
    asking: false,
    adRan: false,
    twin: false,
    jumpAt: null,
    edge: parseEdge(o['edge']),
    edgeHere: false,
    lenAt: 0,
    doubt: null,
    markSince: null,
    edgeSaid: null,
    oddSince: null,
    sentBack: false,
    stuck: isNum(o['stuck']) && o['stuck'] > 0 && o['stuck'] < 1000 ? Math.floor(o['stuck']) : 0,
    lookedAt: 0,
    oldAd: null,
    again: o['again'] === true,
    earlier: parseEarlier(o['earlier']),
    waitMs: isNum(o['waitMs']) && o['waitMs'] >= 0 && o['waitMs'] <= MAX_WAIT_MS ? o['waitMs'] : 0,
    held: false,
    heldPaused: false,
    why: null,
    backAt: isNum(o['backAt']) ? o['backAt'] : null,
    streak: parseStreak(o['streak'], maxReloads),
  };
}

/**
 * The state to start from when the extension is switched back on. It was not watching while off,
 * so nothing it remembered about the position can be trusted, and an ad already on screen is muted and
 * covered until it ends (refreshing from a stale position could throw the user far back).
 */
export function wakeState(s: Sample): EpisodeState {
  const base = freshState(s.videoId);
  if (s.adShowing) return { ...base, phase: 'covering', why: 'switched-on', episodeStart: s.now, adSeconds: s.adDuration };
  return {
    ...base,
    mainDuration: s.duration,
    lastGoodTime: s.time > 0 ? s.time : 0,
    lastGoodAt: s.now,
    lastGoodPlaying: s.playing,
    lastGoodRate: rateOf(s),
  };
}
