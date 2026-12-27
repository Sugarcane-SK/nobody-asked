// A dry line in the popup, once, when the count of dodged ads passes a round number. Pure: the popup
// decides what to show from the count and the last milestone it showed (a number, nothing else).

import { MAX_COUNT } from './stats';
import { plainCount } from './words';

/** Where the last milestone shown is kept: a count, nothing else. Only the popup uses it, so it is not in the shared key list the page script carries. */
export const MILESTONE_KEY = 'milestone';

const STEPS = [500, 250, 100, 50, 25, 10] as const;

/** The round number most recently passed: 10, 25, 50, 100, 250, 500, 1,000, then every 1,000. */
export function highestMilestone(dodged: number): number | null {
  if (!Number.isFinite(dodged) || dodged < 10) return null;
  if (dodged >= 1000) return Math.floor(dodged / 1000) * 1000;
  return STEPS.find((step) => dodged >= step) ?? null;
}

/** A stored value is trusted only as a whole number that is not negative. */
export function parseMilestone(raw: unknown): number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= MAX_COUNT ? raw : 0;
}

/**
 * What to show now and what to remember. If several were passed, only the highest is shown. A count
 * below the remembered milestone shows nothing and changes nothing: the Reset stats button clears the
 * memory itself, so a lower count any other way (unreadable storage reads as zero) is not a reset.
 */
export function decideMilestone(dodged: number, seen: number): { show: number | null; keep: number } {
  const passed = highestMilestone(dodged);
  if (passed === null) return { show: null, keep: seen };
  if (passed < seen) return { show: null, keep: seen };
  return { show: passed > seen ? passed : null, keep: passed };
}

/** One line each in the popup, which has no room for more: Chrome cuts it off at 600 px. */
export const MILESTONE_LINES: readonly string[] = [
  "That's {n} gone. Nobody asked for them.",
  "That's {n} gone. The ads will manage.",
  "That's {n} gone. An advertiser is sulking.",
  "That's {n} gone. Do carry on.",
  "That's {n} gone. Still nobody asked.",
  "That's {n} gone. YouTube remains optimistic.",
];

/** With the real count: by the time the popup is opened there may be a few more than the round number. */
export function milestoneLine(dodged: number, rand: () => number): string {
  const line = MILESTONE_LINES[Math.min(MILESTONE_LINES.length - 1, Math.floor(rand() * MILESTONE_LINES.length))] ?? '';
  return line.replace('{n}', plainCount(dodged));
}
