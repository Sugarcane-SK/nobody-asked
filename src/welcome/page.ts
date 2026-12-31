// The welcome page, opened once after installing. Its job is to fix the "silent first run": it says
// the extension is on, shows what to look for, and plays a harmless demo of the overlay on a fake
// ad, using the very same overlay code that runs on YouTube. All text goes in through textContent.

import { createOverlay, type Overlay } from '../content/overlay';
import type { RoastPack } from '../core/roasts';
import { DEFAULT_SETTINGS, parseCustomPack, parseSettings, resolvePack, type Settings } from '../core/settings';
import { KEYS, type KeyValueStore } from '../core/storage';
import { showTheme } from '../ui/theme';
import { drawScene } from './scene';

export interface WelcomeDeps {
  /** null when chrome.storage is unavailable: the demo then uses the default pack. */
  store: KeyValueStore | null;
  openOptions(): void;
  closeTab(): void;
}

/** How long each stage of the demo stays up, in milliseconds. */
export const DEMO_STEP_MS = 2800;

type Attrs = Record<string, string>;

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const child of children) node.append(typeof child === 'string' ? doc.createTextNode(child) : child);
  return node;
}

export async function mountWelcome(doc: Document, deps: WelcomeDeps): Promise<void> {
  const root = doc.getElementById('app');
  if (root === null) throw new Error('welcome page: #app not found');

  // the demo uses whichever roast pack the user has chosen (the mild one on a fresh install)
  const chosen: Chosen = { settings: DEFAULT_SETTINGS, customPack: null, note: FIRST_NOTE };
  /** What the words on the page depend on. */
  const words = (): string => JSON.stringify([chosen.settings.enabled, chosen.settings.mode, chosen.settings.inFullScreen]);
  let drawn = '';
  let playing = false;
  // This page sends people to Settings itself, and they come back to it: it has to have heard what they chose. Not in the middle of the demo.
  const draw = (): void => {
    if (playing || words() === drawn) return;
    drawn = words();
    drawWelcome(doc, root, deps, chosen, (on) => {
      playing = on;
      if (!on) queueMicrotask(draw);
    });
  };
  if (deps.store !== null) {
    try {
      const saved = await deps.store.get([KEYS.settings, KEYS.customPack]);
      chosen.settings = parseSettings(saved[KEYS.settings]);
      showTheme(doc, chosen.settings.theme);
      chosen.customPack = parseCustomPack(saved[KEYS.customPack]);
    } catch {
      /* unreadable storage: the default pack is fine */
    }
    deps.store.subscribe((key, value) => {
      if (key === KEYS.customPack) chosen.customPack = parseCustomPack(value);
      if (key !== KEYS.settings) return;
      chosen.settings = parseSettings(value);
      showTheme(doc, chosen.settings.theme);
      draw();
    });
  }
  draw();
}

/** What the viewer has chosen, kept up to date while the page is open. */
interface Chosen {
  settings: Settings;
  customPack: RoastPack | null;
  /** The line under the demo. */
  note: string;
}

const FIRST_NOTE = 'This is the real cover, on a pretend ad.';

function drawWelcome(doc: Document, root: HTMLElement, deps: WelcomeDeps, chosen: Chosen, demoRuns: (on: boolean) => void): void {
  const { settings } = chosen;
  // The page describes what THIS install will do: on or off, and which of the two modes.
  const on = settings.enabled;
  const coverMode = settings.mode === 'cover';

  // ---- the demo stage: a fake ad that the real overlay will cover ----
  const fakeAd = el(
    doc,
    'div',
    { class: 'fake-ad' },
    el(doc, 'small', {}, 'A pretend ad'),
    'Premium sparkling water for people who are busy being targeted',
  );
  const caption = el(doc, 'span');
  const fakeVideo = el(doc, 'div', { class: 'fake-video', hidden: '' }, drawScene(doc), caption);
  /** After the pretend reload the pretend ad is gone, so the stage must not still show it. */
  const showAd = (on: boolean, words = ''): void => {
    fakeAd.hidden = !on;
    fakeVideo.hidden = on;
    caption.textContent = words;
  };
  const stage = el(
    doc,
    'div',
    { id: 'movie_player', class: 'stage', role: 'group', 'aria-label': 'A demo with a pretend ad' },
    fakeAd,
    fakeVideo,
  );
  const demoNote = el(doc, 'p', { id: 'demo-note', class: 'hint', 'aria-live': 'polite' }, chosen.note);
  /** Kept outside the page too: it may be drawn again the moment the demo ends, and the last words must survive that. */
  const say = (words: string): void => {
    demoNote.textContent = chosen.note = words;
  };

  let overlay: Overlay | null = null;
  let timers: ReturnType<typeof setTimeout>[] = [];
  let running = false;
  const demoButton = el(doc, 'button', { id: 'demo', type: 'button', class: 'btn primary' }, 'Play the demo');
  // The button is beside the stage, not inside it: the overlay covers everything inside. It comes
  // first so that Tab, from where it was, goes on into the overlay's own button.
  const frame = el(doc, 'div', { class: 'demo-frame' }, demoButton, stage);

  /** Which of the three steps is happening. None before the demo and none after it. */
  const lightUp = (which: number): void => {
    steps.forEach((li, i) => (i + 1 === which ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current')));
  };

  const stopDemo = (): void => {
    lightUp(0);
    for (const t of timers) clearTimeout(t);
    timers = [];
    running = false;
    demoRuns(false);
    demoButton.removeAttribute('aria-disabled');
    demoButton.textContent = 'Play the demo again';
  };

  const startDemo = (): void => {
    if (running) return;
    for (const t of timers) clearTimeout(t); // the last step's light may still be waiting to go out
    timers = [];
    running = true;
    demoRuns(true);
    // not hidden or disabled: either would drop the keyboard's place on the page
    demoButton.setAttribute('aria-disabled', 'true');
    demoButton.textContent = 'Playing the demo';
    say(FIRST_NOTE);
    overlay ??= createOverlay({
      doc,
      pack: resolvePack(chosen.settings, chosen.customPack),
      onLetItPlay: () => {
        stopDemo();
        demoButton.focus(); // the button that was pressed is about to go
        say(coverMode
          ? 'That\'s the "Let this one play" button. On YouTube it lifts the cover, turns the sound back on and lets the ad run.'
          : 'That\'s the "Let this one play" button. On YouTube it stops the refreshing and lets the ad run.');
      },
    });
    overlay.setPack(resolvePack(chosen.settings, chosen.customPack));
    showAd(true);
    lightUp(1);
    // on a low screen the end of the ad, with "Let this one play", is out of sight, and so are the steps. The ad
    // comes last: where both don't fit, it's the one to see
    steps[0]?.parentElement?.scrollIntoView?.({ block: 'nearest' });
    stage.scrollIntoView?.({ block: 'nearest' });
    overlay.spotted(0, 'pre', coverMode);
    if (coverMode) {
      // no reload in this mode: the pretend ad runs out under the cover, then the cover lifts
      timers.push(
        setTimeout(() => lightUp(2), DEMO_STEP_MS),
        setTimeout(() => {
          showAd(false, 'Your video, carrying on');
          overlay?.hide();
          stopDemo();
          say('The ad ended by itself. The cover lifts and the sound comes back.');
          lightUp(3);
          timers.push(setTimeout(() => lightUp(0), DEMO_STEP_MS));
        }, DEMO_STEP_MS * 2),
      );
      return;
    }
    timers.push(
      setTimeout(() => {
        showAd(false, 'Your video'); // whether it's back is what the slip is asking
        overlay?.checking(1);
        lightUp(2);
      }, DEMO_STEP_MS),
      setTimeout(() => {
        showAd(false, 'Your video, back where it was');
        overlay?.cleared(1, 12_000);
        say('That was the quick version. A real one usually takes ten to fifteen seconds.');
        lightUp(3);
      }, DEMO_STEP_MS * 2),
      setTimeout(() => {
        overlay?.hide();
        stopDemo();
      }, DEMO_STEP_MS * 2 + 4200),
    );
  };
  demoButton.addEventListener('click', startDemo);

  const optionsButton = el(doc, 'button', { id: 'open-options', type: 'button', class: 'btn' }, 'Settings');
  optionsButton.addEventListener('click', () => deps.openOptions());
  const closeButton = el(doc, 'button', { id: 'close-tab', type: 'button', class: 'btn' }, 'Got it');
  closeButton.addEventListener('click', () => deps.closeTab());

  // a page that refreshes by itself is hardest on somebody who hears it or steps through it key by key: they are named here
  const noRefreshButton = el(doc, 'button', { id: 'open-settings', type: 'button', class: 'btn' }, 'Open Settings');
  noRefreshButton.addEventListener('click', () => deps.openOptions());
  const noRefresh = el(
    doc,
    'div',
    { id: 'no-refresh', class: 'panel setting' },
    el(
      doc,
      'div',
      {},
      el(doc, 'b', {}, 'Rather it never refreshed?'),
      el(doc, 'span', { class: 'help' }, 'Choose "Mute and cover" in Settings, and the ad stays silent and hidden until it ends. If you use a screen reader or only the keyboard, it\'s the easier one.'),
    ),
    noRefreshButton,
  );

  // ---- page: left aligned and plain; the demo does the explaining ----
  const step = (text: string): HTMLElement => el(doc, 'li', {}, text);
  const steps = [
    step("An ad starts. It's muted and covered with one line."),
    step(coverMode ? "It stays muted and covered until the ad ends by itself. The page isn't refreshed." : 'The page refreshes and puts you back where you were.'),
    step(coverMode ? 'Then the cover lifts and the sound comes back.' : 'Gone? Carry on watching. Still there? It goes round again.'),
  ];
  const card = (title: string, ...items: HTMLElement[]): HTMLElement => el(doc, 'div', { class: 'panel' }, el(doc, 'h3', {}, title), el(doc, 'ul', {}, ...items));

  const had = root.contains(doc.activeElement) ? doc.activeElement?.id : undefined;
  root.replaceChildren(
    el(
      doc,
      'section',
      { id: 'ready' },
      el(doc, 'div', { class: 'brand' }, el(doc, 'span', { class: 'logo-n', 'aria-hidden': 'true' }), el(doc, 'span', { class: 'wordmark' }, 'Nobody Asked', el(doc, 'span', { class: 'stop' }, '.'))),
      el(doc, 'h1', {}, on ? "It's already on." : "It's switched off."),
      el(
        doc,
        'p',
        { class: 'sub' },
        on
          ? `When a YouTube ad starts, it mutes the ad and covers it with one dry line${coverMode ? ' until it ends' : ', then refreshes the page and puts you back where you were'}. You just watch your video.`
          : 'Ads play as normal until you switch it on: click the toolbar icon and use the switch.',
      ),
    ),

    el(
      doc,
      'section',
      { id: 'how' },
      el(doc, 'h2', {}, 'See It Once'),
      el(
        doc,
        'div',
        { class: 'panel' },
        frame,
        demoNote,
        el(doc, 'ol', { class: 'steps' }, ...steps),
        el(
          doc,
          'p',
          { class: 'hint' },
          coverMode ? '"Let this one play" is there whenever an ad is.' : 'Want to watch one? There\'s "Let this one play" on the cover, or pick "Let the next ad play" in the toolbar popup first.',
        ),
      ),
      ...(coverMode ? [] : [noRefresh]),
    ),

    el(
      doc,
      'section',
      { id: 'good-to-know' },
      el(doc, 'h2', {}, 'Before You Go'),
      el(
        doc,
        'div',
        { class: 'pair good-to-know' },
        card(
          'First Things',
          el(
            doc,
            'li',
            {},
            'The toolbar icon says ',
            on ? el(doc, 'span', { class: 'badge-sample badge-on' }, 'ON') : el(doc, 'span', { class: 'badge-sample badge-off' }, 'OFF'),
            on
              ? ', then counts the ads it has dodged. Pin it from the puzzle-piece menu.'
              : " while it's switched off. Switched on, it counts the ads it has dodged. Pin it from the puzzle-piece menu.",
          ),
          el(doc, 'li', {}, 'Already had YouTube open? Refresh those tabs once.'),
          el(doc, 'li', {}, 'Not every video has an ad, so it can be quiet for a while.'),
        ),
        card(
          'Make It Yours',
          ...(coverMode ? [el(doc, 'li', {}, 'You chose "Mute and cover". Settings also has "Refresh", which refreshes the page to get rid of the ad.')] : []),
          el(doc, 'li', {}, 'There are six sets of jokes to choose from, or you can write your own. They\'re in Settings, under Roasts.'),
          el(doc, 'li', {}, 'Light or dark? Pick one in Settings, or let it follow your browser.'),
        ),
        card(
          'Small Print',
          el(
            doc,
            'li',
            {},
            coverMode
              ? 'The ad still runs behind the cover, so you wait as long as it lasts. Covered ads don\'t count as dodged.'
              : 'It spares you the ad, not the wait. Your video is usually back in ten to fifteen seconds, and later if the ad keeps coming back.',
          ),
          ...(coverMode || settings.inFullScreen === 'refresh' ? [] : [el(doc, 'li', {}, "In full screen it doesn't refresh, because that would drop you out of it. The ad is muted and covered until it ends, and you can still press Skip. Settings can change that.")]),
          el(doc, 'li', {}, "It works on YouTube's video pages, and it never phones home."),
          el(doc, 'li', {}, 'This browser keeps your settings, your numbers and a history of your last 100 ads: when each one came, how long it was, what happened to it, and why one was only covered. An open tab remembers which video is on and where you were.'),
          el(doc, 'li', {}, "YouTube says ad blocking goes against its terms. We don't know if it counts this. We have nothing to do with YouTube or Google."),
          el(doc, 'li', {}, 'Something off? In Settings, under About & Privacy, "Report a problem" copies a report you can post on our GitHub page.'),
        ),
      ),
    ),

    el(doc, 'div', { class: 'buttons' }, optionsButton, closeButton),
  );
  // drawn again: the keyboard stays where it was, or goes to the demo if that is gone
  if (had !== undefined) (doc.getElementById(had) ?? demoButton).focus({ preventScroll: true });
}
