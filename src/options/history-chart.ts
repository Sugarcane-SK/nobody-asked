// The chart in Dodge History: its rows, and the sentence under it. Pure, so every case can be tested.

import { asAds, type EpisodeRecord } from '../core/history';
import { capital, inWords } from '../core/words';

export interface ChartRow {
  name: string;
  ads: number;
}

const gone = (from: number, to: number) => (e: EpisodeRecord): boolean => e.outcome === 'cleared' && e.reloads >= from && e.reloads <= to;

/** The row for whatever fits in no other. */
export const COMPLICATED = "It's complicated";

/** An ad is counted in the first row it fits, and the last one takes the rest: they add up to every ad. */
const ROWS: readonly [name: string, fits: (e: EpisodeRecord) => boolean][] = [
  ['Took the hint', gone(0, 1)],
  ['Had to be told twice', gone(2, 2)],
  ['Gone in 3 to 9 goes', gone(3, 9)],
  ['Gone in 10 or more. Really.', gone(10, Infinity)],
  ['Covered until it ended', (e) => e.outcome === 'covered'],
  ['You let it in', (e) => e.outcome === 'let-it-play' || e.outcome === 'skipped' || e.outcome === 'uncovered'],
  // cut short, over before the next refresh, given up on, the video never came back, or (old logs) left alone at the end
  [COMPLICATED, () => true],
];

const adsIn = (log: readonly EpisodeRecord[]): EpisodeRecord[] => (log.length === 0 ? [] : asAds(log));

/** A row nothing fits in is left out. */
export function chartRows(log: readonly EpisodeRecord[]): ChartRow[] {
  const rows = ROWS.map(([name]) => ({ name, ads: 0 }));
  for (const e of adsIn(log)) (rows[ROWS.findIndex(([, fits]) => fits(e))] as ChartRow).ads += 1;
  return rows.filter((r) => r.ads > 0);
}

/** The odd fact or two under the chart, or '' where there is none. */
export function chartAside(log: readonly EpisodeRecord[]): string {
  const ads = adsIn(log);
  // (before 0.14.1, an ad left alone at the end was logged as 'mid')
  const midway = ads.filter((e) => e.kind === 'mid' && e.outcome !== 'post-roll').length;
  const late = ads.filter((e) => new Date(e.at).getHours() < 5).length;
  const said = [
    ...(midway === 0 ? [] : [`${inWords(midway)} barged in mid-video`]),
    ...(late === 0 ? [] : [`${inWords(late)} ${late === 1 ? 'was' : 'were'} up past midnight`]),
  ];
  return said.length === 0 ? '' : `${capital(said.join(', and '))}.`;
}
