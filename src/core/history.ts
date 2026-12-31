// A small local log of ad episodes: what happened each time an ad was spotted. It exists so the
// owner (and anybody who volunteers an export) can measure how well the trick really works, without
// any tracking. Privacy by design: NO video ids, titles, links or account details are stored, only
// counts and times. Pure data in, pure data out; persistence lives in storage.ts.

import { BECAUSE, COVER_WORDS, type CoverReason } from './cover-reason';
import type { AdKind } from './state-machine';
import { isStoredTime, spokenTime } from './stats';
import { alike, capital, inWords, refreshes } from './words';

export type Outcome =
  | 'cleared'
  | 'timed-out'
  | 'gave-up'
  | 'let-it-play'
  | 'skipped'
  /** Only in logs from before 0.14.1, when an ad at the end was let through on purpose. */
  | 'post-roll'
  | 'ad-ended'
  /** The ad ran, silent and hidden: "Mute and cover" mode, or no (more) refreshing it. Never counted as a dodge. */
  | 'covered'
  /** ...or it was covered and the viewer then chose to watch it. */
  | 'uncovered'
  /** Refreshed at least once, then the viewer went elsewhere before it was clear whether the ad was gone. */
  | 'left';

export interface EpisodeRecord {
  /** When it ended (epoch ms). */
  at: number;
  kind: AdKind;
  outcome: Outcome;
  /** Refreshes spent on this ad. */
  reloads: number;
  /** How long the episode took, when known. */
  durationMs: number | null;
  /** Length of the first ad of the episode, when measured. */
  adSeconds: number | null;
  /** Where playback resumed minus where we asked it to (seconds), for dodged mid-rolls. */
  resumeDeltaSec: number | null;
  /** The wait before the last refresh of this ad (each try can have its own). Absent where no refresh was meant. */
  waitMs?: number;
  /** From spotting the ad to the video playing without it, for dodged ads. */
  backMs?: number;
  /** The same ad as the entry before it, back after that one ended: not a second ad. */
  again?: boolean;
  /** Why it was covered instead of refreshed, where it was (since 0.15.1). */
  why?: CoverReason;
  /** The version that met this ad (since 0.14.5). */
  v?: string;
}

export const MAX_EPISODES = 100;

const OUTCOMES: readonly string[] = ['cleared', 'timed-out', 'gave-up', 'let-it-play', 'skipped', 'post-roll', 'ad-ended', 'covered', 'uncovered', 'left'];

/** Plain-language labels for the options page. */
export const OUTCOME_LABELS: Record<Outcome, string> = {
  cleared: 'dodged',
  'timed-out': "the video didn't come back",
  'gave-up': 'gave up',
  'let-it-play': 'you let it play',
  // armed in advance, so it was never a try: it does not count against the dodge rate
  skipped: "you'd already said to let it play",
  'post-roll': 'at the end, left alone',
  // it ran out or was skipped by hand: not known which
  'ad-ended': 'the ad was over first',
  // these count against the dodge rate only where a refresh was tried first
  covered: 'muted and covered',
  uncovered: 'covered, then you let it play',
  // another video, a reload by hand, or switched off: not known which
  left: 'cut short',
};

/** What happened, and why where an ad was only covered (unless the viewer chose that mode). */
export const outcomeText = (e: EpisodeRecord): string =>
  e.why === undefined || e.why === 'mode' ? OUTCOME_LABELS[e.outcome]
  : e.outcome === 'uncovered' ? `covered because ${BECAUSE[e.why]}, and then you let it play`
  : `${OUTCOME_LABELS[e.outcome]} because ${BECAUSE[e.why]}`;

/** Append a record, keeping only the newest MAX_EPISODES. Never mutates the input. */
export function recordEpisode(history: readonly EpisodeRecord[], record: EpisodeRecord): EpisodeRecord[] {
  const next = [...history, record];
  return next.length > MAX_EPISODES ? next.slice(next.length - MAX_EPISODES) : next;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** The page could hide something in long decimals, and no log needs them. */
const tenth = (n: number): number => Math.round(n * 10) / 10;
const numOrNull = (v: unknown, max: number): number | null =>
  isNum(v) && v >= 0 && v <= max ? tenth(v) : null;

/** A time as text, or `fallback` when it is not a time a Date can hold. Never throws. */
export function isoTime(at: number, fallback: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

/**
 * Lenient parse of whatever is in storage: bad entries are dropped, never thrown on. An entry whose
 * time is not one a Date can hold (see isStoredTime) is dropped like any other bad entry. A time
 * ahead of the clock is kept: the clock may be the thing that is wrong.
 */
export function parseHistory(raw: unknown): EpisodeRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: EpisodeRecord[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const o = item as Record<string, unknown>;
    if (!isStoredTime(o['at'])) continue;
    if (o['kind'] !== 'pre' && o['kind'] !== 'mid' && o['kind'] !== 'post') continue;
    if (typeof o['outcome'] !== 'string' || !OUTCOMES.includes(o['outcome'])) continue;
    if (!isNum(o['reloads']) || o['reloads'] < 0 || o['reloads'] > 1000) continue;
    const resume = o['resumeDeltaSec'];
    out.push({
      at: o['at'],
      kind: o['kind'],
      outcome: o['outcome'] as Outcome,
      reloads: Math.floor(o['reloads']),
      durationMs: numOrNull(o['durationMs'], 86_400_000),
      adSeconds: isNum(o['adSeconds']) && o['adSeconds'] > 0 && o['adSeconds'] <= 3600 ? tenth(o['adSeconds']) : null,
      resumeDeltaSec: isNum(resume) && Math.abs(resume) <= 100_000 ? tenth(resume) : null,
      ...(isNum(o['waitMs']) && o['waitMs'] >= 0 && o['waitMs'] <= 5000 ? { waitMs: tenth(o['waitMs']) } : {}),
      ...(isNum(o['backMs']) && o['backMs'] >= 0 && o['backMs'] <= 86_400_000 ? { backMs: tenth(o['backMs']) } : {}),
      ...(o['again'] === true ? { again: true } : {}),
      ...(typeof o['why'] === 'string' && Object.keys(COVER_WORDS).includes(o['why']) ? { why: o['why'] as CoverReason } : {}),
      ...(typeof o['v'] === 'string' && /^\d{1,4}(\.\d{1,5}){1,3}$/.test(o['v']) ? { v: o['v'] } : {}),
    });
  }
  return out.length > MAX_EPISODES ? out.slice(out.length - MAX_EPISODES) : out;
}

export interface Summary {
  episodes: number;
  /** Ads it refreshed at least once (see isAttempt), whether that worked or not. */
  attempts: number;
  cleared: number;
  timedOut: number;
  gaveUp: number;
  letItPlay: number;
  /** Let play too: chosen beforehand, or while the ad was covered. */
  playedOtherwise: number;
  postRoll: number;
  adEnded: number;
  /** Ads that ran muted and covered. Never dodges; an attempt only if a refresh came first. */
  covered: number;
  /** cleared / attempts, 0..1, or null with no attempts. */
  dodgeRate: number | null;
  /** Of the dodged ads, the share that needed just one refresh. */
  firstTryRate: number | null;
  /** Average refreshes per dodged ad, one decimal. */
  avgRefreshes: number | null;
  /** Median seconds from spotting an ad to being clear of it. */
  medianSeconds: number | null;
  byKind: Record<AdKind, { attempts: number; cleared: number }>;
  /** Moved on before it was clear. */
  left: number;
  /** Those of `left` that had been refreshed: tried, and it is not known whether they went. */
  cutShort: number;
  /** The first and last day in the log, and the versions it covers ('older' where none was noted). */
  days: [string, string] | null;
  versions: string[];
}

// An ad that was never refreshed (let play, or only covered) says nothing about whether a reload works, so it is not
// an attempt. One that was refreshed is, whatever became of it then: covered, let play, over by itself, or cut short by
// the viewer moving on (then nobody knows whether it had gone, so it is tried and not dodged: see `cutShort`).
const ATTEMPTS: readonly Outcome[] = ['cleared', 'timed-out', 'gave-up'];
const isAttempt = (e: EpisodeRecord): boolean => ATTEMPTS.includes(e.outcome) || e.reloads > 0;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const m = sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  return m;
}

/**
 * A row marked `again` is the return of an ad already logged: fold it into the nearest earlier row that
 * was dodged or timed out, no more than five minutes before this one began (it can have fought for longer than that itself). It may have played before the video and come back a moment into it; only an
 * ad after the end is never the same one as an ad before it, which is how the engine tells them apart too. (Another tab may have logged a row in between.) If that first part is no
 * longer in the history, the return is left out: it is not a new ad either. The later outcome wins.
 */
export function asAds(history: readonly EpisodeRecord[]): EpisodeRecord[] {
  const ads: EpisodeRecord[] = [];
  for (const e of history) {
    if (e.again !== true) {
      ads.push(e);
      continue;
    }
    // where only the end is known, it may have begun a minute earlier for every refresh
    const began = e.at - (e.durationMs ?? e.reloads * 60_000);
    let i = ads.length - 1;
    while (i >= 0) {
      const p = ads[i] as EpisodeRecord;
      if ((p.kind === 'post') === (e.kind === 'post') && (p.outcome === 'cleared' || p.outcome === 'timed-out') && began - p.at <= 300_000) break;
      i -= 1;
    }
    const prev = ads[i];
    if (prev === undefined) continue;
    ads[i] = {
      ...prev,
      at: e.at, // when it ended: a third return is measured from the second
      // a timeout is not a final result: the earlier one stands (as it does in the stats)
      outcome: e.outcome === 'timed-out' ? prev.outcome : e.outcome,
      reloads: prev.reloads + e.reloads,
      durationMs: prev.durationMs === null || e.durationMs === null ? null : prev.durationMs + e.durationMs,
      ...(e.backMs === undefined || prev.durationMs === null ? {} : { backMs: prev.durationMs + e.backMs }),
    };
  }
  // nothing but returns: the newest is then the ad this history knows of
  return ads.length > 0 ? ads : history.slice(-1);
}

export function summarize(logged: readonly EpisodeRecord[]): Summary {
  const history = asAds(logged);
  const count = (o: Outcome): number => history.filter((e) => e.outcome === o).length;
  const cleared = history.filter((e) => e.outcome === 'cleared');
  const attemptsList = history.filter(isAttempt);
  const byKind = (kind: AdKind): { attempts: number; cleared: number } => ({
    attempts: attemptsList.filter((e) => e.kind === kind).length,
    cleared: cleared.filter((e) => e.kind === kind).length,
  });
  // from when the video was back, where that was noted: the check after it is not part of the wait
  const secs = cleared.flatMap((e) => {
    const ms = e.backMs ?? e.durationMs;
    return ms === null ? [] : [ms / 1000];
  });
  const med = median(secs);
  return {
    episodes: history.length,
    attempts: attemptsList.length,
    cleared: cleared.length,
    timedOut: count('timed-out'),
    gaveUp: count('gave-up'),
    letItPlay: count('let-it-play'),
    playedOtherwise: count('skipped') + count('uncovered'),
    postRoll: count('post-roll'),
    adEnded: count('ad-ended'),
    covered: count('covered'),
    dodgeRate: attemptsList.length > 0 ? cleared.length / attemptsList.length : null,
    firstTryRate: cleared.length > 0 ? cleared.filter((e) => e.reloads <= 1).length / cleared.length : null,
    avgRefreshes:
      cleared.length > 0
        ? Math.round((cleared.reduce((sum, e) => sum + e.reloads, 0) / cleared.length) * 10) / 10
        : null,
    medianSeconds: med === null ? null : Math.round(med),
    byKind: { pre: byKind('pre'), mid: byKind('mid'), post: byKind('post') },
    left: count('left'),
    cutShort: attemptsList.filter((e) => e.outcome === 'left').length,
    days: history.length === 0 ? null : [day(Math.min(...history.map((e) => e.at))), day(Math.max(...history.map((e) => e.at)))],
    versions: [...new Set(history.map((e) => e.v ?? 'older'))],
  };
}

/** A date as the viewer's own calendar has it. */
const day = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** "2026-12-25" as "25 December 2026". */
export const dayInWords = (when: string | number): string => {
  const date = new Date(when);
  return Number.isNaN(date.getTime()) ? String(when) : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/** "a", "a and b", "a, b and c". */
const listed = (items: readonly string[], last = ' and '): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')}${last}${items.at(-1)}`);

/** One paste-able paragraph, for a "how is it going" message. Every count that is not nought is in it. */
export function summaryText(summary: Summary, version: string): string {
  const { episodes, attempts, cleared, days, versions, byKind, covered, postRoll, adEnded, left, timedOut, gaveUp } = summary;
  if (episodes === 0) return `There's nothing in the history of Nobody Asked ${version}.`;
  const known = versions.filter((v) => v !== 'older');
  const from = known.length === versions.length ? `${known.length === 1 ? 'version' : 'versions'} ${listed(known)}` : listed(['older versions', ...known]);
  const when = days === null ? '' : days[0] === days[1] ? ` on ${dayInWords(days[0])}` : ` from ${dayInWords(days[0]).replace(days[0].slice(0, 4) === days[1].slice(0, 4) ? / \d+$/ : '', '')} to ${dayInWords(days[1])}`;
  const parts = [`Nobody Asked ${version} met ${inWords(episodes)} ${episodes === 1 ? 'ad' : 'ads'}${when}, on ${from}.`];

  const all = cleared === attempts;
  const num = alike(attempts, cleared);
  if (attempts === summary.cutShort) parts.push("It hasn't dodged any.");
  else if (all) parts.push(attempts === 1 ? 'It tried to dodge one and got rid of it.' : `It tried to dodge ${inWords(attempts)} and got rid of them all.`);
  else if (attempts === 1) parts.push("It tried to dodge one, and it didn't work.");
  else parts.push(`It tried to dodge ${num(attempts)} and got rid of ${cleared === 0 ? 'none' : `${num(cleared)}, which is ${Math.round((cleared / attempts) * 100)}%`}.`);
  const usually = summary.medianSeconds === null ? '' : spokenTime(summary.medianSeconds);
  if (cleared === 1) parts.push(`That took ${refreshes(summary.avgRefreshes ?? 0)}${usually === '' ? '' : ` and ${usually}`}.`);
  else if (cleared > 1) {
    const first = Math.round((summary.firstTryRate ?? 0) * 100);
    const share = first === 0 ? 'None' : first === 100 ? 'Every one' : `${first}%`;
    parts.push(all ? `${share} left after one refresh.` : `${share === 'Every one' ? 'Every one that left' : `${share} of the ones that left`} took one refresh.`);
    parts.push(`On average it took ${refreshes(summary.avgRefreshes ?? 0)}${usually === '' ? '' : `, and usually ${usually}`}.`);
  }
  const places = ([['before the video', byKind.pre], [byKind.pre.attempts > 0 ? 'during it' : 'during the video', byKind.mid], ['at the end', byKind.post]] as const)
    .filter(([, k]) => k.attempts > 0)
    .map(([where, k], i) => `${where}${i === 0 ? ' it got rid of' : ''} ${k.cleared === 0 ? 'none' : inWords(k.cleared)} out of ${inWords(k.attempts)}`);
  if (places.length > 0) parts.push(`${sentence(places, ', and ')}.`);

  const letPlay = summary.letItPlay + summary.playedOtherwise;
  const were = (n: number): string => (n === 1 ? 'was' : 'were');
  const rest = [
    ...(letPlay > 0 ? [`you let ${inWords(letPlay)} play`] : []),
    ...(left > 0 ? [`${inWords(left)} ${were(left)} cut short`] : []),
    ...(adEnded > 0 ? [`${inWords(adEnded)} ${were(adEnded)} over before the next refresh`] : []),
    ...(postRoll > 0 ? [`${inWords(postRoll)} at the end ${were(postRoll)} left alone`] : []),
    ...(covered > 0 ? [`${inWords(covered)} ${were(covered)} covered`] : []),
    ...(timedOut > 0 ? [`the video didn't come back${episodes === 1 ? '' : ` after ${inWords(timedOut)} of them`}`] : []),
    ...(gaveUp > 0 ? [`it gave up on ${inWords(gaveUp)}`] : []),
  ];
  if (rest.length > 0) parts.push(`${sentence(rest, ' and ')}.`);
  return parts.join(' ');
}

/** The items as the start of a sentence. */
const sentence = (items: readonly string[], last: string): string => {
  return capital(listed(items, last));
};

/** The file a user can save and send: summary plus every logged episode. No personal data. */
export function exportHistory(history: readonly EpisodeRecord[], meta: { version: string; now: number }): string {
  return JSON.stringify(
    {
      app: 'Nobody Asked',
      format: 1,
      version: meta.version,
      exportedAt: isoTime(meta.now, 'unknown'),
      note: "It holds counts, times and one word for why an ad was only covered. There are no video titles, links or account details in it.",
      summary: summarize(history),
      episodes: history,
    },
    null,
    2,
  );
}
