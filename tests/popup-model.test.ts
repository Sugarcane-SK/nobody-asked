import { describe, expect, it } from 'vitest';
import type { LiveStatus } from '../src/core/live';
import { popupView } from '../src/core/popup-model';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { EMPTY_STATS } from '../src/core/stats';

const NOW = 1_000_000;
const withDodges = { ...EMPTY_STATS, dodged: 7, refreshes: 15, longestFight: 3 };
const live = (over: Partial<LiveStatus> = {}): LiveStatus => ({ phase: 'dodging', reloads: 1, at: NOW - 1000, ...over });

describe('popupView: the four main states', () => {
  it('first run: on, nothing dodged yet', () => {
    const v = popupView(DEFAULT_SETTINGS, EMPTY_STATS, null, false, NOW);
    expect(v).toMatchObject({ kind: 'first-run', statusText: "It's on, with nothing to dodge.", dot: 'ok', showFirstRun: true, dimmed: false });
    // the welcome page and guides tell a new viewer to press it, so it must be there from the start
    expect(v.skipNext.visible).toBe(true);
    expect(v.primary).toBeNull();
    // ...unless the user already armed it, in which case it must stay visible so it can be undone
    expect(popupView(DEFAULT_SETTINGS, EMPTY_STATS, null, true, NOW).skipNext.visible).toBe(true);
  });

  it('ready: on, has history, nothing in progress', () => {
    const v = popupView(DEFAULT_SETTINGS, withDodges, null, false, NOW);
    expect(v).toMatchObject({ kind: 'ready', showFirstRun: false, dimmed: false });
    expect(v.skipNext).toEqual({ visible: true, on: false, label: 'Let the next ad play' });
  });

  it('off: dimmed, says so plainly, offers to turn back on, hides the skip toggle', () => {
    const v = popupView({ ...DEFAULT_SETTINGS, enabled: false }, withDodges, null, false, NOW);
    expect(v).toMatchObject({ kind: 'off', statusText: "It's off. Ads play as normal.", dot: 'off', dimmed: true });
    expect(v.primary).toEqual({ label: 'Turn back on', action: 'turn-on' });
    expect(v.skipNext.visible).toBe(false);
  });

  it('off wins over a stale live status', () => {
    expect(popupView({ ...DEFAULT_SETTINGS, enabled: false }, withDodges, live(), false, NOW).kind).toBe('off');
  });
});

describe('popupView: an episode in progress', () => {
  it('dodging: the current try is one more than the refreshes done', () => {
    const v = popupView(DEFAULT_SETTINGS, withDodges, live({ phase: 'dodging', reloads: 1 }), false, NOW);
    expect(v).toMatchObject({ kind: 'dodging', statusText: "It's dodging an ad. Second go.", dot: 'busy' });
    expect(v.primary).toEqual({ label: 'Let this one play', action: 'let-this-play' });
    expect(v.skipNext.visible).toBe(false);
  });

  it('checking after a refresh: counts the refreshes already done', () => {
    const v = popupView(DEFAULT_SETTINGS, withDodges, live({ phase: 'awaiting', reloads: 1 }), false, NOW);
    expect(v.statusText).toBe("That's one refresh. Is it gone?");
    expect(v.primary).toBeNull(); // no ad on screen: nothing to let play
    expect(popupView(DEFAULT_SETTINGS, withDodges, live({ phase: 'awaiting', reloads: 3 }), false, NOW).statusText).toBe("That's three refreshes. Is it gone?");
  });

  it('says the real count however long the fight is', () => {
    expect(popupView(DEFAULT_SETTINGS, withDodges, live({ phase: 'dodging', reloads: 29 }), false, NOW).statusText).toBe("It's dodging an ad. 30th go.");
  });

  it('letting an ad play: calm status, no buttons', () => {
    const v = popupView(DEFAULT_SETTINGS, withDodges, live({ phase: 'letting-play' }), false, NOW);
    expect(v).toMatchObject({ kind: 'letting-play', statusText: 'You let this one play.', primary: null });
  });

  it('a stale status (closed tab) fades back to ready', () => {
    expect(popupView(DEFAULT_SETTINGS, withDodges, live({ at: NOW - 60_000 }), false, NOW).kind).toBe('ready');
  });

  it('an idle status is just "ready"', () => {
    expect(popupView(DEFAULT_SETTINGS, withDodges, live({ phase: 'idle' }), false, NOW).kind).toBe('ready');
  });
});

describe('popupView: the one-shot "let the next ad play"', () => {
  it('shows the armed state and how to undo it', () => {
    const v = popupView(DEFAULT_SETTINGS, withDodges, null, true, NOW, true, '2:35 pm');
    expect(v.skipNext).toEqual({ visible: true, on: true, label: 'The next ad will play if it turns up before 2:35 pm. Undo' });
  });
});

describe('popupView: refreshes spent but nothing dodged', () => {
  it('shows the numbers instead of claiming nothing has happened', () => {
    const v = popupView(DEFAULT_SETTINGS, { ...EMPTY_STATS, refreshes: 4, gaveUp: 1 }, null, false, NOW);
    expect(v).toMatchObject({ kind: 'ready', showFirstRun: false });
    expect(v.skipNext.visible).toBe(true);
  });
});

describe('popupView: "mute and cover"', () => {
  const coverOn = { ...DEFAULT_SETTINGS, mode: 'cover' as const };

  it('covering: says so, promises no refresh, and offers the way out', () => {
    const v = popupView(coverOn, EMPTY_STATS, live({ phase: 'covering', reloads: 0 }), false, NOW);
    expect(v).toMatchObject({ kind: 'covering', statusText: "There's an ad, muted and covered.", dot: 'busy' });
    expect(v.primary).toEqual({ label: 'Let this one play', action: 'let-this-play' });
    expect(v.skipNext.visible).toBe(false);
  });

  it('covered ads count as something having happened, so "let the next ad play" is offered', () => {
    const v = popupView(coverOn, { ...EMPTY_STATS, covered: 1 }, null, false, NOW);
    expect(v).toMatchObject({ kind: 'ready', showFirstRun: false });
    expect(v.skipNext.visible).toBe(true);
  });
});
