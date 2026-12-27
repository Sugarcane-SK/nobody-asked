// What the toolbar popup needs to know about the page, and how the popup talks back. All of it
// goes through chrome.storage.local, so no extra permission and no tab access are needed.
//
//   live    the page script publishes "an episode is in progress" (phase and refresh count). It is
//           small, overwritten rather than logged, and expires on its own if the tab goes away.
//   skipNext a one-shot flag: the popup asks for the NEXT ad to be left alone. Which page gets it: skip-desk.ts.
//   command  a one-off request from the popup to the page ("let this one play").

import type { Phase } from './state-machine';

export interface LiveStatus {
  phase: Phase;
  /** Refreshes done so far in the current episode. */
  reloads: number;
  /** Wall-clock time (ms) of the last update. */
  at: number;
  /** Which tab says so: a number it made up, so that "let this one play" reaches that one and no other. */
  tab?: number;
  /** When that tab was last in front (ms). Of two in view, the popup is about the later one. */
  front?: number;
}

/** A status older than this is treated as gone (a closed tab never says goodbye). */
export const LIVE_FRESH_MS = 20_000;
/** While an episode runs, the page repeats its status this often so it stays fresh. */
export const HEARTBEAT_MS = 5_000;

const PHASES: readonly string[] = ['idle', 'dodging', 'awaiting', 'letting-play', 'covering'];
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Lenient parse of whatever is in storage. */
export function parseLive(raw: unknown): LiveStatus | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o['phase'] !== 'string' || !PHASES.includes(o['phase'])) return null;
  if (!isNum(o['reloads']) || o['reloads'] < 0 || o['reloads'] > 1000) return null;
  if (!isNum(o['at']) || o['at'] <= 0) return null;
  return { phase: o['phase'] as Phase, reloads: Math.floor(o['reloads']), at: o['at'], ...(isNum(o['tab']) ? { tab: o['tab'] } : {}), ...(isNum(o['front']) ? { front: o['front'] } : {}) };
}

/** Is an episode genuinely in progress right now, as far as we can tell? */
export function isLive(status: LiveStatus | null, now: number): status is LiveStatus {
  return status !== null && status.phase !== 'idle' && now - status.at <= LIVE_FRESH_MS && now >= status.at - 2000;
}

/**
 * What the page should publish next, or null for "nothing to say". It publishes when the phase or
 * refresh count changes, repeats as a heartbeat while an episode runs, and says "idle" once when
 * one ends. It never publishes while nothing has happened.
 */
export function nextLive(
  prev: LiveStatus | null,
  state: { phase: Phase; reloads: number },
  now: number,
): LiveStatus | null {
  const changed = prev === null ? state.phase !== 'idle' : prev.phase !== state.phase || prev.reloads !== state.reloads;
  // (a status dated after now means the clock was set back: say it again, or it reads as stale)
  const heartbeat = state.phase !== 'idle' && prev !== null && (now - prev.at >= HEARTBEAT_MS || now < prev.at);
  if (!changed && !heartbeat) return null;
  return { phase: state.phase, reloads: state.reloads, at: now };
}

/**
 * Two windows side by side can both have an ad on. A tab never writes over the word of one that was in front later,
 * for as long as that one has an ad to talk about.
 */
export function pickLive(shown: LiveStatus | null, next: LiveStatus | null, now: number): LiveStatus | null {
  const other = isLive(shown, now) && next !== null && next.tab !== shown.tab;
  return other && (next.front ?? 0) < (shown.front ?? 0) ? shown : next;
}

/**
 * The popup's own choice among the answers it gets. It stays with the YouTube window that was in front last, also when
 * there is no ad in it: until 0.16.2 it then spoke for another window, and so did "let this one play".
 */
export function pickAnswer(shown: LiveStatus | null, next: LiveStatus | null, now: number): LiveStatus | null {
  return shown?.phase === 'idle' && next !== null && next.tab !== shown.tab && (next.front ?? 0) < (shown.front ?? 0) ? shown : pickLive(shown, next, now);
}

/** The page under the popup was in front until the popup opened. This long before, at most: a popup takes a moment to start. */
const OPENING_MS = 3000;
/**
 * Was the popup opened over something else than the page it speaks of? What that page last said may be older than the
 * popup: if it was in front as it said so, there is no telling yet. (An older page script never says.)
 */
export const isElsewhere = (live: LiveStatus | null, openedAt: number): boolean =>
  live?.front !== undefined && live.front < Math.min(live.at, openedAt) - OPENING_MS;

// ---- commands from the popup ----

export interface Command {
  kind: 'let-it-play';
  /** When it was issued (ms). Old commands are ignored. */
  at: number;
  /** The tab it is for (see LiveStatus). */
  tab?: number;
}

export const COMMAND_MAX_AGE_MS = 10_000;

export function parseCommand(raw: unknown): Command | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o['kind'] !== 'let-it-play' || !isNum(o['at']) || o['at'] <= 0) return null;
  return { kind: 'let-it-play', at: o['at'], ...(isNum(o['tab']) ? { tab: o['tab'] } : {}) };
}

/** A command is acted on only while it is fresh, so a stale one never fires on a later page load. */
export function isCommandFresh(command: Command | null, now: number): command is Command {
  return command !== null && now - command.at <= COMMAND_MAX_AGE_MS && now >= command.at - 2000;
}

/**
 * "Let the next ad play" is stored as the time it was pressed and runs out after half an hour: one pressed and
 * forgotten used to let an ad through days later, in any tab. (The plain `true` older versions stored counts as run out.)
 */
export const SKIP_MAX_AGE_MS = 30 * 60_000;
export const parseFlag = (raw: unknown, now: number): boolean => isNum(raw) && now - raw <= SKIP_MAX_AGE_MS && now >= raw - 2000;
