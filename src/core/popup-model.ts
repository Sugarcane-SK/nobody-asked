// The popup's brain, as a pure function: given the settings, stats and live status, decide what to
// show. The page just draws this, so every state can be tested without a browser.

import { isLive, type LiveStatus } from './live';
import type { Settings } from './settings';
import type { Stats } from './stats';
import { capital, ordinal, refreshes } from './words';

export type PopupKind = 'off' | 'first-run' | 'ready' | 'dodging' | 'covering' | 'letting-play';

export interface PopupView {
  kind: PopupKind;
  statusText: string;
  /** Colour of the status dot. */
  dot: 'ok' | 'busy' | 'off';
  /** The one big button, if any. */
  primary: { label: string; action: 'turn-on' | 'let-this-play' } | null;
  /** The quiet "let the next ad play" toggle: hidden unless it makes sense. */
  skipNext: { visible: boolean; on: boolean; label: string };
  /** Show the "nothing yet" tip instead of the big number. */
  showFirstRun: boolean;
  /** Dim the numbers (the extension is off). */
  dimmed: boolean;
}

export function popupView(
  settings: Settings,
  stats: Stats,
  live: LiveStatus | null,
  skipNext: boolean,
  now: number,
  /** Did the page script in this tab answer? true also while that is not known. */
  here = true,
  /** The time of day a pressed "let the next ad play" runs out, as words. */
  skipUntil = '',
  /** The popup was not opened over the window it speaks of. */
  elsewhere = false,
  /** Opened over a private window: its pages say nothing, so nothing is known about it. null: the browser has not said yet. */
  quiet: boolean | null = false,
): PopupView {
  const hiddenSkip = { visible: false, on: false, label: '' };

  if (!settings.enabled) {
    return {
      kind: 'off',
      statusText: "It's off. Ads play as normal.",
      dot: 'off',
      primary: { label: 'Turn back on', action: 'turn-on' },
      skipNext: hiddenSkip,
      showFirstRun: false,
      dimmed: true,
    };
  }

  if (quiet === false && isLive(live, now)) {
    // (worded to be true whichever window answered)
    const where = elsewhere ? " It's in one of your YouTube windows." : '';
    if (live.phase === 'letting-play') {
      return {
        kind: 'letting-play',
        statusText: 'You let this one play.',
        dot: 'ok',
        primary: null,
        skipNext: hiddenSkip,
        showFirstRun: false,
        dimmed: false,
      };
    }
    if (live.phase === 'covering') {
      return {
        kind: 'covering',
        statusText: `There's an ad, muted and covered.${where}`,
        dot: 'busy',
        primary: { label: 'Let this one play', action: 'let-this-play' },
        skipNext: hiddenSkip,
        showFirstRun: false,
        dimmed: false,
      };
    }
    // 'dodging': a refresh is about to happen (the current try is reloads + 1);
    // 'awaiting': the page just reloaded and is checking (reloads refreshes done).
    const done = live.phase === 'dodging' ? live.reloads + 1 : live.reloads;
    return {
      kind: 'dodging',
      statusText:
        live.phase === 'dodging' ? `It's dodging an ad. ${capital(ordinal(done))} go.${where}` : `That's ${refreshes(done)}. Is it gone?${where}`,
      dot: 'busy',
      // only while an ad is on screen; during the check there is nothing to let play
      primary: live.phase === 'dodging' ? { label: 'Let this one play', action: 'let-this-play' } : null,
      skipNext: hiddenSkip,
      showFirstRun: false,
      dimmed: false,
    };
  }

  // refreshes spent on an ad that won still count as something having happened
  const nothingYet = stats.dodged === 0 && stats.refreshes === 0 && stats.gaveUp === 0 && stats.covered === 0;
  return {
    kind: nothingYet ? 'first-run' : 'ready',
    // (Not a YouTube tab, or one opened before the extension was installed or updated, or kept from it: it cannot tell which.)
    statusText: here
      ? quiet === null
        ? "It's on."
        : quiet
        ? "It's on. What happens in a private window stays there, so there's no news here. The button on the cover still works."
        : "It's on, with nothing to dodge."
      : "It's on, but not in this tab. If this is YouTube, refresh the page.",
    dot: here ? 'ok' : 'off',
    primary: null,
    skipNext: {
      // offered from the first run: the welcome page and the guides tell a new viewer to press it
      visible: true,
      on: skipNext,
      label: skipNext ? `The next ad will play${skipUntil === '' ? '' : ` if it turns up before ${skipUntil}`}. Undo` : 'Let the next ad play',
    },
    showFirstRun: nothingYet,
    dimmed: false,
  };
}
