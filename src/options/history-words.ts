// The dodge history in sentences (0.15.8): what the summary says, as a person would say it. Pure, so every case can
// be tested. The wording was agreed with the owner.

import { BECAUSE } from '../core/cover-reason';
import { MAX_EPISODES, type EpisodeRecord, type Summary } from '../core/history';
import { spokenTime } from '../core/stats';
import { alike, ordinal, refreshes } from '../core/words';

export interface HistoryWords {
  /** The big number. */
  count: string;
  /** What it counts, straight after it. */
  headline: string;
  main: string;
  /** The quieter line, or '' where there is nothing to add. */
  detail: string;
}

/** `log` is what was summed up: once it is full, older ads have dropped off it. */
export function historyWords(sum: Summary, log: readonly EpisodeRecord[]): HistoryWords {
  const { episodes, attempts, cleared, cutShort, firstTryRate, avgRefreshes, medianSeconds } = sum;
  const ads = episodes === 1 ? 'ad' : 'ads';
  const words = (main: string, detail = ''): HistoryWords => ({
    count: String(episodes),
    headline: log.length >= MAX_EPISODES ? `recent ${ads}. Nobody asked.` : `${ads} turned up. Nobody asked.`,
    main,
    detail,
  });

  if (attempts === cutShort) {
    // nothing came of any of them, but one that was refreshed and then cut short was tried
    const verb = log.some((e) => e.reloads > 0) ? "hasn't dodged" : "hasn't tried to dodge";
    return words(`It ${verb} ${episodes === 1 ? 'it' : 'any of them'}.`);
  }
  const num = alike(attempts, cleared, cutShort);
  const other = attempts - cleared - cutShort;
  const gone = cleared === 0 ? 'none' : num(cleared);
  // (with some gone and some cut short, the ones that are neither would go unmentioned)
  const gotRid =
    cutShort > 0
      ? `It tried to dodge ${num(attempts)}. It got rid of ${gone}, and ${num(cutShort)} ${cutShort === 1 ? 'was' : 'were'} cut short.${cleared > 0 && other > 0 ? ` Nothing came of the other ${num(other)}.` : ''}`
      : `It tried to dodge ${num(attempts)} and got rid of ${gone}.`;
  if (cleared === 0) return words(episodes === 1 ? "It tried to dodge it, and it didn't work." : gotRid);

  const all = cleared === attempts;
  const result =
    episodes === 1
      ? "It tried to dodge it, and it's gone."
      : attempts === 1
        ? "It tried to dodge one of them, and that one's gone."
        : all
          ? 'Every one it tried to dodge is gone.'
          : gotRid;
  const lead = cleared === 1 ? (all ? 'That took' : cutShort > 0 ? 'The dodge took' : 'That one took') : all ? 'That usually takes' : 'A dodge usually takes';
  const main = medianSeconds === null ? result : `${result} ${lead} ${spokenTime(medianSeconds)}.`;

  if (cleared === 1) return words(main, `It took ${refreshes(avgRefreshes ?? 0)}.`);
  if (firstTryRate === 1) return words(main, `${all ? 'Every one' : 'Every one that left'} took the hint after one refresh.`);
  const first = Math.round((firstTryRate ?? 0) * 100);
  const share = first === 0 ? 'None' : `${first}%`;
  const quick = all ? `${share} left after one refresh.` : `${share} of the ones that left took one refresh.`;
  // (an average that rounds to 1 shows nobody being stubborn)
  return words(main, avgRefreshes === 1 ? quick : `${quick} The average is ${avgRefreshes}, because some ads can't take a hint.`);
}

/** Where it played, where that is known. Until 0.14.1 an ad left alone at the end was logged as one in the middle. */
const placeOf = (e: EpisodeRecord): string =>
  e.why === 'switched-on' ? '' : ` ${e.outcome === 'post-roll' ? 'at the end' : { pre: 'before the video', mid: 'during the video', post: 'at the end' }[e.kind]}`;

/** One ad in the diary: what became of it, and a quieter line about the ad. What was not measured is left out. */
export function adWords(e: EpisodeRecord): { what: string; about: string } {
  const after = e.reloads > 0 ? ` after ${refreshes(e.reloads)}` : '';
  const because = e.why === undefined || e.why === 'mode' ? '' : ` because ${BECAUSE[e.why]}`;
  const what: Record<EpisodeRecord['outcome'], string> = {
    cleared: `Gone${after}.`,
    'timed-out': `The video didn't come back${after}.`,
    'gave-up': `Gave up${after}.`,
    'let-it-play': `You let this one play${after}.`,
    skipped: "You'd already said to let this one play.",
    'post-roll': 'Left alone.',
    // the ad ran out or was skipped by hand: the log does not know which
    'ad-ended': `It was over before the ${ordinal(e.reloads + 1)} refresh.`,
    covered: because !== '' ? `Covered${after},${because}.` : `${after === '' ? 'Muted and covered' : `Covered${after},`} until it was over.`,
    uncovered: `Covered${after}${because}, then you let it play.`,
    // another video, a reload by hand, or switched off: the log does not know which
    left: `Cut short${after}.`,
  };

  const length = Math.round(e.adSeconds ?? 0);
  const where = placeOf(e);
  const ad =
    length < 1 ? `An ad${where}.`
    : length >= 60 ? `An ad${where}, ${spokenTime(length)} long.`
    : `${[8, 11, 18].includes(length) ? 'An' : 'A'} ${length}-second ad${where}.`;
  // a dodge is over when the video is back, as the cover and the summary count it
  const took = Math.round(((e.outcome === 'cleared' ? e.backMs : undefined) ?? e.durationMs ?? 0) / 1000);
  const time =
    // (cut short may be logged long after it was: when the tab is opened again)
    took < 1 || e.outcome === 'left' ? ''
    : e.outcome === 'covered' && e.reloads === 0 ? ` It was hidden for ${spokenTime(took)}.`
    : e.outcome === 'ad-ended' ? ` That was ${spokenTime(took)} after it turned up.`
    : e.outcome === 'timed-out' || e.outcome === 'gave-up' ? ` It tried for ${spokenTime(took)}.`
    : ` It took ${spokenTime(took)}.`;
  return { what: `${e.again === true ? 'The same ad came back. ' : ''}${what[e.outcome]}`, about: ad + time };
}

const known = (at: number): Date | null => {
  const when = new Date(at);
  return Number.isNaN(when.getTime()) ? null : when;
};

/** The day an ad is listed under. */
export function dayWords(at: number, now: number): string {
  const when = known(at);
  if (when === null) return 'Some other day';
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (when.toDateString() === today.toDateString()) return 'Today';
  if (when.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return when.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', ...(when.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) });
}

export const timeWords = (at: number): string => known(at)?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) ?? '';
