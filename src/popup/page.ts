// The toolbar popup. It answers "is it on, and is it working?" at a glance and hands everything
// else to the options page. All the deciding is in core/popup-model.ts; this file only draws that
// view and turns clicks into storage writes. Every string reaches the DOM as text.

import { parseFlag, SKIP_MAX_AGE_MS, isElsewhere, parseLive, pickAnswer, type LiveStatus } from '../core/live';
import { plainCount } from '../core/words';
import { decideMilestone, MILESTONE_KEY, milestoneLine, parseMilestone } from '../core/milestones';
import { popupView, type PopupView } from '../core/popup-model';
import { BUILT_IN_PACKS } from '../core/roasts';
import { parseCustomPack, parseSettings, type PackChoice, type Settings } from '../core/settings';
import { readStats } from '../core/cleared';
import { UNDONE } from '../core/skip-desk';
import type { Stats } from '../core/stats';
import { KEYS, type KeyValueStore } from '../core/storage';
import { el, oncePerPress } from '../ui/dom';
import { showTheme } from '../ui/theme';

export interface PopupDeps {
  store: KeyValueStore;
  /** Open the options page, optionally scrolled to a section (for example "stats"). */
  openOptions(anchor?: string): void;
  openWelcome(): void;
  version: string;
  /** Was it opened over a private window? */
  isPrivate?(): Promise<boolean>;
  now?: () => number;
  /** When it was opened (ms): on a slow computer well before any of this runs. */
  openedAt?: number;
  /** Picks the milestone line. Defaults to Math.random. */
  rand?: () => number;
}

/** How often the popup re-checks whether a live episode has gone stale. */
const REFRESH_MS = 2000;
/** How long the page script in this tab has to answer before the popup says that nobody did. */
const ANSWER_MS = 700;
/** How long nothing is drawn while the browser is asked whether the window is private. */
const ASKING_MS = 300;


/** Mounts the popup and returns a function that stops its timer. */
export async function mountPopup(doc: Document, deps: PopupDeps): Promise<() => void> {
  const root = doc.getElementById('app');
  if (root === null) throw new Error('popup: #app not found');
  const now = deps.now ?? Date.now;
  // A private window's pages say nothing, and what other windows say is no use there.
  // First, so that nothing saved meanwhile is missed. A browser that won't say is no reason to show nothing: until it does
  // (null) there is only no news, and no ad to let play. It could be another window's (a review, 27 December 2026).
  const asked = deps.isPrivate?.().catch(() => null);
  let privateWindow: boolean | null = asked === undefined ? false : await Promise.race([asked, new Promise<null>((r) => setTimeout(r, ASKING_MS, null))]);

  const saved = await deps.store.get([KEYS.settings, KEYS.stats, KEYS.live, KEYS.skipNext, KEYS.customPack, KEYS.statsCleared, MILESTONE_KEY]).catch(() => null);
  if (saved === null) {
    root.textContent = "It can't read your settings. Close this and open it again.";
    return () => {};
  }
  let settings: Settings = parseSettings(saved[KEYS.settings]);
  showTheme(doc, settings.theme);
  let cleared: unknown = saved[KEYS.statsCleared];
  let stats: Stats = readStats(saved[KEYS.stats], cleared);
  const openedAt = deps.openedAt ?? now();
  let live: LiveStatus | null = parseLive(saved[KEYS.live]);
  // Said before the popup was opened: nothing to go by where it comes from some other window, or one that may be gone
  if (live?.phase === 'idle' || isElsewhere(live, openedAt)) live = null;
  let skipAt: unknown = saved[KEYS.skipNext];
  let hasCustomPack = parseCustomPack(saved[KEYS.customPack]) !== null;
  let problem: string | null = null;
  /** Has the page script in this tab answered? null = not known yet. */
  let here: boolean | null = null;
  /** Some page reported since the popup was opened. In an ordinary window that will do for an answer. */
  let reported = false;

  // A round number passed since the popup was last opened gets one dry line. Decided once, here, so it
  // stays put while the popup is open; remembered afterwards, and a failed save is not worth an error.
  // Over a private window there's no room for it beside the longer message, so it waits for another time.
  const seenBefore = parseMilestone(saved[MILESTONE_KEY]);
  const verdict = decideMilestone(stats.dodged, seenBefore);
  const milestoneText = verdict.show === null ? null : milestoneLine(stats.dodged, deps.rand ?? Math.random);
  // (nor until the browser has said which it is)
  const rememberMilestone = (): void => {
    if (verdict.keep !== seenBefore && privateWindow === false) void (async () => deps.store.set({ [MILESTONE_KEY]: verdict.keep }))().catch(() => {});
  };
  rememberMilestone();

  const write = async (items: Record<string, unknown>, undo?: () => void): Promise<void> => {
    try {
      await deps.store.set(items);
      problem = null;
    } catch {
      undo?.();
      problem = "That didn't save. Have another go.";
      render();
    }
  };

  /**
   * Settings written here whose event has not come back yet. On a slow computer the event of one press arrives after the
   * next press: taken as news, it put the switch back for a moment. Only the last of our own is, or somebody else's.
   */
  let onTheirWay: string[] = [];
  let stored = JSON.stringify(settings);
  const isOldNews = (value: unknown): boolean => {
    stored = JSON.stringify(parseSettings(value));
    onTheirWay.splice(0, onTheirWay.indexOf(stored) + 1);
    return onTheirWay.length > 0;
  };
  const writeSettings = (undo: () => void): void => {
    const json = JSON.stringify(settings);
    if (json !== (onTheirWay.at(-1) ?? stored)) onTheirWay.push(json); // (writing the same again brings no event)
    void write({ [KEYS.settings]: settings }, () => {
      onTheirWay = onTheirWay.filter((w) => w !== json);
      undo();
    });
  };

  const setEnabled = (enabled: boolean): void => {
    const before = settings.enabled;
    settings = { ...settings, enabled };
    render();
    writeSettings(() => (settings = { ...settings, enabled: before }));
  };

  /** One line of the ledger: label, dotted leader, figure. */
  const row = (label: string, id: string, value: string): HTMLElement =>
    el(doc, 'div', { class: 'row' }, el(doc, 'span', {}, label), el(doc, 'i', { class: 'leader', 'aria-hidden': 'true' }), el(doc, 'b', { id }, value));

  // The status line is a live region. It is made once and only its text changes: a live region that
  // is thrown away and rebuilt on every render is announced unreliably, or again and again.
  const statusDot = el(doc, 'i', { class: 'dot' });
  const statusWords = doc.createTextNode('');
  const statusLine = el(doc, 'div', { class: 'status', id: 'status', role: 'status', 'aria-live': 'polite', tabindex: '-1' }, statusDot, statusWords);
  // everything around it is redrawn; these wrappers take no part in the layout
  const slot = (): HTMLElement => el(doc, 'div', { class: 'slot' });
  const [above, numbers, doing, below] = [slot(), slot(), slot(), slot()];
  oncePerPress(doing);
  // one slip: does it work, what has it done, and the one thing to press
  root.replaceChildren(above, el(doc, 'div', { class: 'slip' }, statusLine, numbers, doing), below);

  const coverMode = (): boolean => settings.mode === 'cover';
  /** For somebody who only covers ads, "0 ads dodged" says nothing: the covered ones are the big number. */
  const coveredOnly = (): boolean => coverMode() && stats.dodged === 0;
  const headline = (): HTMLElement => (coveredOnly() ? row('Ads covered', 'count', plainCount(stats.covered)) : row('Ads dodged', 'count', plainCount(stats.dodged)));
  /** Covered ads get their own line, shown once there is one or while that mode is on. Never added to "ads dodged". */
  const coveredRow = (): HTMLElement[] =>
    !coveredOnly() && (stats.covered > 0 || coverMode()) ? [row('Covered, not dodged', 'covered', plainCount(stats.covered))] : [];

  function drawBody(view: PopupView): { top: HTMLElement[]; figures: HTMLElement[]; action: HTMLElement[]; bottom: HTMLElement[] } {
    let parts: HTMLElement[] = [];

    // header: mark, name, master switch
    const switchInput = el(doc, 'input', { id: 'enabled', type: 'checkbox' });
    switchInput.checked = settings.enabled;
    switchInput.addEventListener('change', () => setEnabled(switchInput.checked));
    parts.push(
      el(
        doc,
        'div',
        { class: 'head' },
        el(doc, 'span', { class: view.dimmed ? 'logo-n off' : 'logo-n', 'aria-hidden': 'true' }),
        el(doc, 'h1', { class: 'wordmark' }, 'Nobody Asked', el(doc, 'span', { class: 'stop' }, '.')),
        el(doc, 'label', { class: 'power' }, 'Dodge ads', el(doc, 'span', { class: 'switch' }, switchInput, el(doc, 'span', {}))),
      ),
    );

    const top = parts;
    parts = [];
    // the numbers, set out like a receipt: or the first-run tip
    if (view.showFirstRun) {
      parts.push(
        el(
          doc,
          'div',
          { class: 'empty-tip', id: 'first-run' },
          headline(),
          ...coveredRow(),
          el(
            doc,
            'p',
            {},
            privateWindow === null
              ? 'Nothing yet.'
              : privateWindow
              ? "Nothing yet. Ads in private windows aren't counted."
              : coverMode()
                ? 'Nothing yet. Put a YouTube video on, and the first ad it covers shows up here.'
                : 'Nothing yet. Put a YouTube video on, and the first ad it dodges shows up here.',
          ),
        ),
      );
    } else {
      parts.push(
        el(
          doc,
          'div',
          { class: view.dimmed ? 'hero ledger dimmed' : 'hero ledger' },
          headline(),
          ...(coveredOnly() && stats.refreshes === 0
            ? []
            : [
                row('Refreshes it took', 'refreshes', plainCount(stats.refreshes)),
                row('Longest argument', 'longest', `${plainCount(stats.longestFight)} ${stats.longestFight === 1 ? 'refresh' : 'refreshes'}`),
              ]),
          ...coveredRow(),
          ...(milestoneText === null || privateWindow !== false ? [] : [el(doc, 'p', { class: 'milestone', id: 'milestone' }, milestoneText)]),
        ),
      );
    }

    const figures = parts;
    parts = [];
    if (problem !== null) parts.push(el(doc, 'p', { class: 'problem', id: 'problem', role: 'alert' }, problem));

    // the one action that makes sense right now
    const actions = el(doc, 'div', { class: 'actions' });
    // a first-time viewer sees what it does before being offered a way to let an ad play
    if (view.showFirstRun) {
      const demo = el(doc, 'button', { id: 'demo-link', type: 'button', class: 'btn primary block' }, 'Watch the 10-second demo');
      demo.addEventListener('click', () => deps.openWelcome());
      actions.append(demo);
    }
    if (view.primary !== null) {
      const action = view.primary.action;
      // red is for what you came for: it doesn't ask you to let an ad in
      const b = el(doc, 'button', { id: action === 'turn-on' ? 'turn-on' : 'let-this-play', type: 'button', class: action === 'turn-on' ? 'btn primary block' : 'btn block' }, view.primary.label);
      b.addEventListener('click', () => {
        if (action === 'turn-on') setEnabled(true);
        else void write({ [KEYS.command]: { kind: 'let-it-play', at: now(), ...(live?.tab === undefined ? {} : { tab: live.tab }) } });
      });
      actions.append(b);
    } else if (view.skipNext.visible) {
      const b = el(doc, 'button', { id: 'skip-next', type: 'button', class: view.skipNext.on ? 'btn ghost block on' : 'btn ghost block' }, view.skipNext.label);
      b.addEventListener('click', () => {
        const before = skipAt;
        skipAt = view.skipNext.on ? UNDONE : now();
        render();
        void write({ [KEYS.skipNext]: skipAt }, () => (skipAt = before));
      });
      actions.append(b);
    }
    // it lasts as long as the ad: say something in the room the button left
    if (view.kind === 'letting-play') actions.append(el(doc, 'p', {}, "It's back to work on the next one."));
    parts.push(actions);
    const action = parts;
    parts = [];

    // roast pack: a real <select>, so any number of packs fits and keyboards just work
    if (!view.dimmed) {
      const select = el(doc, 'select', { id: 'pack', 'aria-label': 'Roasts' });
      for (const { id, pack } of BUILT_IN_PACKS) select.append(el(doc, 'option', { value: id }, pack.name));
      const mine = el(doc, 'option', { value: 'custom' }, hasCustomPack ? 'My own' : 'My own (not saved yet)');
      mine.disabled = !hasCustomPack;
      select.append(mine);
      // show the pack that really runs: "custom" with no readable pack falls back to the mild one
      // (resolvePack). The stored choice is not changed by looking.
      select.value = settings.packChoice === 'custom' && !hasCustomPack ? 'mild' : settings.packChoice;
      select.addEventListener('change', () => {
        const before = settings.packChoice;
        settings = { ...settings, packChoice: select.value as PackChoice };
        render();
        writeSettings(() => (settings = { ...settings, packChoice: before }));
      });
      // not a <label>: that made the word and the empty space beside it open the list too
      parts.push(el(doc, 'div', { class: 'pack' }, el(doc, 'span', {}, 'Roasts'), select));
    }

    // footer
    const statsLink = el(doc, 'button', { id: 'link-stats', type: 'button', class: 'link' }, 'Stats & Sharing');
    statsLink.addEventListener('click', () => deps.openOptions('stats'));
    const options = el(doc, 'button', { id: 'link-settings', type: 'button', class: 'link' }, 'Settings');
    options.addEventListener('click', () => deps.openOptions());
    parts.push(el(doc, 'div', { class: 'foot' }, statsLink, options, el(doc, 'span', { id: 'version' }, `v${deps.version}`)));

    return { top, figures, action, bottom: parts };
  }

  /** What is on screen now, so an unchanged popup is left alone. */
  let drawn = '';
  /** The keyboard is on the status line, waiting for "Let this one play" to come back. */
  let parked = false;

  function render(): void {
    const skipOn = parseFlag(skipAt, now());
    const skipUntil = skipOn ? new Date(Number(skipAt) + SKIP_MAX_AGE_MS).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
    const view = popupView(settings, stats, live, skipOn, now(), here !== false, skipUntil, isElsewhere(live, openedAt), privateWindow);
    // Rebuilding replaces every control, which snaps an open dropdown shut. So only rebuild when
    // something the popup shows has changed (everything drawBody reads is listed here).
    const next = JSON.stringify([view, stats, settings, hasCustomPack, problem, privateWindow]);
    if (next === drawn) return;
    drawn = next;
    const focusedId = doc.activeElement instanceof HTMLElement ? doc.activeElement.id : '';
    const { top, figures, action, bottom } = drawBody(view);
    above.replaceChildren(...top);
    numbers.replaceChildren(...figures);
    doing.replaceChildren(...action);
    below.replaceChildren(...bottom);
    const dotClass = `dot ${view.dot}`;
    if (statusDot.className !== dotClass) statusDot.className = dotClass;
    if (statusWords.data !== view.statusText) statusWords.data = view.statusText;
    // Keep the keyboard where it was. A button that has just done its job and gone ("Turn back
    // on", "Let this one play") hands focus to the switch instead of dropping it on the page.
    // But when "Let this one play" goes by itself, for the refresh, the keyboard waits on the status line: on the switch, the
    // next press would turn everything off. The button gets it back if the ad does.
    const play = doc.getElementById('let-this-play');
    if (focusedId === 'status' && parked && play !== null) play.focus();
    else if (focusedId === 'let-this-play' && play === null && settings.enabled && live?.phase !== 'letting-play') {
      parked = true;
      statusLine.focus();
      return;
    } else if (focusedId === 'skip-next' && settings.enabled && doc.getElementById('skip-next') === null) {
      statusLine.focus(); // taken away by an ad, not by a press: on the switch, the next press would turn everything off
    } else if (focusedId !== '') (doc.getElementById(focusedId) ?? doc.getElementById('enabled'))?.focus();
    if (focusedId !== 'status' || play !== null) parked = false;
  }

  render();
  // an answer that came too late for the first drawing
  void asked?.then((late) => {
    if (late === privateWindow) return;
    privateWindow = late;
    if (late === false && reported) here = true;
    rememberMilestone();
    render();
  });

  // Is the page script running in the tab this popup opened over? It is asked through storage, like everything else here
  // (looking at tabs would take more than the storage permission). Asked again until the page under the popup answers:
  // it may be loading, and another window answering first is not the end of it.
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const ask = (): void => {
    if (here === true && (privateWindow || !isElsewhere(live, openedAt))) return;
    void (async () => deps.store.set({ [KEYS.ping]: now() }))().then(
      () => {
        clearTimeout(waiting);
        if (here === null) waiting = setTimeout(() => { here ??= false; render(); }, ANSWER_MS);
      },
      () => {}, // not asked, so no answer means nothing
    );
  };

  // live updates: the page publishes its status, other windows change settings, stats grow
  deps.store.subscribe((key, value) => {
    if (key === KEYS.settings) {
      if (isOldNews(value)) return;
      settings = parseSettings(value);
      showTheme(doc, settings.theme);
    }
    else if (key === KEYS.stats) stats = readStats(value, cleared);
    else if (key === KEYS.statsCleared) {
      cleared = value;
      stats = readStats(stats, cleared);
    }
    else if (key === KEYS.live) {
      live = pickAnswer(live, parseLive(value), now());
      reported = true;
      if (privateWindow === false) here = true; // it reports, so it is there (a tab that was being refreshed could not answer)
    }
    else if (key === KEYS.skipNext) skipAt = value;
    else if (key === KEYS.ping) here = value === 0 ? true : here;
    else if (key === KEYS.customPack) hasCustomPack = parseCustomPack(value) !== null;
    else return;
    render();
  });

  // a live status that stops being refreshed (closed tab) must fade out by itself
  const timer = setInterval(() => { ask(); render(); }, REFRESH_MS);
  ask();
  return () => { clearInterval(timer); clearTimeout(waiting); };
}
