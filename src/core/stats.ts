// Lifetime stats: pure data in, pure data out. Persistence lives in storage.ts.

export interface Stats {
  /** Ads dodged (an episode that ended with the ad gone). */
  dodged: number;
  /** Total refreshes spent, including on episodes we gave up on. */
  refreshes: number;
  /** Seconds of ad we did not watch: the first ad of each dodge, when its length was measured. */
  secondsDodged: number;
  /** Most refreshes any single ad has cost us. */
  longestFight: number;
  /** Ads it stopped refreshing at the limit. */
  gaveUp: number;
  /**
   * Ads that ran muted and covered in "mute and cover" mode. They were on screen for their full
   * length, so they are NOT dodges and add nothing to `dodged` or `secondsDodged`.
   */
  covered: number;
  /** When the first stat was recorded (epoch ms), or null if nothing yet. */
  since: number | null;
}

export const EMPTY_STATS: Stats = {
  dodged: 0,
  refreshes: 0,
  secondsDodged: 0,
  longestFight: 0,
  gaveUp: 0,
  covered: 0,
  since: null,
};

/** No stored count is believed above this. The extension never gets near it; damaged storage can. */
export const MAX_COUNT = 1_000_000_000;
/** The same ceiling for the running total of seconds (about 31 years of ads). */
export const MAX_SECONDS = 1_000_000_000;

/** The largest time a Date can hold. */
const MAX_DATE_MS = 8.64e15;
/** The most refreshes one ad is ever credited with (the same ceiling parseHistory uses). */
const MAX_RELOADS = 1000;

/**
 * A stored time (epoch ms) is believed if it is a whole number, after 1970 and inside the range a
 * Date can hold. It is NOT compared with the clock: a computer that starts with a wrong clock must
 * still read everything it stored, or the next write would replace it.
 */
export function isStoredTime(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= MAX_DATE_MS;
}

/** The refresh count handed in by the page: a whole number from 0 to MAX_RELOADS, whatever arrives. */
const tries = (v: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(MAX_RELOADS, Math.floor(v)) : 0;

/** An "ad" longer than this is not an ad; ignore the measurement rather than inflate the total. */
const MAX_AD_SECONDS = 600;

/** The refreshes one ad has cost: these, and the ones before it came back. */
const fight = (stats: Stats, reloads: number, before: number): number => Math.max(stats.longestFight, tries(reloads + before));

export function recordCleared(
  stats: Stats,
  event: { reloads: number; adSeconds: number | null },
  now: number,
): Stats {
  const adSeconds =
    event.adSeconds !== null && event.adSeconds > 0 && event.adSeconds <= MAX_AD_SECONDS
      ? event.adSeconds
      : 0;
  const reloads = tries(event.reloads);
  return {
    dodged: stats.dodged + 1,
    refreshes: stats.refreshes + reloads,
    // rounded once, here, to the nearest second: the stored total is always a whole number
    secondsDodged: stats.secondsDodged + Math.round(adSeconds),
    longestFight: Math.max(stats.longestFight, reloads),
    gaveUp: stats.gaveUp,
    covered: stats.covered,
    since: stats.since ?? now,
  };
}

/** An ad that ran muted and covered. Only this count moves: nothing was dodged. */
export function recordCovered(stats: Stats, now: number): Stats {
  return { ...stats, covered: stats.covered + 1, since: stats.since ?? now };
}

/** `before`: refreshes the same ad had cost before it came back. */
export function recordGaveUp(stats: Stats, given: number, now: number, before = 0): Stats {
  const reloads = tries(given);
  return {
    ...stats,
    refreshes: stats.refreshes + reloads,
    longestFight: fight(stats, reloads, before),
    gaveUp: stats.gaveUp + 1,
    since: stats.since ?? now,
  };
}

/**
 * The same ad came back after a "dodged" and then played after all: that dodge, and the ad time it credited, are taken
 * back. Never below zero, and not from numbers begun after it (they were reset meanwhile, and that dodge went then).
 */
export function recordUndodged(stats: Stats, adSeconds: number | null, dodgedAt = Infinity): Stats {
  // (the first number of all is noted a moment after its own dodge)
  if (stats.since !== null && stats.since > dodgedAt + 1000) return stats;
  // rounded as recordCleared rounded it
  const seconds = adSeconds !== null && adSeconds > 0 && adSeconds <= MAX_AD_SECONDS ? Math.round(adSeconds) : 0;
  return { ...stats, dodged: Math.max(0, stats.dodged - 1), secondsDodged: Math.max(0, stats.secondsDodged - seconds) };
}

/** An episode that ended without a verdict (the video never played again): the refreshes still happened. */
export function recordTimedOut(stats: Stats, given: number, now: number, before = 0): Stats {
  const reloads = tries(given);
  if (reloads <= 0) return stats;
  return {
    ...stats,
    refreshes: stats.refreshes + reloads,
    longestFight: fight(stats, reloads, before),
    since: stats.since ?? now,
  };
}

const count = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(MAX_COUNT, Math.floor(v)) : 0;

// Not floored: flooring a running total on every read threw away up to a second per ad. A total
// written by recordCleared is already whole; rounding only touches one left by an older version.
const seconds = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(MAX_SECONDS, Math.round(v)) : 0;

/**
 * Lenient parse of whatever is in storage: bad or missing fields fall back to zero, figures are
 * capped, and a `since` that is not a time a Date can hold is forgotten. Never throws.
 */
export function parseStats(raw: unknown): Stats {
  if (typeof raw !== 'object' || raw === null) return EMPTY_STATS;
  const o = raw as Record<string, unknown>;
  const since = o['since'];
  return {
    dodged: count(o['dodged']),
    refreshes: count(o['refreshes']),
    secondsDodged: seconds(o['secondsDodged']),
    longestFight: count(o['longestFight']),
    gaveUp: count(o['gaveUp']),
    covered: count(o['covered']),
    since: isStoredTime(since) ? since : null,
  };
}

/** A length of time as a person says it: "12 seconds", "a minute and 5 seconds", "an hour and 30 minutes". Any number at all gives whole words. */
export function spokenTime(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.min(Math.max(0, Math.round(seconds)), 1e9) : 0;
  const of = (n: number, unit: string): string => (n === 1 ? `${unit === 'hour' ? 'an' : 'a'} ${unit}` : `${n} ${unit}s`);
  const and = (big: string, n: number, unit: string): string => (n === 0 ? big : `${big} and ${of(n, unit)}`);
  if (s < 60) return s < 1 ? 'under a second' : of(s, 'second');
  if (s >= 3600) return and(of(Math.floor(s / 3600), 'hour'), Math.floor(s / 60) % 60, 'minute');
  return and(of(Math.floor(s / 60), 'minute'), s % 60, 'second');
}

/** 0 -> "0s", 45 -> "45s", 200 -> "3m 20s", 3900 -> "1h 5m". */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 === 0 ? `${m}m` : `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return m % 60 === 0 ? `${h}h` : `${h}h ${m % 60}m`;
}
