// The options page UI: a side menu and five pages (overview, stats and sharing, roasts, dodge
// history, about), one open at a time. All browser-specific things (downloads, clipboard, file reading, confirm
// dialogs, canvas, opening a tab) come in through PageDeps, so the whole page runs under jsdom in
// tests. Every string reaches the DOM through textContent / value, never innerHTML.

import { clearedKey, readHistory, readStats } from '../core/cleared';
import {
  exportHistory,
  MAX_EPISODES,
  summarize,
  summaryText,
  type EpisodeRecord,
} from '../core/history';
import { problemReport } from '../core/report';
import { BUILT_IN_PACKS, cleanPackName, DEFAULT_PACK, EDGY_PACK, LIMITS, parsePack, pickLine, type RoastPack } from '../core/roasts';
import {
  parseCustomPack,
  parseSettings,
  RELOAD_LIMITS,
  type CardStyle,
  type Mode,
  resolvePack,
  type PackChoice,
  type Settings,
  type Theme, WAIT_LENGTHS } from '../core/settings';
import { MILESTONE_KEY } from '../core/milestones';
import { EMPTY_STATS, type Stats } from '../core/stats';
import { KEYS, type KeyValueStore } from '../core/storage';
import { plainCount } from '../core/words';
import { el, oncePerPress } from '../ui/dom';
import { showTheme } from '../ui/theme';
import { chartAside, chartRows, COMPLICATED } from './history-chart';
import { adWords, dayWords, historyWords, timeWords } from './history-words';
import { formToPack, packToForm, toLines, type PackForm } from './pack-editor';
import { CARD_HEIGHT, CARD_WIDTH, drawStatsCard, plainDuration, SAMPLE_STATS, shareText } from './stats-card';

export interface PageDeps {
  store: KeyValueStore;
  download(filename: string, blob: Blob): void;
  copyImage(blob: Blob): Promise<void>;
  copyText(text: string): Promise<void>;
  /** Open the computer's share window with the picture. Absent where that is not possible. */
  shareImage?: ((blob: Blob, text: string) => Promise<void>) | undefined;
  /** The extension's version, written into exports and the pasteable summary. */
  version: string;
  /** The browser's own description, used only in the report the user chooses to copy. */
  browser: string;
  /** Whether the browser lets the extension into private windows, and the browser's own page where that is set. Not in Firefox. */
  incognito?: { allowed(): Promise<boolean>; open(): Promise<void> };
  /** Open a website in a new tab. Called only from the share buttons, only on a click. */
  openUrl(url: string): void;
  readFile(file: File): Promise<string>;
  confirm(message: string): boolean;
  makeCanvas(): HTMLCanvasElement;
}

/** The fullest pack the editor allows (15 lists of 60 lines of 120 letters, three bytes each in Hindi) is a file of about 330 KB. */
const MAX_IMPORT_BYTES = 400_000;
const HISTORY_FIRST = 10;
const HISTORY_MORE = 20;
const JUMP_FRESH_MS = 10_000;
/** How long the browser has to say whether it lets the extension into private windows. */
const ASKING_MS = 300;
const WAIT_WORDS: Record<(typeof WAIT_LENGTHS)[number], string> = { 0: 'No wait', 500: 'Half a second', 1000: 'One second', 2000: 'Two seconds' };
/** How long this page waits for the change event of its own settings write before giving up on it. */
const OWN_ECHO_MS = 5000;
/** How long a message stays up. Problems stay longer than confirmations. Both can be closed. */
export const STATUS_MS = { ok: 4000, error: 10_000 } as const;

const CARD_STYLES: { id: CardStyle; label: string }[] = [
  { id: 'receipt', label: 'Receipt' },
  { id: 'classic', label: 'Classic' },
  { id: 'minimal', label: 'Minimal' },
];

/** Where each share button goes. Sites cannot take an image from a link, so the card is copied first. */
const SHARE_TARGETS: { id: string; label: string; url: (text: string) => string }[] = [
  { id: 'post-x', label: 'Post on X', url: (t) => `https://x.com/intent/post?text=${encodeURIComponent(t)}` },
  { id: 'post-linkedin', label: 'Post on LinkedIn', url: (t) => `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(t)}` },
  { id: 'post-reddit', label: 'Post on Reddit', url: (t) => `https://www.reddit.com/submit?title=${encodeURIComponent(t)}` },
];

/**
 * The form with its name as Save will store it (cleanPackName: line breaks and tabs become a
 * space, hidden control characters go). A one-line box drops a line break by itself, so without
 * this the box could show one name while Save stored another.
 */
const cleanForm = (form: PackForm): PackForm => ({ ...form, name: cleanPackName(form.name) });

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('could not render image'))), 'image/png');
  });
}

export async function mountOptions(doc: Document, deps: PageDeps): Promise<void> {
  const root = doc.getElementById('app');
  if (root === null) throw new Error('options page: #app not found');

  // null: it hasn't said
  const asked = deps.incognito?.allowed().catch(() => null);
  let allowed = asked === undefined ? null : await Promise.race([asked, new Promise<null>((r) => setTimeout(r, ASKING_MS, null))]);

  const stored = await deps.store.get([KEYS.settings, KEYS.customPack, KEYS.stats, KEYS.history, KEYS.statsCleared, KEYS.historyCleared, KEYS.jump]).catch(() => null);
  if (stored === null) {
    root.textContent = "It can't read your settings. Refresh this page and it'll have another go.";
    return;
  }
  let settings: Settings = parseSettings(stored[KEYS.settings]);
  let customPack: RoastPack | null = parseCustomPack(stored[KEYS.customPack]);
  /**
   * Something is saved as the custom pack, but today's rules cannot read it (an older version's
   * layout, say). It is still in storage: say so, and never write over it without a yes.
   */
  const isUnreadable = (raw: unknown): boolean => raw !== undefined && raw !== null && parseCustomPack(raw) === null;
  let unreadablePack = isUnreadable(stored[KEYS.customPack]);
  const cleared = { stats: stored[KEYS.statsCleared], history: stored[KEYS.historyCleared] };
  let stats: Stats = readStats(stored[KEYS.stats], cleared.stats);
  let history: EpisodeRecord[] = readHistory(stored[KEYS.history], cleared.history);
  let form: PackForm = cleanForm(packToForm(customPack ?? { ...DEFAULT_PACK, name: 'My pack' }));
  /**
   * The editor as it was last saved, or last filled from a saved or built-in pack. Anything
   * different would be lost by leaving: words the user typed, and also a pack imported from a file
   * and not saved yet. (Until 0.13.1 an import counted as clean, so it could be replaced or closed
   * without a question. The file may be gone or changed by then, so the safe default is to ask.)
   */
  let untouched = JSON.stringify(form);
  /** Nobody has used the editor yet, so a pack saved in another tab may take the place of what is in it. */
  let asOpened = true;
  /** The saved pack that the words in the editor came from. Any other saved pack is not replaced without asking. */
  let basis = JSON.stringify(customPack);

  // ---- shared bits ----
  const status = el(doc, 'p', { id: 'status', role: 'status', 'aria-live': 'polite', class: 'status' });
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  /** Whatever was in use when the message appeared, so closing it does not lose the user's place. */
  let cameFrom: HTMLElement | null = null;
  const focusHeading = (page: Element | null): void => {
    const heading = page?.querySelector('h2');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  };
  const clearStatus = (): void => {
    clearTimeout(statusTimer);
    const onIt = status.contains(doc.activeElement);
    status.replaceChildren();
    status.className = 'status';
    doc.documentElement.style.setProperty('--msg', '0px');
    if (!onIt) return;
    // the keyboard was on the cross: back to where it came from, which may be on a page that has been closed since
    if (cameFrom?.isConnected && !cameFrom.closest('[hidden]')) cameFrom.focus();
    else focusHeading(doc.querySelector('.content > section:not([hidden])'));
  };
  const setStatus = (message: string, kind: 'ok' | 'error' = 'ok'): void => {
    clearTimeout(statusTimer);
    const active = doc.activeElement;
    if (active instanceof HTMLElement && !status.contains(active)) cameFrom = active;
    // the cross is drawn by CSS, so the message's text stays exactly the message
    const close = el(doc, 'button', { type: 'button', class: 'status-close', 'aria-label': 'Close this message' });
    close.addEventListener('click', () => {
      close.focus(); // (a mouse leaves it elsewhere in some browsers)
      clearStatus();
    });
    status.replaceChildren(el(doc, 'span', {}, message), close);
    status.className = `status ${kind}`;
    // room for it, before the page scrolls to the box it is about
    doc.documentElement.style.setProperty('--msg', `${status.offsetHeight + 16}px`);
    statusTimer = setTimeout(clearStatus, STATUS_MS[kind]);
  };
  /** Run a save or click handler; a storage failure is shown to the user, never swallowed. */
  const guarded = async (fn: () => void | Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (err) {
      console.warn('[Nobody Asked] could not save', err);
      setStatus("That didn't save. Have another go, and if it still won't, close this page and open it again.", 'error');
    }
  };
  /**
   * Do something with a stored value under a lock of its name (`nobody-asked:<key>`, as the page script has them,
   * src/content/index.ts). Without a lock manager, or if it refuses, it still happens. Note: locks belong to an origin, and
   * the page script runs in YouTube's, so this only takes turns with other pages of the extension.
   */
  let line: Promise<unknown> = Promise.resolve(); // where there are no locks, this page at least waits for itself
  const inTurn = async (key: string, act: () => Promise<void>): Promise<void> => {
    const locks = doc.defaultView?.navigator?.locks;
    if (locks === undefined) {
      const turn = line.then(act);
      line = turn.catch(() => {});
      return turn;
    }
    let ran = false;
    try {
      await locks.request(`nobody-asked:${key}`, () => {
        ran = true;
        return act();
      });
    } catch (err) {
      if (ran) throw err; // the write itself failed: do not try it twice
      await act();
    }
  };
  const lockedSet = (key: string, value: unknown, more: Record<string, unknown> = {}): Promise<void> => inTurn(key, () => deps.store.set({ [key]: value, ...more }));

  /**
   * Changes made here that have not come back yet as an event. Each is put into what is stored at that moment, one page at
   * a time, so two pages that change different things in the same instant both keep their change. Until a change is back,
   * it is laid over whatever arrives. One also runs out: a browser sends no event for a write that changed nothing.
   */
  let pending: { patch: Partial<Settings>; json: string; at: number }[] = [];
  const settingsJson = (value: unknown): string => JSON.stringify(parseSettings(value));
  const withPending = (from: Settings): Settings => pending.reduce((all, { patch }) => ({ ...all, ...patch }), from);
  /** Take what is stored now. False where that changes nothing here. */
  const takeSettings = (value: unknown): boolean => {
    const json = settingsJson(value);
    // events arrive in the order of the writes: this one and any before it are done with
    pending.splice(0, pending.findIndex((p) => p.json === json) + 1);
    pending = pending.filter((p) => Date.now() - p.at < OWN_ECHO_MS);
    const next = withPending(parseSettings(value));
    if (settingsJson(next) === settingsJson(settings)) return false;
    settings = next;
    return true;
  };
  const saveSettings = async (patch: Partial<Settings>, more: Record<string, unknown> = {}): Promise<void> => {
    const entry = { patch, json: '', at: Date.now() };
    pending.push(entry);
    settings = { ...settings, ...patch };
    try {
      await inTurn(KEYS.settings, async () => {
        const saved = (await deps.store.get([KEYS.settings]))[KEYS.settings];
        const next: Settings = { ...parseSettings(saved), ...patch };
        entry.json = settingsJson(next);
        await deps.store.set({ ...more, [KEYS.settings]: next });
        if (JSON.stringify(saved) === JSON.stringify(next)) pending = pending.filter((p) => p !== entry); // no event will come
      });
    } catch (err) {
      pending = pending.filter((p) => p !== entry);
      // back to what is really saved. (In its turn: a change made meanwhile may be on its way there.)
      await inTurn(KEYS.settings, async () => {
        const now = await deps.store.get([KEYS.settings]);
        settings = withPending(parseSettings(now[KEYS.settings]));
      }).catch(() => {});
      throw err;
    }
  };
  /** Empty the stats or the history, with a note of when: an ad being saved right now must not bring them back (src/core/cleared.ts). */
  const clear = (key: string, empty: unknown): Promise<void> => lockedSet(key, empty, { [clearedKey(key)]: Date.now() });
  const change = (patch: Partial<Settings>): void => {
    const before = settings;
    const saving = saveSettings(patch);
    void guarded(async () => {
      try {
        await saving;
      } catch (err) {
        // (nothing could be read either: at least this change is taken off the page again)
        if (Object.entries(patch).every(([k, v]) => settings[k as keyof Settings] === v)) settings = { ...settings, ...Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as keyof Settings]])) };
        syncSettingsControls();
        renderStats();
        throw err;
      }
    });
  };

  const button = (id: string, label: string, onClick: () => void | Promise<void>, cls = ''): HTMLButtonElement => {
    const b = el(doc, 'button', { id, type: 'button', class: `btn ${cls}`.trim() }, label);
    b.addEventListener('click', () => void guarded(onClick));
    return b;
  };
  const section = (id: string, title: string, ...children: (Node | string)[]): HTMLElement =>
    el(doc, 'section', { id }, el(doc, 'h2', {}, title), ...children);
  /** A name, a few words, and the one thing to press, as a line in a box. */
  const actionRow = (title: string, help: string, control: HTMLElement, says = ''): HTMLElement => {
    // "Export" is enough beside its name, but not for somebody who hears only the button
    if (says !== '') control.setAttribute('aria-label', says);
    return el(doc, 'div', { class: 'setting' }, el(doc, 'div', {}, el(doc, 'b', {}, title), el(doc, 'span', { class: 'help' }, help)), control);
  };
  /** One line of the ledger: label, dotted leader, figure (the receipt's look). */
  const statValue = (id: string, label: string): HTMLElement =>
    el(doc, 'div', { class: 'row' }, el(doc, 'span', {}, label), el(doc, 'i', { class: 'leader', 'aria-hidden': 'true' }), el(doc, 'strong', { id }));
  /** Copy text out; a clipboard that says no is its own problem, with its own words. */
  const copyOut = async (text: string, done: string): Promise<void> => {
    try {
      await deps.copyText(text);
    } catch {
      setStatus("That didn't copy. Click on this page first, then have another go.", 'error');
      return;
    }
    setStatus(done);
  };
  const setText = (id: string, text: string): void => {
    const node = doc.getElementById(id);
    if (node !== null) node.textContent = text;
  };

  /** After an action hides its own button, stay on that page instead of being thrown elsewhere. */
  const stayOn = (id: string): void => {
    const node = doc.getElementById(id);
    node?.scrollIntoView?.();
    const heading = node?.querySelector('h2');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  };

  // ---- overview ----
  const toggle = (id: 'enabled' | 'sound', title: string, ...helps: string[]): HTMLElement => {
    const input = el(doc, 'input', { id, type: 'checkbox', 'aria-label': title });
    input.checked = settings[id];
    input.addEventListener('change', () => change({ [id]: input.checked }));
    return el(
      doc,
      'div',
      { class: 'setting' },
      el(doc, 'div', {}, el(doc, 'b', {}, title), ...helps.map((help) => el(doc, 'span', { class: 'help' }, help))),
      el(doc, 'label', { class: 'switch' }, input, el(doc, 'span', {})),
    );
  };

  // Private windows. Only the browser can let an extension in, on a page of its own, so this switch never moves by itself:
  // it opens that page and shows what the browser says. (Flipped there, the browser starts the extension again, and this
  // page closes with it: tried in Edge, 27 December 2026.)
  const PRIVATE = /\bEdg\//.test(deps.browser) ? 'InPrivate' : 'Incognito';
  const workPrivate = el(doc, 'input', { id: 'work-private', type: 'checkbox', 'aria-label': `Work in ${PRIVATE}` });
  const workHelp = el(doc, 'span', { class: 'help' });
  const syncPrivate = (): void => {
    const only = 'Only your browser can change this, so pressing it opens the right page.';
    workPrivate.checked = allowed === true;
    // (A tab that was already open when it was allowed has no page script yet.)
    workHelp.textContent =
      allowed === null
        ? only
        : allowed
          ? `Ads are dodged there too, and never counted or logged. It saw nothing. A YouTube tab that was already open there needs a refresh first. ${only}`
          : `Ads there play as normal for now. ${only} Turn on "Allow in ${PRIVATE}" and this page will close. Then refresh any YouTube tab you have open there.`;
  };
  // not "change": by then it has moved, and a screen reader may have said so
  workPrivate.addEventListener('click', (event) => {
    event.preventDefault();
    deps.incognito?.open().catch(() => setStatus(`Your browser wouldn't open it. Go to chrome://extensions, press "Details" and look for "Allow in ${PRIVATE}".`, 'error'));
  });
  syncPrivate();
  void asked?.then((answer) => {
    allowed = answer;
    syncPrivate();
  });
  const privateRow = el(doc, 'div', { class: 'setting' }, el(doc, 'div', {}, el(doc, 'b', {}, `Work in ${PRIVATE}`), workHelp), el(doc, 'label', { class: 'switch' }, workPrivate, el(doc, 'span', {})));

  const limitSelect = el(doc, 'select', { id: 'max-reloads', 'aria-label': 'Give up after' });
  for (const n of RELOAD_LIMITS) {
    limitSelect.append(el(doc, 'option', { value: String(n) }, n === 40 ? '40 refreshes (keep fighting)' : `${n} refreshes`));
  }
  limitSelect.value = String(settings.maxReloads);
  limitSelect.addEventListener('change', () => change({ maxReloads: Number(limitSelect.value) }));

  const waitSelect = el(doc, 'select', { id: 'refresh-wait', 'aria-label': 'Wait before refreshing' });
  waitSelect.append(el(doc, 'option', { value: 'read' }, 'Long enough to read the roast'));
  for (const ms of WAIT_LENGTHS) waitSelect.append(el(doc, 'option', { value: String(ms) }, WAIT_WORDS[ms]));
  waitSelect.value = String(settings.refreshWait);
  waitSelect.addEventListener('change', () =>
    change({ refreshWait: waitSelect.value === 'read' ? 'read' : (Number(waitSelect.value) as (typeof WAIT_LENGTHS)[number]) }),
  );

  // the two ways of dealing with an ad: the same two-way control as the card designs
  const MODES: { id: Mode; label: string }[] = [
    { id: 'refresh', label: 'Refresh' },
    { id: 'cover', label: 'Mute and cover' },
  ];
  const modeRadios = new Map<Mode, HTMLInputElement>();
  const modeChoice = el(doc, 'div', { class: 'seg', role: 'radiogroup', 'aria-label': 'When an ad shows' });
  for (const { id, label } of MODES) {
    const input = el(doc, 'input', { id: `mode-${id}`, type: 'radio', name: 'mode', value: id });
    input.checked = settings.mode === id;
    input.addEventListener('change', () => {
      if (!input.checked) return;
      change({ mode: id });
      syncMode();
      syncCovered();
    });
    modeRadios.set(id, input);
    modeChoice.append(el(doc, 'label', {}, input, el(doc, 'span', {}, label)));
  }
  // full screen is its own case: a reload would throw the viewer out of it
  const FULL_SCREEN: { id: Settings['inFullScreen']; label: string }[] = [
    { id: 'cover', label: 'Stay in full screen' },
    { id: 'refresh', label: 'Refresh anyway' },
  ];
  const fullScreenRadios = new Map<Settings['inFullScreen'], HTMLInputElement>();
  const fullScreenChoice = el(doc, 'div', { class: 'seg', role: 'radiogroup', 'aria-label': 'In full screen' });
  for (const { id, label } of FULL_SCREEN) {
    const input = el(doc, 'input', { id: `fs-${id}`, type: 'radio', name: 'full-screen', value: id });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      change({ inFullScreen: id });
      syncMode();
    });
    fullScreenRadios.set(id, input);
    fullScreenChoice.append(el(doc, 'label', {}, input, el(doc, 'span', {}, label)));
  }
  // the look of these pages; light unless somebody says otherwise
  const THEMES: { id: Theme; label: string }[] = [
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
    { id: 'auto', label: 'Same as browser' },
  ];
  const themeRadios = new Map<Theme, HTMLInputElement>();
  const themeChoice = el(doc, 'div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Light or dark' });
  for (const { id, label } of THEMES) {
    const input = el(doc, 'input', { id: `theme-${id}`, type: 'radio', name: 'theme', value: id });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      change({ theme: id });
      syncTheme();
    });
    themeRadios.set(id, input);
    themeChoice.append(el(doc, 'label', {}, input, el(doc, 'span', {}, label)));
  }
  function syncTheme(): void {
    for (const [theme, radio] of themeRadios) radio.checked = settings.theme === theme;
    showTheme(doc, settings.theme);
  }
  syncTheme();

  /** Things that only mean something in one mode follow the choice. */
  function syncMode(): void {
    for (const [mode, radio] of modeRadios) radio.checked = settings.mode === mode;
    for (const [choice, radio] of fullScreenRadios) radio.checked = settings.inFullScreen === choice;
    // nothing is refreshed in "mute and cover", so there is nothing to choose
    refreshSettings.hidden = settings.mode === 'cover';
    refreshNote.hidden = settings.mode !== 'cover';
  }

  const refreshNote = el(doc, 'p', { id: 'refresh-note', class: 'hint' }, 'Your refresh settings are saved. Choose Refresh to see them.');
  const refreshSettings = el(
    doc,
    'div',
    {},
    el(doc, 'h3', { class: 'group' }, 'When It Refreshes'),
    el(
      doc,
      'div',
      { class: 'panel' },
      el(
        doc,
        'div',
        { class: 'setting' },
        el(
          doc,
          'div',
          {},
          el(doc, 'b', {}, 'In full screen'),
          el(doc, 'span', { class: 'help' }, 'If you stay in full screen, the ad is muted and covered instead, and you can still press Skip when YouTube offers it.'),
          el(doc, 'span', { class: 'help' }, 'If you refresh anyway, you drop out of full screen.'),
        ),
        fullScreenChoice,
      ),
      el(
        doc,
        'div',
        { class: 'setting' },
        el(doc, 'div', {}, el(doc, 'b', {}, 'Wait before refreshing'), el(doc, 'span', { class: 'help' }, 'Whatever you pick, the ad is muted and covered at once. Reading the roast takes 3 to 5 seconds, and a fixed wait is shorter. On the few ads we tried, not waiting at all took many more refreshes.')),
        waitSelect,
      ),
      el(
        doc,
        'div',
        { class: 'setting' },
        el(doc, 'div', {}, el(doc, 'b', {}, 'Give up after'), el(doc, 'span', { class: 'help' }, "If an ad keeps coming back this many times, it's muted and covered until it ends.")),
        limitSelect,
      ),
    ),
  );
  syncMode();

  // what matters most comes first; the three that only a refresh needs lie together, and are put away when nothing refreshes
  const overview = section(
    'overview',
    'What It Does',
    el(
      doc,
      'div',
      { class: 'panel' },
      toggle('enabled', 'Dodge ads', 'The main switch. Turn it off and ads play as normal.'),
      el(
        doc,
        'div',
        { class: 'setting' },
        el(
          doc,
          'div',
          {},
          el(doc, 'b', {}, 'When an ad shows'),
          el(doc, 'span', { class: 'help' }, 'Refresh mutes the ad, refreshes the page and puts you back where you were. If the ad is still there, it tries again.'),
          el(doc, 'span', { class: 'help' }, 'Mute and cover silences the ad and hides it until it ends. The page never refreshes, and the ad counts as covered, not dodged.'),
        ),
        modeChoice,
      ),
    ),
    refreshNote,
    refreshSettings,
    el(doc, 'h3', { class: 'group' }, 'Extras'),
    el(
      doc,
      'div',
      { class: 'panel' },
      el(
        doc,
        'div',
        { class: 'setting' },
        el(doc, 'div', {}, el(doc, 'b', {}, 'Light or dark'), el(doc, 'span', { class: 'help' }, 'For this page, the popup and the welcome page. The cover on YouTube is always dark.')),
        themeChoice,
      ),
      toggle('sound', 'Chirp when an ad is dodged', "Two short notes. It's off until you turn it on."),
      deps.incognito === undefined
        ? el(
            doc,
            'div',
            { class: 'setting' },
            el(
              doc,
              'div',
              {},
              el(doc, 'b', {}, 'Private windows'),
              el(doc, 'span', { class: 'help' }, "Ads are dodged there too, but never counted or logged. Firefox doesn't let add-ons keep anything from private windows."),
            ),
          )
        : privateRow,
    ),
  );
  // the help beside a control is read out with it, not only seen
  overview.querySelectorAll('.setting').forEach((row, i) => {
    const helps = [...row.querySelectorAll('.help')];
    helps.forEach((help, j) => (help.id = `help-${i}-${j}`));
    row.querySelector('[role="radiogroup"], select, input')?.setAttribute('aria-describedby', helps.map((h) => h.id).join(' '));
  });

  // ---- stats and sharing ----
  /** Until something is dodged there is no card to share, only a sample of one. */
  const noCard = (): boolean => stats.dodged === 0;
  const canvas = deps.makeCanvas();
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  canvas.className = 'card-preview';
  canvas.setAttribute('role', 'img');

  const drawCard = (): void => {
    setText('post-text', postText());
    canvas.setAttribute('aria-label', noCard() ? 'A sample receipt with example numbers' : 'Your stats card');
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;
    if (noCard()) return drawStatsCard(ctx, SAMPLE_STATS, 'receipt', { sample: true });
    const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    drawStatsCard(ctx, stats, settings.cardStyle, {
      date: settings.cardDate ? today : '',
      adTime: settings.cardAdTime,
      refreshes: settings.cardRefreshes,
      longest: settings.cardLongest,
      gaveUp: settings.cardGaveUp,
      roast: settings.roastOnCard ? settings.cardRoast : '',
    });
  };

  /** The picture to hand out, drawn now: a page left open overnight must not give yesterday's date. */
  const cardBlob = (): Promise<Blob> => {
    drawCard();
    return canvasToBlob(canvas);
  };
  // the preview catches up too when the tab is looked at again
  doc.addEventListener('visibilitychange', () => {
    if (canvas.isConnected && doc.visibilityState !== 'hidden') drawCard();
  });

  const styleRadios = new Map<CardStyle, HTMLInputElement>();
  const styleChoice = el(doc, 'div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Card design' });
  for (const { id, label } of CARD_STYLES) {
    const input = el(doc, 'input', { id: `card-${id}`, type: 'radio', name: 'card-style', value: id });
    input.checked = settings.cardStyle === id;
    input.addEventListener('change', () => {
      if (!input.checked) return;
      change({ cardStyle: id });
      syncCardControls();
      drawCard();
    });
    styleRadios.set(id, input);
    styleChoice.append(el(doc, 'label', {}, input, el(doc, 'span', {}, label)));
  }

  // what goes on the card: the count and the sign-off always do; the rest is the user's choice
  type CardFlag = 'cardDate' | 'cardAdTime' | 'cardRefreshes' | 'cardLongest' | 'cardGaveUp' | 'roastOnCard' | 'roastInText';
  const cardBoxes = new Map<CardFlag, HTMLInputElement>();
  const cardBox = (id: string, key: CardFlag, label: string): HTMLElement => {
    const input = el(doc, 'input', { id, type: 'checkbox' });
    input.addEventListener('change', () => {
      change({ [key]: input.checked });
      drawCard();
    });
    cardBoxes.set(key, input);
    return el(doc, 'label', { class: 'check' }, input, label);
  };
  const roastSelect = el(doc, 'select', { id: 'card-roast', 'aria-label': 'Add a roast line' });
  roastSelect.addEventListener('change', () => {
    change({ cardRoast: roastSelect.value });
    syncCardControls();
    drawCard();
  });
  const roastWhere = el(
    doc,
    'div',
    { class: 'checks', role: 'group', 'aria-label': 'Where the roast goes' },
    cardBox('roast-on-card', 'roastOnCard', 'On the card'),
    cardBox('roast-in-text', 'roastInText', 'In the post text'),
  );
  const cardChoices = el(
    doc,
    'div',
    { class: 'panel card-choices' },
    el(doc, 'h3', {}, "What's on It"),
    el(
      doc,
      'div',
      { class: 'checks', role: 'group', 'aria-label': 'Show on the card' },
      cardBox('card-date', 'cardDate', 'Date'),
      cardBox('card-ad-time', 'cardAdTime', 'Ad time not watched'),
      cardBox('card-refreshes', 'cardRefreshes', 'Refreshes'),
      cardBox('card-longest', 'cardLongest', 'Longest argument'),
      cardBox('card-gave-up', 'cardGaveUp', 'Times surrendered'),
    ),
    el(doc, 'label', { class: 'block' }, 'Add a roast line', roastSelect),
    roastWhere,
  );

  /** Match the card controls to the settings; the roast list follows the pack in use. */
  function syncCardControls(): void {
    const pack = resolvePack(settings, customPack);
    const lines = [...pack.spotted.flatMap((t) => t.lines), ...pack.cleared, ...pack.gaveUp];
    // keep a line picked from another pack, so changing packs does not quietly drop it
    const all = [...new Set(settings.cardRoast === '' ? lines : [settings.cardRoast, ...lines])];
    roastSelect.replaceChildren(el(doc, 'option', { value: '' }, 'No roast line'), ...all.map((l) => el(doc, 'option', { value: l }, l)));
    roastSelect.value = settings.cardRoast;
    roastWhere.hidden = settings.cardRoast === '';
    for (const [key, box] of cardBoxes) {
      // with no roast line chosen there is nothing to put anywhere: the two boxes are away, and off
      const noRoast = (key === 'roastOnCard' || key === 'roastInText') && settings.cardRoast === '';
      box.checked = settings[key] && !noRoast;
      if (key === 'roastOnCard' || key === 'roastInText') box.disabled = noRoast;
      // only the receipt has that line
      if (key === 'cardGaveUp') (box.parentElement as HTMLElement).hidden = settings.cardStyle !== 'receipt';
    }
  }

  /** The post text as chosen. */
  const postText = (): string => shareText(stats, settings.roastInText ? settings.cardRoast : '');

  const shareImage = deps.shareImage;
  const shareWindow =
    shareImage === undefined
      ? []
      : [
          button('share-image', 'Share image', async () => {
            try {
              const text = postText(); // before the picture takes its time: they must say the same
              await shareImage(await cardBlob(), text);
            } catch (err) {
              // closing the share window is a choice, not a failure
              if (err instanceof Error && err.name === 'AbortError') return;
              setStatus("The share window didn't open. Use Copy image instead.", 'error');
            }
          }),
        ];

  // under the picture: take it with you
  const take = el(
    doc,
    'div',
    { class: 'buttons' },
    button('copy-card', 'Copy image', async () => {
      try {
        await deps.copyImage(await cardBlob());
        setStatus("The card's copied.");
      } catch {
        setStatus("The card didn't copy. Download it instead.", 'error');
      }
    }, 'primary'),
    ...shareWindow,
    button('download-card', 'Download image', async () => {
      try {
        deps.download('nobody-asked-stats.png', await cardBlob());
        setStatus("The card's downloaded.");
      } catch {
        setStatus("The card didn't come out. Have another go.", 'error');
      }
    }),
  );
  const copyWords = el(doc, 'div', { class: 'buttons' }, button('copy-share-text', 'Copy text', () => copyOut(postText(), "Your text's copied.")));
  // or open a site to post it on
  const post = el(
    doc,
    'div',
    { class: 'buttons' },
    ...SHARE_TARGETS.map((target) =>
      button(target.id, target.label, async () => {
        let copied = true;
        const text = postText(); // as it is on the picture: another ad may be dodged while that is copied
        try {
          await deps.copyImage(await cardBlob());
        } catch {
          copied = false;
        }
        deps.openUrl(target.url(text));
        if (copied) setStatus("The card's copied. Paste it into the post.");
        else setStatus("The post is open, but the card didn't copy. Download it and attach it.", 'error');
      }),
    ),
  );
  oncePerPress(post);
  // the words that go out in the viewer's name, to read before anything is posted
  const words = el(doc, 'div', { class: 'post-words' }, 'Text for your post', el(doc, 'p', { id: 'post-text' }));
  // a screen reader hears the words on the buttons that send them out
  for (const b of [...take.querySelectorAll('#share-image'), ...copyWords.querySelectorAll('button'), ...post.querySelectorAll('button')]) b.setAttribute('aria-describedby', 'post-text');
  const share = el(
    doc,
    'div',
    { class: 'panel share', role: 'group', 'aria-label': 'Share your card' },
    el(doc, 'h3', {}, 'Send It'),
    words,
    copyWords,
    post,
    el(
      doc,
      'p',
      { class: 'hint' },
      'A post button copies the card and opens that site with your text filled in. Paste the card in. Nothing is posted until you post it there.',
    ),
  );

  const statsEmpty = el(doc, 'p', { id: 'stats-empty', class: 'hint' });
  const cardTitle = el(doc, 'h3', { id: 'card-title' });
  const exampleNote = el(doc, 'span', { class: 'help' }, 'Example numbers');
  const cardPanel = el(doc, 'div', { class: 'panel' }, el(doc, 'div', { class: 'card-head' }, cardTitle, exampleNote, styleChoice), canvas, take);
  // Covered ads ran their full length, so they are never part of "ads dodged". The line is there
  // only for someone who uses that mode.
  const coveredRow = statValue('stat-covered', 'Covered, not dodged');
  coveredRow.id = 'stat-covered-row';
  const syncCovered = (): void => {
    const covers = settings.mode === 'cover';
    // "0 ads dodged" says nothing to somebody who only covers them: their number is the covered one
    const coveredOnly = covers && stats.dodged === 0;
    setText('stat-dodged', plainCount(coveredOnly ? stats.covered : stats.dodged));
    dodgedWords.textContent = ` ${(coveredOnly ? stats.covered : stats.dodged) === 1 ? 'ad' : 'ads'} ${coveredOnly ? 'covered' : 'dodged'}`;
    coveredRow.hidden = coveredOnly || (stats.covered === 0 && !covers);
    for (const row of refreshRows) row.hidden = coveredOnly && stats.refreshes === 0;
    statsEmpty.textContent = covers ? 'Nothing yet. The ads it covers are counted here.' : 'No dodges yet. Your first one goes here, no purchase necessary.';
    statsEmpty.hidden = stats.dodged > 0 || (covers && stats.covered + stats.refreshes > 0);
    cardPanel.hidden = coveredOnly; // nothing is ever dodged there, so a sample would promise too much
  };
  const dodgedWords = el(doc, 'b', {});
  const refreshRows = [
    statValue('stat-time', "Ad time you didn't watch"),
    statValue('stat-refreshes', 'Refreshes it took'),
    statValue('stat-longest', 'Longest argument'),
    statValue('stat-gaveup', 'Times it gave up'),
  ];
  // what goes on the card, beside where it goes
  const cardMore = el(doc, 'div', { class: 'pair' }, cardChoices, share);
  const statsFilled = el(
    doc,
    'div',
    { id: 'stats-filled' },
    // then the figures by themselves, and the one button that throws them away
    el(
      doc,
      'div',
      { class: 'ledger' },
      el(doc, 'p', { id: 'stats-headline', class: 'total' }, el(doc, 'strong', { id: 'stat-dodged' }), dodgedWords),
      ...refreshRows,
      coveredRow,
      el(
        doc,
        'div',
        { class: 'slip-foot' },
        el(doc, 'p', { class: 'help', id: 'time-hint' }, 'The "+" means at least. It can only time the first ad of each dodge.'),
        button('reset-stats', 'Reset stats', async () => {
          if (!deps.confirm("Set all your numbers back to zero? You can't get them back.")) return;
          await clear(KEYS.stats, EMPTY_STATS);
          // (this page is told of it like any other, below: setting the zeros here could wipe out an ad saved since)
          await lockedSet(MILESTONE_KEY, 0); // so the next round numbers are marked again
          stayOn('stats');
          setStatus('Your numbers are back to zero.');
        }, 'danger'),
      ),
    ),
  );
  const statsSection = section('stats', 'Stats & Sharing', statsEmpty, cardPanel, cardMore, statsFilled);

  function renderStats(): void {
    // the "+": only the first ad of each dodge is measured, so the real total is higher
    setText('stat-time', plainDuration(stats.secondsDodged) + (stats.secondsDodged > 0 ? '+' : ''));
    setText('stat-refreshes', plainCount(stats.refreshes));
    setText('stat-longest', `${plainCount(stats.longestFight)} ${stats.longestFight === 1 ? 'refresh' : 'refreshes'}`);
    setText('stat-gaveup', plainCount(stats.gaveUp));
    setText('stat-covered', plainCount(stats.covered));
    syncCovered();
    exampleNote.hidden = !noCard();
    for (const part of [cardMore, styleChoice, take]) part.hidden = noCard();
    cardTitle.textContent = noCard() ? 'Sample Receipt' : 'Your Card';
    statsFilled.hidden = stats.dodged === 0 && stats.refreshes === 0 && stats.gaveUp === 0 && stats.covered === 0;
    (doc.getElementById('time-hint') as HTMLElement).hidden = stats.secondsDodged === 0;
    drawCard();
  }

  // ---- roasts: pick a pack by looking at a line from it ----
  const radios = new Map<PackChoice, HTMLInputElement>();
  /**
   * The pack that really runs, which is what "In use" must mark. The stored choice can be "custom"
   * while there is no readable custom pack; the mild pack runs then (resolvePack), and the stored
   * choice is left as it is so the user's pack is back in use the moment it can be read again.
   */
  const packInUse = (): PackChoice => (settings.packChoice === 'custom' && customPack === null ? 'mild' : settings.packChoice);
  const syncPackRadios = (): void => {
    const inUse = packInUse();
    for (const [pack, radio] of radios) radio.checked = inUse === pack;
  };
  const customSample = el(doc, 'div', { class: 'sample', id: 'custom-sample' });
  const customName = doc.createTextNode('');
  const customNote = el(doc, 'p', { id: 'custom-note', class: 'hint' }, "This version can't read the pack you saved, so it isn't using it. Your pack is still there. Saving a new one below replaces it, but it asks you first.");
  const editorName = el(doc, 'summary', {});
  const refreshCustomNote = (): void => {
    const mine = radios.get('custom');
    if (mine !== undefined) mine.disabled = customPack === null;
    syncPackRadios();
    customCard.hidden = customPack === null;
    customSample.textContent = customPack?.spotted[0]?.lines[0] ?? '';
    customName.textContent = customPack?.name ?? '';
    customNote.hidden = !unreadablePack;
    editorName.textContent = customPack === null ? 'Write or import my own roast pack' : 'Change my own roast pack';
  };
  const packCard = (choice: PackChoice, title: string, sample: Node, blurb: string | Node): HTMLElement => {
    const input = el(doc, 'input', { id: `pack-${choice}`, type: 'radio', name: 'pack-choice', value: choice });
    input.checked = packInUse() === choice;
    input.addEventListener('change', () => {
      if (!input.checked) return;
      change({ packChoice: choice });
      syncCardControls();
      // a click anywhere on a card changes the pack, so say that it did
      setStatus(`${choice === 'custom' ? 'Your own' : title} it is.`);
    });
    radios.set(choice, input);
    return el(doc, 'label', { class: 'pack-card' }, input, el(doc, 'span', { class: 'in-use' }, 'In use'), el(doc, 'b', {}, title), sample, el(doc, 'span', { class: 'help' }, blurb));
  };
  const customCard = packCard('custom', 'My own', customSample, customName); // there once a pack is saved
  const packCards = el(
    doc,
    'div',
    { class: 'packs', role: 'radiogroup', 'aria-label': 'Roast pack' },
    ...BUILT_IN_PACKS.map(({ id, pack, blurb }) =>
      packCard(id, pack.name, el(doc, 'div', { class: 'sample' }, pack.spotted[0]?.lines[0] ?? ''), blurb),
    ),
    customCard,
  );
  refreshCustomNote();

  // ---- custom pack editor ----
  // autocomplete="off" on every editor box: after Back, a browser refills boxes with what was typed,
  // without telling the page, and "Save pack" would then store something other than what is shown.
  const nameInput = el(doc, 'input', { id: 'pack-name', type: 'text', maxlength: '40', autocomplete: 'off' });
  nameInput.value = form.name;
  nameInput.addEventListener('input', () => {
    form = { ...form, name: nameInput.value };
  });

  /** The box the last error was about: marked, with the words under it, until it is edited. The message at the bottom goes by itself. */
  const wrongNote = el(doc, 'p', { id: 'wrong-note', class: 'wrong' });
  let unmark = (): void => {};
  const markWrong = (field: HTMLElement | null | undefined, message: string): void => {
    unmark();
    if (!field) return;
    wrongNote.textContent = message;
    (field.closest('label') ?? field).after(wrongNote); // not in the label: the name of the box stays its name
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', 'wrong-note');
    unmark = () => {
      field.removeEventListener('input', unmark);
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
      wrongNote.remove();
      unmark = () => {};
    };
    field.addEventListener('input', unmark);
    field.focus();
  };
  /** Which box an editor error is about, going by the validator's own words. */
  const fieldFor = (error: string): HTMLElement | null => {
    const tier = /\bgroup (\d+)/i.exec(error);
    if (tier !== null) {
      const box = tiersBox.querySelectorAll('.tier')[Number(tier[1]) - 1];
      return box?.querySelector<HTMLElement>(/whole number|start later/.test(error) ? 'input' : 'textarea') ?? null;
    }
    if (error.includes('name')) return nameInput;
    if (error.includes('"Right after a refresh"')) return doc.getElementById('checking');
    if (error.includes('"When the ad is gone"')) return doc.getElementById('cleared');
    if (error.includes('"When we give up"')) return doc.getElementById('gaveUp');
    return tiersBox.querySelector<HTMLElement>('input');
  };

  /** The bar with Save in it lies over the end of the page: messages, and the box somebody is in, have to stay clear of it. */
  const placeBar = (): void => {
    const bar = doc.getElementById('save-bar');
    const there = bar !== null && editor.open && !roasts.hasAttribute('hidden') && doc.defaultView?.getComputedStyle(bar).position !== 'static';
    const page = doc.documentElement;
    page.style.setProperty('--bar', `${there ? bar.offsetHeight : 0}px`);
    // near the end of the page the bar is back in its own place, above the bottom of the window. A message goes over it only while the two would meet
    const { top, bottom } = there ? bar.getBoundingClientRect() : { top: Infinity, bottom: Infinity };
    const height = page.clientHeight;
    page.style.setProperty('--lift', `${top < height && height - bottom < 80 ? Math.round(height - top) : 0}px`);
  };

  const tiersBox = el(doc, 'div', { id: 'tiers' });
  // made before the tiers are first drawn, so it can be switched off at the limit from the start
  const addTier = button('add-tier', 'Add a group', () => {
    if (form.spotted.length >= LIMITS.tiers) return;
    const next = Math.max(0, ...form.spotted.map((t) => Number(t.from) || 0)) + 3;
    form = { ...form, spotted: [...form.spotted, { from: String(next), lines: '' }] };
    renderTiers();
    tiersBox.querySelector<HTMLElement>('.tier:last-child .from')?.focus(); // on into it: a screen reader says which group it is
  });
  const renderTiers = (): void => {
    if (tiersBox.contains(wrongNote)) unmark();
    tiersBox.replaceChildren();
    for (const [i, tier] of form.spotted.entries()) {
      const from = el(doc, 'input', { type: 'number', min: '0', step: '1', class: 'from', autocomplete: 'off', 'aria-label': `How many refreshes before group ${i + 1} starts` });
      from.value = tier.from;
      const unit = el(doc, 'span', {}, from.value === '1' ? ' refresh' : ' refreshes');
      from.addEventListener('input', () => {
        unit.textContent = from.value === '1' ? ' refresh' : ' refreshes';
        form = { ...form, spotted: form.spotted.map((t, j) => (j === i ? { ...t, from: from.value } : t)) };
      });
      const lines = el(doc, 'textarea', { rows: '4', autocomplete: 'off', 'aria-label': `The lines in group ${i + 1}, one per row` });
      lines.value = tier.lines;
      lines.addEventListener('input', () => {
        form = { ...form, spotted: form.spotted.map((t, j) => (j === i ? { ...t, lines: lines.value } : t)) };
      });
      const remove = button(`remove-tier-${i}`, 'Remove group', () => {
        // the first group is for a new ad, so whichever comes first starts at 0
        showPreview(''); // it may have been one of these
        form = { ...form, spotted: form.spotted.filter((_, j) => j !== i).map((t, j) => (j === 0 ? { ...t, from: '0' } : t)) };
        renderTiers();
        addTier.focus();
        setStatus(`Group ${i + 1} is gone.`); // (also in place of an error about it)
      }, 'ghost');
      remove.disabled = form.spotted.length <= 1;
      remove.setAttribute('aria-label', `Remove group ${i + 1}`);
      tiersBox.append(
        el(
          doc,
          'div',
          { class: 'tier' },
          i === 0 ? el(doc, 'span', {}, 'On the first try') : el(doc, 'label', {}, 'If it comes back, after ', from, unit),
          lines,
          remove,
        ),
      );
    }
    // a pack may have no more tiers than the validator allows; do not offer one it would refuse
    addTier.disabled = form.spotted.length >= LIMITS.tiers;
  };

  const listArea = (id: keyof Pick<PackForm, 'checking' | 'cleared' | 'gaveUp'>, label: string): HTMLElement => {
    const area = el(doc, 'textarea', { id, rows: '4', autocomplete: 'off' });
    area.value = form[id];
    area.addEventListener('input', () => {
      form = { ...form, [id]: area.value };
    });
    return el(doc, 'label', { class: 'block' }, label, area);
  };

  /** Push the current `form` into every editor control (after loading a pack). */
  const syncEditor = (): void => {
    unmark();
    showPreview('');
    nameInput.value = form.name;
    renderTiers();
    for (const id of ['checking', 'cleared', 'gaveUp'] as const) {
      const area = doc.getElementById(id) as HTMLTextAreaElement | null;
      if (area !== null) area.value = form[id];
    }
  };

  /**
   * The pack to save or export. The name is cleaned first and the box is set to the result, so
   * what the box shows is always what is stored.
   */
  const packFromEditor = (): ReturnType<typeof formToPack> => {
    form = cleanForm(form);
    if (nameInput.value !== form.name) nameInput.value = form.name;
    return formToPack(form);
  };
  /** True when leaving or loading something else would lose what is in the editor. */
  const unsaved = (): boolean => JSON.stringify(form) !== untouched;
  /** Loading something else over unsaved editor content (typed or imported) needs a yes. */
  const mayReplace = (): boolean => !unsaved() || deps.confirm("Replace what's in the editor? You haven't saved it.");
  /**
   * `kept` says whether the pack can be had again without the editor: a built-in pack can, so it
   * becomes the clean state; a pack from a file cannot be counted on, so it stays unsaved until
   * Save pack (unless it is exactly what the editor already held, when nothing is at stake).
   */
  const fillEditor = (pack: RoastPack, kept: boolean): void => {
    asOpened = false;
    form = cleanForm(packToForm(pack));
    basis = JSON.stringify(pack);
    if (kept) untouched = JSON.stringify(form);
    syncEditor();
  };

  const importInput = el(doc, 'input', { id: 'import-file', type: 'file', accept: '.json,application/json', hidden: '' });
  importInput.addEventListener('change', () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    if (file === undefined) return;
    void (async () => {
      try {
        if (file.size > MAX_IMPORT_BYTES) throw new Error('That file is too big to be a roast pack.');
        const text = await deps.readFile(file).catch(() => {
          throw new Error("That file can't be read."); // not in the browser's own words
        });
        let data: unknown;
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error("That file isn't a roast pack.");
        }
        if (typeof data === 'object' && data !== null && !('spotted' in data)) {
          // the other file this page makes is the likeliest mix-up: name it
          throw new Error('episodes' in data ? 'That file is a history export, not a roast pack.' : "That file isn't a roast pack.");
        }
        const parsed = parsePack(data);
        if (!parsed.ok) throw new Error(parsed.error);
        if (!mayReplace()) return;
        fillEditor(parsed.pack, false);
        setStatus(`"${form.name}" is in the editor. It isn't saved until you press Save pack.`);
      } catch (err) {
        setStatus(`That didn't import. ${err instanceof Error ? err.message : "That file can't be read."}`, 'error');
      }
    })();
  });

  const loadBuiltIn = (pack: RoastPack): void => {
    if (!mayReplace()) return;
    fillEditor({ ...pack, name: 'My pack' }, true);
    setStatus(`"${pack.name}" is in the editor. Change what you like, then press Save pack.`);
  };

  // always there, so that a screen reader hears what comes into it; the joke on black lies in it only after a press
  const preview = el(doc, 'div', { id: 'preview', role: 'status' });
  const showPreview = (line: string): void => {
    preview.replaceChildren(...(line === '' ? [] : [el(doc, 'div', { class: 'preview' }, line)]));
    placeBar();
  };
  let lastPreview: string | undefined;

  const editor = el(
    doc,
    'details',
    { id: 'editor', class: 'panel' },
    editorName,
    el(doc, 'p', { class: 'hint' }, 'One line per row, just plain words.'),
    el(
      doc,
      'div',
      { class: 'buttons' },
      button('start-mild', `Start from ${DEFAULT_PACK.name}`, () => loadBuiltIn(DEFAULT_PACK)),
      button('start-edgy', `Start from ${EDGY_PACK.name}`, () => loadBuiltIn(EDGY_PACK)),
      button('import-btn', 'Import from file', () => importInput.click()),
      // (up here with its counterpart: at the end of the editor a message could lie on it)
      button('export-pack', 'Export as file', () => {
        const result = packFromEditor();
        if (!result.ok) {
          setStatus(`One thing to fix before you export it. ${result.error}`, 'error');
          markWrong(fieldFor(result.error), result.error);
          return;
        }
        deps.download('nobody-asked-pack.json', new Blob([JSON.stringify(result.pack, null, 2)], { type: 'application/json' }));
        setStatus('Your pack is saved as a file.');
      }),
      importInput,
    ),
    el(doc, 'label', { class: 'block' }, 'Pack name', nameInput),
    el(doc, 'h3', {}, 'When an ad is spotted'),
    el(doc, 'p', { class: 'hint' }, 'The first group is for a new ad. If the ad keeps coming back, the next group takes over once the page has refreshed that many times.'),
    tiersBox,
    addTier,
    listArea('checking', 'Right after a refresh, while it checks'),
    listArea('cleared', 'When the ad is gone'),
    listArea('gaveUp', 'When we give up and just cover the ad'),
    // in view for as long as the editor is: the first joke is 2,000 px above the end of it
    el(
      doc,
      'div',
      { id: 'save-bar', class: 'save-bar' },
      preview,
      el(
        doc,
        'div',
        { class: 'buttons' },
        button('save-pack', 'Save pack', async () => {
          const result = packFromEditor();
          if (!result.ok) {
            setStatus(result.error, 'error');
            markWrong(fieldFor(result.error), result.error);
            return;
          }
          if (unreadablePack && !deps.confirm("You still have an older pack saved that this version can't read. Replace it with the one in the editor?")) return;
          const saved = JSON.stringify(customPack);
          if (customPack !== null && saved !== basis && saved !== JSON.stringify(result.pack) && !deps.confirm(`This replaces your saved pack "${customPack.name}". Want a copy of the old one? Cancel, open Settings in a new tab and export it there first.`)) return;
          unmark();
          const typed = JSON.stringify(form); // what is being saved: more may be typed before the answer
          const before = settings.packChoice;
          // write first, then show it: a failed save must not leave the page claiming it worked
          try {
            await saveSettings({ packChoice: 'custom' }, { [KEYS.customPack]: result.pack });
          } catch (err) {
            settings = { ...settings, packChoice: before };
            throw err;
          }
          // (which pack is saved now, this page is told like any other, below: another tab may have saved one since)
          basis = JSON.stringify(result.pack);
          untouched = typed;
          asOpened = true; // the editor holds what is saved: it may follow again
          syncSettingsControls();
          refreshCustomNote();
          drawCard();
          setStatus(`"${result.pack.name}" is saved, and you're using it now.`);
        }, 'primary'),
        button('preview-line', 'Preview a line', () => {
          const lines = toLines(form.spotted.map((t) => t.lines).join('\n'));
          lastPreview = pickLine(lines, Math.random, lastPreview);
          // where the bar isn't stuck to the window, the joke would push the button out from under the pointer
          const button = doc.getElementById('preview-line');
          const was = button?.getBoundingClientRect().top ?? 0;
          showPreview(lastPreview === '' ? 'Write a line first.' : lastPreview);
          const moved = (button?.getBoundingClientRect().top ?? 0) - was;
          if (Math.abs(moved) >= 1) doc.defaultView?.scrollBy(0, moved);
        }),
      ),
    ),
  );
  renderTiers();
  editor.addEventListener('input', () => showPreview('')); // it may be the very line that is being changed
  editor.addEventListener('toggle', () => placeBar());

  const roasts = section('roasts', 'Roasts', packCards, customNote, editor);

  // ---- dodge history (local log of the last ads; no video titles, links or account details) ----
  const histCount = el(doc, 'strong', { id: 'hist-episodes' });
  const histWords = el(doc, 'b', {});
  const histDetail = el(doc, 'p', { id: 'hist-detail' });
  const historyList = el(doc, 'div', { id: 'history-list' });
  const bars = el(doc, 'ul', { class: 'panel bars' });
  const aside = el(doc, 'p', { id: 'chart-aside', class: 'hint' });
  let historyShown = HISTORY_FIRST;
  let shownAds: EpisodeRecord[] = [];
  const historyEmpty = el(doc, 'p', { id: 'history-empty', class: 'hint' }, 'Nothing yet. The first ad it deals with will show up here.');

  const renderChart = (): void => {
    const rows = chartRows(history);
    const most = Math.max(...rows.map((r) => r.ads));
    bars.classList.remove('grow'); // drawn again is not opened again
    bars.replaceChildren(
      ...rows.map((row) => {
        const bar = el(doc, 'span', { class: row.ads === most ? 'bar most' : 'bar' });
        bar.style.setProperty('--share', String(row.ads / most));
        return el(doc, 'li', {}, el(doc, 'span', {}, row.name), el(doc, 'span', { class: 'track' }, bar, el(doc, 'b', { class: 'figure' }, String(row.ads))));
      }),
    );
    aside.textContent = [rows.some((r) => r.name === COMPLICATED) ? `"${COMPLICATED}" is for the ones that were cut short, ended by themselves or wouldn't leave.` : '', chartAside(history)].filter((s) => s !== '').join(' ');
    aside.hidden = aside.textContent === '';
  };

  let midnight: ReturnType<typeof setTimeout> | undefined;
  const renderHistory = (): void => {
    clearTimeout(midnight);
    const tomorrow = new Date();
    tomorrow.setHours(24, 0, 1, 0);
    midnight = setTimeout(() => { if (historyList.isConnected) renderHistory(); }, tomorrow.getTime() - Date.now());
    renderChart();
    const words = historyWords(summarize(history), history);
    histCount.textContent = words.count;
    histWords.textContent = ` ${words.headline}`;
    setText('hist-main', words.main);
    histDetail.textContent = words.detail;
    histDetail.hidden = words.detail === '';
    historyEmpty.hidden = history.length > 0;
    historyFilled.hidden = history.length === 0;
    historyMore.hidden = history.length <= historyShown;
    historyCount.textContent = `These are the newest ${historyShown}. Export history has them all.`;
    // another tab may log an ad while this one is read: the keyboard stays on the ad it was on
    const focused = shownAds[[...historyList.querySelectorAll('li')].indexOf(doc.activeElement as HTMLLIElement)]?.at;
    shownAds = history.slice(-historyShown).reverse();
    // newest first, as they were logged; the ads of a day in a list of their own
    const now = Date.now();
    let day = '';
    let list: HTMLElement | null = null;
    historyList.replaceChildren();
    for (const e of shownAds) {
      const words = dayWords(e.at, now);
      if (list === null || words !== day) {
        day = words;
        list = el(doc, 'ul', { class: 'panel' });
        const heading = el(doc, 'div', { class: 'day' }, el(doc, 'h4', {}, day));
        // all of that day's ads, not only the ones on show. With the log full, its oldest day may have had more: say nothing there
        const cut = history.length >= MAX_EPISODES && dayWords(history[0]?.at ?? 0, now) === day;
        const ads = history.filter((h) => h.again !== true && dayWords(h.at, now) === day).length;
        // none: the only one that day was yesterday's ad, back after midnight
        if (!cut && ads > 0) heading.append(el(doc, 'span', { class: 'day-count' }, ads === 1 ? '1 ad' : `${ads} ads`));
        historyList.append(heading, list);
      }
      const { what, about } = adWords(e);
      list.append(el(doc, 'li', { tabindex: '-1' }, el(doc, 'span', { class: 'time' }, timeWords(e.at)), el(doc, 'div', {}, el(doc, 'p', { class: 'what' }, what), el(doc, 'p', { class: 'about-ad' }, about))));
    }
    if (focused !== undefined) historyList.querySelectorAll('li')[shownAds.findIndex((e) => e.at === focused)]?.focus({ preventScroll: true });
  };

  // a page left open overnight: "Today" is yesterday by now
  doc.addEventListener('visibilitychange', () => {
    if (historyList.isConnected && doc.visibilityState !== 'hidden') renderHistory();
  });

  const historyCount = el(doc, 'p', { id: 'history-shown', class: 'hint' });
  const historyMore = el(
    doc,
    'div',
    { id: 'history-more' },
    historyCount,
    button('show-more', 'Show more', () => {
      const before = historyShown;
      historyShown += HISTORY_MORE;
      renderHistory();
      // on to the first new one: the button is below them now, or gone
      historyList.querySelectorAll('li')[before]?.focus({ preventScroll: true });
    }),
  );
  // the same ads, told one by one or drawn. It starts with the diary every time: nothing about it is stored
  const diary = el(
    doc,
    'div',
    { id: 'diary' },
    historyList,
    historyMore,
    el(doc, 'p', { class: 'hint' }, "The clock starts when it spots the ad and stops when your video is back. If several ads came in a row, the length is only the first one's."),
  );
  const chart = el(doc, 'div', { id: 'chart' }, bars, aside);
  const viewTitle = el(doc, 'h3', { id: 'view-title' });
  const viewChoice = el(doc, 'div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Diary or chart' });
  const show = (view: 'diary' | 'chart'): void => {
    diary.hidden = view !== 'diary';
    chart.hidden = view !== 'chart';
    viewTitle.textContent = view === 'diary' ? 'Day by Day' : 'How They Took It';
  };
  for (const [view, label] of [['diary', 'Diary'], ['chart', 'Chart']] as const) {
    const input = el(doc, 'input', { type: 'radio', name: 'history-view', value: view });
    input.checked = view === 'diary';
    input.addEventListener('change', () => {
      bars.classList.add('grow');
      show(view);
    });
    viewChoice.append(el(doc, 'label', {}, input, el(doc, 'span', {}, label)));
  }
  show('diary');

  const historyFilled = el(
    doc,
    'div',
    { id: 'history-filled' },
    el(
      doc,
      'div',
      { class: 'told' },
      el(doc, 'p', { id: 'hist-headline' }, histCount, histWords),
      el(doc, 'p', { id: 'hist-main' }),
      histDetail,
    ),
    el(doc, 'div', { class: 'view-head' }, viewTitle, viewChoice),
    diary,
    chart,
    el(doc, 'h3', { class: 'group' }, 'Keep It or Bin It'),
    el(
      doc,
      'div',
      { class: 'panel' },
      actionRow('Export history', 'All of it, as a file on your computer.', button('export-history', 'Export', () => {
        deps.download(
          'nobody-asked-history.json',
          new Blob([exportHistory(history, { version: deps.version, now: Date.now() })], { type: 'application/json' }),
        );
        setStatus('Your history is saved as a file.');
      }), 'Export history'),
      actionRow('Copy summary', 'A few lines to paste anywhere.', button('copy-summary', 'Copy', () => copyOut(summaryText(summarize(history), deps.version), "The summary's copied.")), 'Copy summary'),
      actionRow('Clear history', "You can't get it back. Your stats stay as they are.", button('clear-history', 'Clear', async () => {
        if (!deps.confirm("Clear the whole history? You can't get it back. Your stats stay as they are.")) return;
        historyShown = HISTORY_FIRST;
        await clear(KEYS.history, []); // (and the page is told of it like any other)
        stayOn('history');
        setStatus("The history's gone.");
      }, 'danger'), 'Clear history'),
    ),
  );
  const historySection = section(
    'history',
    'Dodge History',
    el(doc, 'p', { class: 'hint' }, 'Your last 100 ads, kept only in this browser. There are no video titles, links or account details in it.'),
    historyEmpty,
    historyFilled,
  );

  // ---- about ----
  const about = section(
    'about',
    'About & Privacy',
    el(doc, 'h3', { class: 'group' }, 'What It Knows About You'),
    el(
      doc,
      'ul',
      { class: 'panel about' },
      el(doc, 'li', {}, 'No accounts, no tracking, and it never phones home.'),
      el(doc, 'li', {}, 'Settings, stats, history and your own roasts live in this browser only. Removing the extension deletes them. You can save your history and your roasts as files, but only the roasts can be loaded again.'),
      el(doc, 'li', {}, 'It reads YouTube pages to spot ads. The history says when each ad came, how long it was, what happened to it, and why one was only covered. It never keeps video titles or anything about your account.'),
      el(doc, 'li', {}, 'To put you back in the right place, a YouTube tab remembers which video is on and where you were. That stays in the tab, and goes when you close it.'),
      el(doc, 'li', {}, 'It never uses your microphone or camera. Whatever your dog says stays between you and the dog.'),
      el(doc, 'li', {}, "The share buttons do nothing until you press one. Then the site you picked, or your computer's share window, opens with your numbers and any roast line you added."),
    ),
    el(doc, 'h3', { class: 'group' }, 'What to Expect'),
    el(
      doc,
      'ul',
      { class: 'panel about' },
      el(doc, 'li', {}, "No AI inside. It's plain code that follows fixed rules, so it won't be organising anyone's wedding."),
      el(doc, 'li', {}, 'It spares you the ad, not the wait. Your video is usually back in ten to fifteen seconds, and later if the ad keeps coming back.'),
      el(doc, 'li', {}, 'In "Mute and cover" the ad still runs, silent and hidden. Those count as covered, not dodged.'),
      el(doc, 'li', {}, "It doesn't refresh while you're typing, whether it's a search or a comment, and an unfinished comment is never refreshed away. What you type is never kept or sent. The history only says that you had something half written."),
    ),
    el(doc, 'h3', { class: 'group' }, 'If You Need a Hand'),
    el(
      doc,
      'div',
      { class: 'panel' },
      actionRow('Report a problem', 'Copies your settings, your numbers, your browser and your last ten ads as text. Read it before you post it.', button('report-problem', 'Copy report', () =>
        copyOut(
          problemReport({ version: deps.version, browser: deps.browser, settings, history }),
          "The report's copied. Read it, then post it on GitHub.",
        ),
      )),
      actionRow('Post it on GitHub', "Opens a new page where you paste the report. You'll need a GitHub account.", el(doc, 'a', { id: 'open-github', class: 'btn', href: 'https://github.com/Sugarcane-SK/nobody-asked/issues/new/choose', target: '_blank', rel: 'noopener noreferrer' }, 'Open'), 'Open GitHub to report a problem'),
      // a new tab: this page, and anything typed into the editor, stays as it is
      actionRow('The welcome page', 'The demo, and what to know first.', el(doc, 'a', { id: 'replay-tour', class: 'btn', href: 'welcome.html', target: '_blank', rel: 'noopener' }, 'Open'), 'Open the welcome page again'),
      actionRow('Version', "The one you're using now.", el(doc, 'span', { id: 'version' }, deps.version)),
    ),
  );

  about.querySelectorAll<HTMLElement>('.setting:has(a)').forEach(oncePerPress);

  // ---- layout ----
  const SECTIONS: [string, string][] = [
    ['overview', 'What It Does'],
    ['stats', 'Stats & Sharing'],
    ['roasts', 'Roasts'],
    ['history', 'Dodge History'],
    ['about', 'About & Privacy'],
  ];
  const nav = el(
    doc,
    'nav',
    { class: 'side', 'aria-label': 'Settings pages' },
    el(doc, 'div', { class: 'brand' }, el(doc, 'span', { class: 'logo-n', 'aria-hidden': 'true' }), el(doc, 'h1', { class: 'wordmark' }, 'Nobody Asked', el(doc, 'span', { class: 'stop' }, '.'))),
    ...SECTIONS.map(([id, label]) => el(doc, 'a', { href: `#${id}` }, label)),
  );
  const pages = [overview, statsSection, roasts, historySection, about];
  // the menu can be missed, so the foot of each page leads to the ones on either side of it
  const turn = (which: 'previous' | 'next', word: string) => {
    const name = el(doc, 'b', {});
    return { name, link: el(doc, 'a', { class: which }, el(doc, 'span', {}, word), name) };
  };
  const [before, after] = [turn('previous', 'Previous'), turn('next', 'Next')];
  const pager = el(doc, 'nav', { class: 'pager', 'aria-label': 'Previous and next page' }, before.link, after.link);
  const isPage = (id: unknown): id is string => SECTIONS.some(([known]) => known === id);
  /** Open one page and close the others. A closed one is still there for "find on page", and keeps what was typed in it. */
  const openPage = (id: string): void => {
    for (const page of pages) {
      if (page.id === id) page.removeAttribute('hidden');
      else page.setAttribute('hidden', 'until-found');
    }
    for (const link of nav.querySelectorAll('a')) {
      if (link.getAttribute('href') === `#${id}`) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    const at = SECTIONS.findIndex(([known]) => known === id);
    for (const [{ link, name }, to] of [[before, SECTIONS[at - 1]], [after, SECTIONS[at + 1]]] as const) {
      link.hidden = to === undefined;
      if (to !== undefined) link.setAttribute('href', `#${to[0]}`);
      name.textContent = to?.[1] ?? '';
    }
    placeBar();
    doc.title = `${SECTIONS.find(([known]) => known === id)?.[1] ?? ''}, Nobody Asked settings`;
  };
  const view = doc.defaultView;
  const inAddress = (): string => {
    const id = view?.location.hash.slice(1);
    return isPage(id) ? id : 'overview';
  };
  /** Open a page at its top, with the keyboard on its heading. */
  const landOn = (id: string): void => {
    openPage(id);
    doc.documentElement.scrollTop = 0;
    focusHeading(doc.getElementById(id));
  };
  /** Go to a page as somebody asked, so that Back returns from it. */
  const goTo = (id: string): void => {
    if (inAddress() !== id) view?.history.pushState(null, '', `#${id}`);
    landOn(id);
  };
  const turnTo = (event: MouseEvent): void => {
    const id = (event.target as Element).closest('a')?.getAttribute('href')?.slice(1);
    // with a key held down it's meant for a new tab or window, which the browser does by itself
    if (!isPage(id) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    goTo(id);
  };
  nav.addEventListener('click', turnTo);
  pager.addEventListener('click', turnTo);
  view?.addEventListener('resize', placeBar);
  view?.addEventListener('scroll', () => { if (editor.open && nav.isConnected) placeBar(); }, { passive: true });
  if (view !== null) view.history.scrollRestoration = 'manual'; // it would remember a place on another page
  view?.addEventListener('popstate', () => {
    if (nav.isConnected) landOn(inAddress());
  });

  /** Push `settings` into every control (after another options tab or the popup changed them). */
  function syncSettingsControls(): void {
    const enabledBox = doc.getElementById('enabled') as HTMLInputElement | null;
    if (enabledBox !== null) enabledBox.checked = settings.enabled;
    const soundBox = doc.getElementById('sound') as HTMLInputElement | null;
    if (soundBox !== null) soundBox.checked = settings.sound;
    syncPackRadios();
    for (const [style, radio] of styleRadios) radio.checked = settings.cardStyle === style;
    limitSelect.value = String(settings.maxReloads);
    waitSelect.value = String(settings.refreshWait);
    syncTheme();
    syncMode();
    syncCardControls();
  }

  const content = el(doc, 'div', { class: 'content' }, ...pages, pager, status);
  // "find on page" found something on a closed page: open that one, and let the browser go to the words
  content.addEventListener('beforematch', (event) => {
    const id = (event.target as Element).id;
    if (!isPage(id)) return;
    if (inAddress() !== id) view?.history.pushState(null, '', `#${id}`);
    openPage(id);
  });
  root.replaceChildren(nav, content);
  syncCardControls();
  renderStats();
  renderHistory();
  openPage(inAddress());

  /** Open the page the popup just asked for. Old or unknown requests are ignored. */
  const jumpTo = (raw: unknown, opening = false): void => {
    const ask = raw as { section?: unknown; at?: unknown } | null | undefined;
    // (from the future: the clock was put back since)
    if (typeof ask?.at !== 'number' || Math.abs(Date.now() - ask.at) > JUMP_FRESH_MS) return;
    if (!isPage(ask.section)) return;
    goTo(ask.section);
    // Done with, so the next tab opens on its first page. Not when a tab that was open already hears of it: the new one has yet to read it
    if (opening) void (async () => deps.store.set({ [KEYS.jump]: 0 }))().catch(() => {});
  };
  // a page in the address was asked for later than that, by a reload or a link: it wins. Unless the browser
  // had put this tab to sleep, when it's the popup that has just woken it
  if (!isPage(view?.location.hash.slice(1)) || (doc as Document & { wasDiscarded?: boolean }).wasDiscarded === true) jumpTo(stored[KEYS.jump], true);

  // Reloading or leaving throws away an unsaved pack in the editor, typed or imported. Ask first, but only
  // then: a page with nothing to lose must close without a question.
  doc.defaultView?.addEventListener('beforeunload', (event) => {
    if (!nav.isConnected || !unsaved()) return;
    event.preventDefault();
    event.returnValue = '';
  });

  // Everything can change from elsewhere while this page is open: stats from YouTube tabs, and
  // settings or the saved pack from the popup or a second options tab. Keep this page's copy
  // current, so its next save never writes an out-of-date object over someone else's change.
  deps.store.subscribe((key, value) => {
    if (key === KEYS.stats) {
      stats = readStats(value, cleared.stats);
      renderStats();
    } else if (key === KEYS.history) {
      history = readHistory(value, cleared.history);
      renderHistory();
    } else if (key === KEYS.statsCleared) {
      cleared.stats = value;
      stats = readStats(stats, value);
      renderStats();
    } else if (key === KEYS.historyCleared) {
      cleared.history = value;
      history = readHistory(history, value);
      renderHistory();
    } else if (key === KEYS.settings) {
      if (!takeSettings(value)) return;
      syncSettingsControls();
      renderStats();
    } else if (key === KEYS.customPack) {
      customPack = parseCustomPack(value);
      unreadablePack = isUnreadable(value);
      if (asOpened && !unsaved() && customPack !== null && JSON.stringify(customPack) !== basis) {
        fillEditor(customPack, true);
        asOpened = true;
      }
      refreshCustomNote();
      syncCardControls();
    } else if (key === KEYS.jump) {
      jumpTo(value);
    }
  });
}
