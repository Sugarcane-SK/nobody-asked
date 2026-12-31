// The on-page overlay: a Shadow DOM card with a roast line and a "Let this one play" button.
//
// Safety: every string reaches the page through textContent, never innerHTML, so a roast pack
// (including one a user imported) can only ever show text. The shadow root also keeps YouTube's
// CSS out of the card and ours out of YouTube.
//
// Two looks:
//   cover - an ad is on screen right now: a dark layer hides it while we refresh, or, in
//           "mute and cover" mode, until the ad ends by itself
//   toast - small card at the top (just refreshed / dodged it); never blocks the video

import { pickFresh, spottedLines, withSeen, type RoastPack } from '../core/roasts';
import { readingMs } from '../core/reading-time';
import { COVER_WORDS, type CoverReason } from '../core/cover-reason';
import type { AdKind } from '../core/state-machine';
import { spokenTime } from '../core/stats';
import { capital, ordinal, refreshes } from '../core/words';
import { findPlayer } from './detector';

/** A line longer than this needs the smallest letters on a very small player. */
const LONG_LINE = 70;
/** Our words don't go into less than this beside the Skip button (px). */
const LEAST_ROOM = 180;

/** What the cover says under the roast while a refresh is on its way. */
const coverMeta = (reloads: number): string => `${reloads > 0 ? `${capital(ordinal(reloads + 1))} go. ` : ''}It'll refresh in a moment.`;
// The refresh and the check wait for the roast to be read. What they allow for the small line is fixed, in words, so
// that rewording it cannot make a dodge slower.
const COVER_SMALL = 6;
const CHECK_SMALL = 4;

export const HOST_ID = 'nobody-asked-overlay';

// "checking" and "dodged" stay as long as they take to read; a cover stays until it is lifted

const CSS = `
:host { all: initial; container-type: size; }
.wrap {
  position: absolute; inset: 0; display: flex; justify-content: center;
  color: #fff;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  opacity: 0; visibility: hidden; transition: opacity 0.2s ease, visibility 0.2s;
  pointer-events: none;
}
.wrap.on { opacity: 1; visibility: visible; }
/* Four rows: logo, joke, message, button. Each has a place of its own, so none can lie on another, whatever is written in
   it (they did, 2026-12-31: combinations/cover.mjs). The outer two are equally tall while there is room: the joke is in the middle. */
.wrap.cover {
  display: grid; grid-template: minmax(min-content, 1fr) auto auto minmax(min-content, 1fr) / 100%; justify-items: center;
  box-sizing: border-box; padding: clamp(5px, 5cqh, 52px) 0; background: #08080c; pointer-events: auto; transition: none;
}
.wrap.cover[data-skip='right'] { padding-right: var(--beside); }
.wrap.cover[data-skip='left'] { padding-left: var(--beside); }
/* our own button stays in the middle, unless Skip would lie on it */
.wrap[data-skip='right']:not([data-press]) button { position: relative; left: calc(var(--beside) / 2); }
.wrap[data-skip='left']:not([data-press]) button { position: relative; right: calc(var(--beside) / 2); }
.wrap.toast { align-items: flex-start; }
/* the "n." mark, drawn with boxes: a picture would need a web address in this file, and the
   privacy test allows none here. 1em is the mark's own width. */
.mark { position: relative; flex: none; width: 1em; height: 1em; border-radius: 6px; background: #0b0b10; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16); }
.mark::before {
  content: ''; position: absolute; left: 0.215em; top: 0.275em; width: 0.445em; height: 0.49em; box-sizing: border-box;
  border: 0.1em solid #fff; border-bottom: 0; border-radius: 0.1em 0.22em 0 0;
}
.mark::after { content: ''; position: absolute; left: 0.7em; top: 0.6em; width: 0.16em; height: 0.16em; border-radius: 50%; background: #ff4d5e; }

/* cover: whose screen this is (top left), the line (middle), the way out (bottom) */
.brand {
  grid-row: 1; place-self: start; margin-left: clamp(12px, 3.4cqw, 60px);
  display: flex; align-items: center; gap: 0.55em;
  font-size: clamp(13px, 1.9cqw, 30px); font-weight: 800; letter-spacing: -0.02em;
}
.brand .mark { font-size: 1.6em; }
.brand span { font-size: 1em; }
.stop { color: #ff5a69; }
.wrap.toast .brand { display: none; }
.card { box-sizing: border-box; max-width: 86%; text-align: center; }
.wrap.cover .card { display: contents; }
.wrap.cover .line { max-width: min(17em, 92%); }
.wrap.cover .meta { max-width: 92%; }
.card > .mark { display: none; }
.line {
  grid-row: 2; max-width: 17em; font-size: clamp(12px, min(5cqw - 0.05 * var(--beside, 0px), 9cqh), 76px); font-weight: 800; line-height: 1.08;
  letter-spacing: -0.025em; text-wrap: balance; overflow-wrap: anywhere;
}
.meta {
  grid-row: 3; margin-top: min(1em, 4cqh); color: #b9b9c8; text-wrap: balance;
  font: clamp(12px, 1.8cqw, 27px) / 1.3 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
}
.meta::before {
  content: ''; display: inline-block; width: 0.55em; height: 0.55em; margin-right: 0.7em;
  background: #9a9aab; vertical-align: 0.06em;
}
.card[data-state='busy'] .meta::before { background: #ff5a69; animation: pulse 1.2s ease-in-out 4; }
.card[data-state='ok'] .meta::before { background: #34c77b; }
@keyframes pulse { 50% { opacity: 0.35; } }

/* a small player: a long joke gets smaller letters, then the logo's place, and last of all it is cut short. The message stays. */
.wrap.cover .card[data-long] .line { font-size: clamp(11px, min(5cqw - 0.05 * var(--beside, 0px), 9cqh, 10cqh - 5px), 76px); }
@container (max-width: 395px) or (max-height: 225px) {
  .line { letter-spacing: -0.01em; }
  .meta { font-size: 11px; line-height: 1.15; }
}
@container (max-width: 395px) or (max-height: 245px) { .wrap.cover:has([data-long]) .brand { display: none; } }
@container (max-height: 180px) {
  .wrap.cover button { min-height: 28px; height: 28px; }
  .line { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 6; overflow: hidden; padding-bottom: 0.15em; }
}
@container (max-height: 205px) { .wrap[data-skip] .brand { display: none; } }
@container (max-height: 160px) { .brand { display: none; } .line { -webkit-line-clamp: 4; } }
@container (max-height: 142px) { .line { -webkit-line-clamp: 3; } }

/* toast: a slip from the same sender. Mark on the left, line and figures beside it. */
.wrap.toast .card {
  display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 0.75em; align-items: center;
  margin-top: clamp(10px, 5cqh, 52px); padding: 0.6em 1.1em 0.6em 0.6em; text-align: left;
  background: #0c0c11; border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 4px;
  font-size: clamp(15px, 2.5cqw, 40px);
  transform: translateY(-6px); transition: transform 0.2s ease;
}
.wrap.toast.on .card { transform: none; }
.wrap.toast .card > .mark { display: block; grid-row: 1 / span 2; font-size: 2.3em; }
.wrap.toast .line { grid-area: 1 / 2; font-size: 1em; font-weight: 700; line-height: 1.2; letter-spacing: -0.01em; }
.wrap.toast .meta { grid-area: 2 / 2; margin-top: 0.3em; font-size: max(12px, 0.66em); }
@container (max-width: 320px) or (max-height: 190px) {
  .wrap.toast .card { max-width: 94%; margin-top: 6px; padding: 0.4em 0.8em 0.4em 0; font-size: 12px; }
  .wrap.toast .card > .mark { display: none; }
  .wrap.toast .meta { margin-top: 2px; font-size: 11px; line-height: 1.2; }
}

button {
  grid-row: 4; align-self: end; margin: 6px 0 clamp(0px, min(3cqh, 10cqh - 16px), 28px);
  box-sizing: border-box; min-height: 36px; height: 2.9em; padding: 0 1.5em;
  font: 600 clamp(13px, 1.7cqw, 24px) / 1 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  color: #fff; white-space: nowrap; cursor: pointer;
  background: transparent; border: 1px solid rgba(255, 255, 255, 0.5); border-radius: 4px;
  transition: background 0.12s ease, color 0.12s ease;
}
button:hover { background: #fff; border-color: #fff; color: #08080c; }
button:focus-visible { outline: 2px solid #ff5a69; outline-offset: 3px; }
button[hidden] { display: none; }
.voice { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .wrap, .wrap.toast .card, button { transition: none; }
  .wrap.toast .card { transform: none; }
  .card[data-state='busy'] .meta::before { animation: none; }
}
`;

/**
 * A clip path that keeps the whole cover except a hole in the shape of the Skip button: clicks there reach the button.
 * The hole is exactly the button, its own corners included, so none of the ad shows round it (a square hole with a margin
 * let the ad's picture show in the corners of the pill: seen on a real ad, 2026-12-22).
 */
export function openingPath(box: { left: number; top: number; width: number; height: number; radius: number; frameWidth: number; frameHeight: number }): string {
  const { left: l, top: t, width: w, height: h, frameWidth: fw, frameHeight: fh } = box;
  const r = Math.max(0, Math.min(box.radius, w / 2, h / 2));
  const arc = (x: number, y: number): string => `A${r} ${r} 0 0 1 ${x} ${y}`;
  const hole = `M${l + r} ${t}H${l + w - r}${arc(l + w, t + r)}V${t + h - r}${arc(l + w - r, t + h)}H${l + r}${arc(l, t + h - r)}V${t + r}${arc(l + r, t)}Z`;
  return `path(evenodd, "M0 0H${fw}V${fh}H0Z ${hole}")`;
}

export interface OverlayOptions {
  doc: Document;
  pack: RoastPack;
  rand?: () => number;
  /** The user pressed "Let this one play". */
  onLetItPlay: () => void;
  /** K, as the cover says while the ad is paused: YouTube doesn't hear it while the keyboard is on our button. */
  onStart?: () => void;
  /** Which jokes were shown lately, on this page and the ones before it. Without it, only this page's. */
  memory?: { get(): readonly number[]; add(line: string, lines: readonly string[]): void };
}

export interface Overlay {
  /**
   * An ad is on screen. `reloads` = refreshes already done, so this try is reloads + 1.
   * `coverOnly`: no refresh is coming, and the words must not promise one. `why`: said on the cover, unless the viewer chose it.
   */
  spotted(reloads: number, kind: AdKind, coverOnly?: boolean, why?: CoverReason | null): void;
  /** Picks the roast for that try ahead of the ad and returns how long it takes to read with the words under it (3 to 5 s): the wait before the refresh. */
  prepare(reloads: number): number;
  /** Cut the cover open around a box of the player (the Skip button), or close it with null. */
  setOpening(box: Parameters<typeof openingPath>[0] | null): void;
  /** The refresh is waiting because the viewer has paused the ad, or has the keyboard on the button: say so on the cover. */
  held(paused?: boolean): void;
  /** The keyboard is on "Let this one play". */
  hasKeyboard(): boolean;
  /** Page just reloaded; we are finding out whether the ad is gone. */
  /** Shows the "checking" box and returns how long the check lasts. */
  checking(reloads: number, again?: boolean): number;
  /** `backMs`: how long the video took to come back. */
  cleared(reloads: number, backMs: number): void;
  gaveUp(reloads: number): void;
  /** Hide only the ad-covering layer (leaves a "dodged it" toast alone). */
  endCover(): void;
  hide(): void;
  setPack(pack: RoastPack): void;
}


export function createOverlay(opts: OverlayOptions): Overlay {
  const { doc, onLetItPlay } = opts;
  const rand = opts.rand ?? Math.random;
  let pack = opts.pack;

  let host: HTMLElement | null = null;
  let wrap: HTMLElement;
  let lineEl: HTMLElement;
  let metaEl: HTMLElement;
  let card: HTMLElement;
  let button: HTMLButtonElement;
  let mode: 'cover' | 'toast' | null = null;
  let voice: HTMLElement;
  let shown: number[] = [];
  const memory = opts.memory ?? { get: () => shown, add: (line, lines) => void (shown = withSeen(shown, line, lines)) };
  /** The cover line picked ahead for a try (and the group it is from), so the wait before the refresh can be as long as it takes to read. */
  let ahead: { reloads: number; line: string; lines: readonly string[]; seen: readonly number[] } | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let voiceTimer: ReturnType<typeof setTimeout> | undefined;
  let toSay = '';
  let skipSaid = false;
  let roomFor = ''; // the words and the Skip button that room was last made for
  let paused = false; // the cover says so, and names the key
  /**
   * For screen readers. They miss words that arrive together with the box they are in, so the box is put in the page empty
   * and filled a moment later. What is said within that moment is said together.
   */
  const say = (words: string): void => {
    toSay = `${toSay} ${words}`.trim();
    clearTimeout(voiceTimer);
    voiceTimer = setTimeout(() => {
      voice.textContent = toSay;
      toSay = '';
    }, 150);
  };

  function build(): HTMLElement {
    const el = doc.createElement('div');
    el.id = HOST_ID;
    el.lang = 'en';
    el.dir = 'ltr';
    // We sit inside YouTube's player, so without this a click or key press here also reaches the
    // player underneath (seen on a real page: Space on our button paused the video).
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keypress', 'keyup']) {
      el.addEventListener(type, (event) => event.stopPropagation());
    }
    el.addEventListener('keydown', (event) => {
      if (paused && event.key.toLowerCase() === 'k' && !event.ctrlKey && !event.metaKey && !event.altKey) opts.onStart?.();
    });
    const root = el.attachShadow({ mode: 'open' });

    const style = doc.createElement('style');
    style.textContent = CSS;

    wrap = doc.createElement('div');
    wrap.className = 'wrap';
    card = doc.createElement('div');
    card.className = 'card';
    voice = doc.createElement('div');
    voice.className = 'voice';
    voice.setAttribute('role', 'status');
    lineEl = doc.createElement('div');
    lineEl.className = 'line';
    metaEl = doc.createElement('div');
    metaEl.className = 'meta';
    button = doc.createElement('button');
    button.type = 'button';
    button.textContent = 'Let this one play';
    button.addEventListener('click', () => {
      onLetItPlay();
      hide();
    });

    const mark = (): HTMLElement => {
      const m = doc.createElement('span');
      m.className = 'mark';
      m.setAttribute('aria-hidden', 'true');
      return m;
    };
    const brand = doc.createElement('div');
    brand.className = 'brand';
    brand.setAttribute('aria-hidden', 'true');
    const name = doc.createElement('span');
    name.textContent = 'Nobody Asked';
    const stop = doc.createElement('span');
    stop.className = 'stop';
    stop.textContent = '.';
    name.append(stop);
    brand.append(mark(), name);

    card.append(mark(), lineEl, metaEl, button);
    wrap.append(brand, card);
    root.append(style, wrap, voice);
    return el;
  }

  /** (Re)attach inside the player so the overlay survives fullscreen; falls back to the page. */
  function mount(): void {
    if (host === null) {
      // one left behind by an earlier version of this script has nobody to lift it
      doc.getElementById(HOST_ID)?.remove();
      host = build();
    }
    const player = findPlayer(doc);
    const parent: Element = player ?? doc.documentElement;
    host.style.cssText = `position:${player ? 'absolute' : 'fixed'};inset:0;z-index:2147483647;pointer-events:none;`;
    // First in the player, so that Tab comes to our button before the player's own, which are under the cover. (It lies on top by its z-index.)
    if (host.parentElement !== parent) player ? player.prepend(host) : parent.appendChild(host);
  }

  function show(
    category: string,
    lines: readonly string[],
    meta: string,
    look: 'cover' | 'toast',
    withButton: boolean,
    /** The square beside the count: the same three states as the popup's status dot. */
    state: 'busy' | 'ok' | 'off',
    autoHideMs?: number | 'read' | 'check',
    repeat = false,
    /** The line, if it was picked ahead. */
    picked?: string,
  ): number {
    mount();
    if (hideTimer !== undefined) clearTimeout(hideTimer);
    // showing the "checking" box again keeps its line
    const again = repeat && category === 'checking';
    const line = again ? (lineEl.textContent ?? '') : (picked ?? pickFresh(lines, memory.get(), rand));
    if (!again) memory.add(line, lines);
    skipSaid = paused = false;
    // screen readers hear the first try and every result, not each repeat of the same fight
    if (!repeat) say(`${look === 'cover' ? "The ad's muted. " : ''}${line}${/[.?!]$/.test(line) ? '' : '.'} ${meta}${withButton ? ' There\'s a "Let this one play" button if you want it.' : ''}`);
    lineEl.textContent = line;
    metaEl.textContent = meta;
    button.hidden = !withButton;
    card.setAttribute('data-state', state);
    card.toggleAttribute('data-long', line.length > LONG_LINE);
    wrap.className = `wrap ${look} on`;
    mode = look;
    // 'check': how long the check for a returning ad lasts (its reading time, at least 3 s). The box stays up that long,
    // and half a second more in case the check is held up; the page script is told the length.
    const ms = autoHideMs === 'read' ? readingMs(line, meta) : autoHideMs === 'check' ? Math.max(3000, readingMs(line, CHECK_SMALL, 4000)) : (autoHideMs ?? 0);
    if (autoHideMs !== undefined) hideTimer = setTimeout(hide, autoHideMs === 'check' ? ms + 500 : ms);
    return ms;
  }

  /**
   * Where the Skip button would cut through our words, they move into the room beside it, on whichever side that is. Our own
   * button stays where it is, unless Skip would lie on it: somebody may be about to press it.
   */
  function makeRoom(box: Parameters<typeof openingPath>[0]): void {
    const now = `${Object.values(box).join()} ${lineEl.textContent} ${metaEl.textContent}`;
    if (now === roomFor) return;
    roomFor = now;
    noRoom();
    const from = wrap.getBoundingClientRect();
    const hit = (what: { getBoundingClientRect?(): DOMRect }): boolean => {
      const at = what.getBoundingClientRect?.();
      return at !== undefined && at.right - from.left > box.left - 4 && at.left - from.left < box.left + box.width + 4 && at.bottom - from.top > box.top - 4 && at.top - from.top < box.top + box.height + 4;
    };
    const words = [lineEl, metaEl].some((el) => {
      const range = doc.createRange();
      range.selectNodeContents(el);
      return hit(range);
    });
    const press = hit(button);
    if (!words && !press) return;
    const left = box.left + box.width / 2 < box.frameWidth / 2;
    const taken = left ? box.left + box.width + 4 : box.frameWidth - box.left + 4;
    const free = box.frameWidth - taken;
    if (free < LEAST_ROOM) {
      // squeezed, the words would be harder to read than with a piece missing; but a press on our button must never be one on Skip
      if (press && free >= button.offsetWidth + 8) button.style.transform = `translateX(${(left ? taken : -taken) / 2}px)`;
      return;
    }
    wrap.dataset['skip'] = left ? 'left' : 'right';
    wrap.toggleAttribute('data-press', press);
    wrap.style.setProperty('--beside', `${taken}px`);
  }

  function noRoom(): void {
    delete wrap.dataset['skip'];
    wrap.removeAttribute('data-press');
    wrap.style.removeProperty('--beside');
    button.style.transform = '';
  }

  function setOpening(box: Parameters<typeof openingPath>[0] | null): void {
    if (host === null) return;
    if (box === null || mode !== 'cover') {
      delete wrap.dataset['opening'];
      delete wrap.dataset['shape'];
      wrap.style.removeProperty('clip-path');
      noRoom();
      roomFor = '';
      return;
    }
    if (!skipSaid) say("The Skip button's there now, if you want it.");
    skipSaid = true;
    makeRoom(box);
    const key = `${box.left},${box.top},${box.width},${box.height}`;
    const shape = openingPath(box);
    // (kept as written: the browser stores the path in its own spelling)
    if (wrap.dataset['opening'] === key && wrap.dataset['shape'] === shape) return;
    wrap.dataset['opening'] = key;
    wrap.dataset['shape'] = shape;
    wrap.style.setProperty('clip-path', shape);
  }

  function hide(): void {
    if (hideTimer !== undefined) clearTimeout(hideTimer);
    hideTimer = undefined;
    mode = null;
    paused = false;
    setOpening(null);
    clearTimeout(voiceTimer);
    toSay = '';
    if (host !== null) voice.textContent = '';
    // a button that can no longer be seen must not keep the keyboard: the player's own keys would stop working
    if (host?.shadowRoot?.activeElement) {
      button.blur();
      findPlayer(doc)?.focus?.({ preventScroll: true }); // (a player half out of view would pull the page to it)
    }
    if (host !== null) wrap.className = wrap.className.replace(/\bon\b/, '').trim();
  }

  return {
    setOpening,
    spotted(reloads, _kind, coverOnly = false, why) {
      if (coverOnly) {
        // First-try lines only (nothing is coming back), minus any that announce a refresh.
        const lines = spottedLines(pack, 0);
        const honest = lines.filter((l) => !/refresh|reload/i.test(l));
        show('spotted', honest.length > 0 ? honest : lines, why === 'scrolled' ? 'It refreshes when you scroll back up.' : (why ?? 'mode') === 'mode' ? "It's muted and hidden until it's over." : `It won't refresh ${COVER_WORDS[why ?? 'mode']}. The ad stays hidden until it ends.`, 'cover', true, 'off'); // nothing is being done, so nothing pulses
        return;
      }
      // the line picked ahead (prepare), so the wait before the refresh was set to fit it
      // even if the try number changed since (an episode reset), the wait was set for this line
      const next = ahead;
      ahead = null;
      show(
        'spotted',
        next?.lines ?? spottedLines(pack, reloads),
        coverMeta(reloads),
        'cover',
        true,
        'busy',
        undefined,
        reloads > 0,
        next?.line,
      );
    },
    held(byViewer = false) {
      if (mode !== 'cover') return;
      paused = byViewer;
      card.setAttribute('data-state', 'off');
      const meta = paused ? "It's paused, so it waits. Press K to start it." : "It won't refresh until you move off the button.";
      metaEl.textContent = meta;
      say(meta); // even on a later try
    },
    // not after a mouse press that slid off it, and not while the viewer is in another tab or window
    hasKeyboard: () => mode === 'cover' && host?.shadowRoot?.activeElement === button && doc.hasFocus() && button.matches(':focus-visible'),
    checking(reloads, again = false) {
      // no button: no ad is on screen, and pressing it here threw away a dodge that had worked
      return show('checking', pack.checking, `That's ${refreshes(reloads)}. Let's see if it worked.`, 'toast', false, 'busy', 'check', again);
    },
    cleared(reloads, backMs) {
      show('cleared', pack.cleared, `Gone in ${spokenTime(Math.max(1, backMs / 1000))}, after ${refreshes(reloads)}.`, 'toast', false, 'ok', 'read');
    },
    gaveUp(reloads) {
      show('gaveUp', pack.gaveUp, `Still here after ${refreshes(reloads)}, so it stays hidden until it ends.`, 'cover', true, 'off');
    },
    endCover() {
      if (mode === 'cover') hide();
    },
    hide,
    prepare(reloads) {
      const lines = spottedLines(pack, reloads);
      const seen = memory.get(); // a new list means that a line was shown since, perhaps in another tab: pick again
      if (ahead?.reloads !== reloads || ahead.seen !== seen) ahead = { reloads, lines, seen, line: pickFresh(lines, seen, rand) };
      // at most 5 s: YouTube offers its Skip button at 5 s
      return Math.min(5000, Math.max(3000, readingMs(ahead.line, COVER_SMALL)));
    },
    setPack(next) {
      pack = next;
      ahead = null;
    },
  };
}
