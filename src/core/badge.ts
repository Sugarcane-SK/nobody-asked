// What the toolbar badge says. It is the extension's proof of life: without it a new user cannot
// tell whether anything is working until the first ad happens to appear.
//
//   switched off      -> "OFF" (grey)
//   on, nothing yet   -> "ON"  (green)
//   on, ads dodged    -> the running total (coral)

import type { Settings } from './settings';
import type { Stats } from './stats';

export interface Badge {
  text: string;
  color: string;
}

export const BADGE_COLORS = { off: '#6a6a78', on: '#13803f', count: '#c8283c' } as const;

/** A count that fits a badge's four characters: 7, 999, 1.5k, 12k. */
export function formatCount(n: number): string {
  const whole = Math.max(0, Math.floor(n));
  if (whole < 1000) return String(whole);
  if (whole < 10_000) return `${(Math.floor(whole / 100) / 10).toString().replace(/\.0$/, '')}k`;
  if (whole < 1_000_000) return `${Math.floor(whole / 1000)}k`;
  return '1M+';
}

export function badgeFor(settings: Settings, stats: Stats): Badge {
  if (!settings.enabled) return { text: 'OFF', color: BADGE_COLORS.off };
  if (stats.dodged <= 0) return { text: 'ON', color: BADGE_COLORS.on };
  return { text: formatCount(stats.dodged), color: BADGE_COLORS.count };
}
