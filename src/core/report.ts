// "Report a problem": plain text the user can paste into a message. It is built only from counts, settings, the version
// and why an ad was only covered. No video titles, links, account details or pack contents.

import { BUILT_IN_PACKS } from './roasts';
import { dayInWords, isoTime, outcomeText, summarize, summaryText, type EpisodeRecord } from './history';
import type { Settings } from './settings';
import { spokenTime } from './stats';
import { capital, inWords, refreshes } from './words';

export const REPORT_EPISODES = 10;

const WHERE = { pre: 'before the video', mid: 'during the video', post: 'at the end' } as const;

/** The settings that can matter to a bug, in sentences. */
function settingsText(s: Settings): string {
  const wait = s.refreshWait === 'read' ? 'long enough to read the roast' : s.refreshWait === 500 ? 'half a second' : spokenTime(s.refreshWait / 1000);
  const limit = refreshes(s.maxReloads);
  // the pack by the name on the screen; one of the viewer's own is never named after what they typed
  const pack = BUILT_IN_PACKS.find((p) => p.id === s.packChoice)?.pack.name ?? 'My own';
  return [
    `It's switched ${s.enabled ? 'on' : 'off'} and set to ${s.mode === 'cover' ? '"Mute and cover"' : '"Refresh"'}.`,
    `In full screen it's set to ${s.inFullScreen === 'cover' ? 'stay there' : 'refresh anyway'}.`,
    s.mode === 'cover'
      ? `If it did refresh, it would ${s.refreshWait === 0 ? 'not wait' : `wait ${wait}`} first and give up after ${limit}.`
      : `It ${s.refreshWait === 0 ? "doesn't wait" : `waits ${wait}`} before a refresh and gives up after ${limit}.`,
    `Ads in private windows ${s.countPrivate ? 'are' : "aren't"} counted, the chirp is ${s.sound ? 'on' : 'off'} and the roast pack is "${pack}".`,
  ].join(' ');
}

/** One ad. Whatever was not measured is left out. */
function adText(e: EpisodeRecord): string {
  const iso = isoTime(e.at, '');
  const at = iso === '' ? 'No idea when' : `${dayInWords(e.at)}, ${iso.split('T')[1]?.slice(0, 8)} UTC`;
  const chosen = ', as you chose in Settings';
  const what =
    e.outcome === 'post-roll' ? 'left alone'
    : e.why !== 'mode' ? outcomeText(e)
    : e.outcome === 'uncovered' ? `covered${chosen}, and then you let it play`
    : outcomeText(e) + chosen;
  const joint = e.outcome === 'cleared' ? ' ' : ', ';
  const tries = e.reloads > 0 ? `${joint}after ${refreshes(e.reloads)}` : ['covered', 'uncovered', 'post-roll', 'skipped'].includes(e.outcome) ? '' : `${joint}before any refresh`;
  // not known when it was switched on during an ad; until 0.14.1 one left alone at the end was logged as in the middle
  const where = e.why === 'switched-on' ? '' : `${e.outcome === 'post-roll' ? WHERE.post : WHERE[e.kind]}, `;
  const withCheck = e.backMs === undefined || e.backMs === e.durationMs ? '' : `${spokenTime(e.backMs / 1000)}, or `;
  const off = e.resumeDeltaSec;
  return [
    `${at}. ${capital(`${where}${what}${tries}`)}.${e.again === true ? ' It was the same ad back again.' : ''}`,
    ...(e.durationMs === null ? [] : [`That took ${withCheck}${spokenTime(e.durationMs / 1000)}${withCheck === '' ? '' : ' with the check'}.`]),
    ...(e.adSeconds === null ? [] : [`The ad was ${spokenTime(e.adSeconds)} long.`]),
    ...(off === null ? [] : [off === 0 ? 'The video came back exactly where it was.' : `The video came back ${Math.abs(off) === 1 ? 'a second' : `${Math.abs(off)} seconds`} ${off > 0 ? 'ahead' : 'behind'}.`]),
  ].join(' ');
}

export function problemReport(input: {
  version: string;
  browser: string;
  settings: Settings;
  history: readonly EpisodeRecord[];
}): string {
  const { version, browser, settings, history } = input;
  const recent = history.slice(-REPORT_EPISODES).reverse().map(adText);
  return [
    `This is Nobody Asked ${version} in ${browser}.`,
    settingsText(settings),
    summaryText(summarize(history), version),
    ...(recent.length === 0 ? [] : ['', recent.length === 1 ? 'The last ad:' : `The last ${inWords(recent.length)} ads, newest first:`, ...recent]),
    '',
    'What happened? Your own words are fine:',
  ].join('\n');
}
