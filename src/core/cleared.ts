// When the viewer last cleared the history or reset the stats. Settings and the page script can't take turns at
// writing (a lock belongs to one site), so an ad being saved at that very moment would put the old list back. This
// note settles it: whoever saves next throws out what is older, and nobody shows it meanwhile. One note for each of
// the two: sharing one, a Clear and a Reset close together undid each other's.

import { parseHistory, type EpisodeRecord } from './history';
import { EMPTY_STATS, parseStats, type Stats } from './stats';

/** Where the note about `key` is kept: KEYS.historyCleared, KEYS.statsCleared. */
export const clearedKey = (key: string): string => `${key}Cleared`;

/** The time in a note, or 0 where there is none or it can't be read. */
export const clearedAt = (note: unknown): number => (typeof note === 'number' && Number.isFinite(note) && note > 0 ? note : 0);

export const historySince = (log: EpisodeRecord[], at: number): EpisodeRecord[] => (at === 0 ? log : log.filter((e) => e.at > at));

/** Totals can't be split by date: ones that were begun before the reset go as a whole. */
export const statsSince = (stats: Stats, at: number): Stats => (at === 0 || (stats.since !== null && stats.since > at) ? stats : EMPTY_STATS);

/** The same, for somebody who only reads. A time still to come (the clock was ahead) hides nothing. */
const past = (note: unknown): number => (clearedAt(note) > Date.now() ? 0 : clearedAt(note));
export const readHistory = (raw: unknown, note: unknown): EpisodeRecord[] => historySince(parseHistory(raw), past(note));
export const readStats = (raw: unknown, note: unknown): Stats => statsSince(parseStats(raw), past(note));
