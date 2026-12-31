// The only file that knows what YouTube's page looks like. If YouTube changes its markup, this is
// the single place to repair. Everything is verified against the live site in the first experiment:
// the player element is #movie_player, and it carries the classes `ad-showing` / `ad-interrupting`
// while an ad is on screen. (player.getAdState() returned -1 during a real ad, so it is NOT used.)

import type { CoverReason } from '../core/cover-reason';
import type { PlayerPort } from '../core/runner';
import { MINIPLAYER_ID, type Sample } from '../core/state-machine';
import { buildResumeUrl, getVideoId } from '../core/video-url';

const PLAYER_ID = 'movie_player';
/** A channel's own video and Shorts have a player of their own (seen 2026-12-20). An ad in them can only be covered. */
const OTHER_PLAYERS = ['c4-player', 'shorts-player'] as const;
const AD_CLASSES = ['ad-showing', 'ad-interrupting'] as const;

/**
 * "We muted this tab, and the user's own mute state was X" has to outlive the hard reload the
 * engine performs: the page that muted is destroyed, and the page that finds the ad gone is the one
 * that must undo it (YouTube may even have remembered our mute as the user's choice).
 */
export const MUTE_KEY = 'nobody-asked:mute:v1';
/**
 * A flag older than this is a leftover (a restored tab), not a reload in progress. It must outlast
 * the age at which the engine abandons an episode (MAX_EPISODE_AGE_MS in state-machine.ts, 10 minutes):
 * the engine then asks for the sound back, and that only works while this note still exists.
 * tests/page-mute.test.ts fails if the two ever meet again.
 */
export const MUTE_FLAG_MAX_AGE_MS = 60 * 60_000;

/** What a refresh would lose and can give back: the loop setting (seen on a real page, 2026-12-20). */
const KEEP_KEY = 'nobody-asked:keep:v1';
/** Where YouTube notes the viewer's own volume and mute. It writes there when they change it, not when we mute. */
const YT_VOLUME = 'yt-player-volume';
/** A queue, or a shuffled playlist: only in the page, so a refresh would lose it (seen on a real page, 2026-12-20). */
const PANEL = 'ytd-playlist-panel-renderer';
/** A jump this soon after a key or click is the viewer's. */
const TOUCH_MS = 2000;
/** The video has to be out of view this long to count: a flick of the wheel does not. */
const AWAY_MS = 500;

/** What the player itself shows of a live stream: beside the time, and on the badge once it is really live (seen on a real stream, 2026-12-31). */
const STREAM = '.ytp-time-display.ytp-live';
const AT_LIVE = '.ytp-live-badge-is-livehead';

/** The player in use: the main one, the miniplayer included, or else another one that can be seen. */
export function findPlayer(doc: Document): HTMLElement | null {
  const main = doc.getElementById(PLAYER_ID);
  if (main !== null && main.offsetWidth > 0) return main;
  for (const id of OTHER_PLAYERS) {
    // (Shorts can keep the reels on either side in the page, under the same id: the one in view is the one playing.)
    const view = doc.defaultView?.innerHeight ?? 0;
    const other = Array.from(doc.querySelectorAll?.<HTMLElement>(`[id="${id}"]`) ?? []).find((el) => {
      if (el.offsetWidth <= 0) return false;
      const box = el.getBoundingClientRect();
      return view === 0 || box.height === 0 || (box.bottom > 0 && box.top < view);
    });
    if (other !== undefined) return other;
  }
  return main;
}

/**
 * "Still typing" = a key was pressed in a text field this recently. After that long without one,
 * the viewer is taken to have stopped, even if the cursor is still in the field.
 */
export const TYPING_QUIET_MS = 10_000;

/** Input types that hold typed text (the rest are buttons, tick boxes, sliders and the like). */
const TEXT_INPUTS = ['text', 'search', 'url', 'email', 'tel', 'number', 'password'];

/**
 * The document inside a frame, when it belongs to this site (live chat is such a frame). Another
 * site's frame is closed to us: the browser gives null or throws, and either way it is left alone.
 */
function frameDoc(el: Element): Document | null {
  try {
    return el.tagName === 'IFRAME' ? (el as HTMLIFrameElement).contentDocument : null;
  } catch {
    return null;
  }
}

/** The element that really has the keyboard, looking through shadow roots and this site's frames. */
function focused(doc: Document): Element | null {
  let el: Element | null = doc.activeElement ?? null;
  while (el !== null) {
    const inner: Element | null = el.shadowRoot?.activeElement ?? frameDoc(el)?.activeElement ?? null;
    if (inner === null) break;
    el = inner;
  }
  return el;
}

/**
 * Is this a text field with text in it? Only "empty or not" is looked at. What was typed is never
 * kept, logged or passed on.
 */
function hasTypedText(el: Element | null): boolean {
  if (el === null) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || (tag === 'INPUT' && TEXT_INPUTS.includes((el as HTMLInputElement).type))) {
    return (el as HTMLInputElement | HTMLTextAreaElement).value.trim() !== '';
  }
  const editable = (el as HTMLElement).isContentEditable === true || el.closest?.('[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]') != null;
  return editable && (el.textContent ?? '').trim() !== '';
}

interface MuteFlag {
  /** Whether the video was muted by the user before we touched it. */
  before: boolean;
  at: number;
  /** When the first mute was, where `at` has been renewed since. */
  since: number;
}

function loadMuteFlag(win: Window): MuteFlag | null {
  try {
    const raw = win.sessionStorage.getItem(MUTE_KEY);
    if (raw === null) return null;
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return null;
    const o = v as Record<string, unknown>;
    const before = o['before'];
    const at = o['at'];
    if (typeof before !== 'boolean' || typeof at !== 'number' || !Number.isFinite(at)) return null;
    const since = o['since'];
    return Date.now() - at > MUTE_FLAG_MAX_AGE_MS ? null : { before, at, since: typeof since === 'number' && since <= at ? since : at };
  } catch {
    return null; // storage blocked or unreadable: behave as if we never muted
  }
}

function saveMuteFlag(win: Window, flag: MuteFlag | null): void {
  try {
    if (flag === null) win.sessionStorage.removeItem(MUTE_KEY);
    else win.sessionStorage.setItem(MUTE_KEY, JSON.stringify(flag));
  } catch {
    /* storage blocked: audio is then only restored within the same page */
  }
}

/** The viewer's own mute or un-mute since then, as YouTube noted it, or null when they left it alone. */
function viewersMute(win: Window, since: number): boolean | null {
  try {
    const note = JSON.parse(win.sessionStorage.getItem(YT_VOLUME) ?? 'null') as { data?: string; creation?: number } | null;
    if (note === null || typeof note.creation !== 'number' || note.creation < since) return null;
    const muted = (JSON.parse(note.data ?? 'null') as { muted?: unknown } | null)?.muted;
    return typeof muted === 'boolean' ? muted : null;
  } catch {
    return null;
  }
}

/**
 * YouTube's Skip button, by the names in its own stylesheet and player script (read 2026-12-17).
 * If YouTube renames it, the cover simply stays whole.
 */
const SKIP_BUTTONS = '.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button';

/** Is there really nothing to see here: hidden or see-through, itself or any box around it? */
function unseen(win: Window, element: Element, within: Element | null): boolean {
  for (let el: Element | null = element; el !== null && el !== within; el = el.parentElement) {
    const style = win.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') return true;
  }
  return false;
}

/** A box inside the player, measured from its top left corner, with its rounding and the size of the player around it. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
  frameWidth: number;
  frameHeight: number;
}

/** The rounding of a button's corners from its style: a length, a share of it, or none. Never more than half the button. */
export function roundingOf(style: string, width: number, height: number): number {
  const n = Number.parseFloat(style); // (NaN is not above 0 either)
  return n > 0 ? Math.min(style.endsWith('%') ? (n / 100) * Math.min(width, height) : n, width / 2, height / 2) : 0;
}

export interface DomPlayerPort extends PlayerPort {
  /** `unseen`: no ad has been seen yet on this page, but one may start any moment. */
  mute(unseen?: boolean): void;
  /** True while the page shows an element full screen. Browser full screen (F11) is not this. */
  isFullScreen(): boolean;
  /** Where YouTube's Skip button is inside the player, or null when there is none to see. */
  skipButton(): Box | null;
  /** Is an ad on screen? */
  adOn(): boolean;
  /** What a refresh would cost the viewer that cannot be given back (a queue, a shuffled list, a small window, a comment), or null. */
  wouldLose(): CoverReason | null;
  /** Keep the time in the address up to date (0: none), so that a reload by hand comes back to the same place. */
  renewAddress(seconds: number): void;
  /**
   * Finish an un-mute that had to wait for the page to have a video. Does nothing at all unless
   * one is waiting, so it is safe to call on every tick, even while the extension is switched off.
   * Returns whether one is still waiting.
   */
  settle(): boolean;
}

export function createDomPlayerPort(win: Window = window): DomPlayerPort {
  const doc = win.document;
  const inherited = loadMuteFlag(win);
  let mutedByUs = inherited !== null;
  let mutedBefore = inherited?.before ?? false;
  let mutedSince = inherited?.since ?? 0;
  let notedAt = inherited?.at ?? 0;
  /** The element that was muted: the sound goes back to it, even if another player is the one in view by then. */
  let mutedEl: HTMLVideoElement | null = null;
  /** Asked to un-mute before the page had a video: done on the first read that finds one. */
  let restoreWhenReady = false;

  // When a key last went into a text field. Capturing, so it is seen whatever the page does with
  // the event. Nothing about the key or the text is looked at here.
  let lastTypedAt = Number.NEGATIVE_INFINITY;
  const noteTyping = (): void => {
    lastTypedAt = Date.now();
  };
  // Keys pressed inside a frame never reach the page around it, so each of this site's frames is
  // listened to as well. Frames come and go and load new documents: they are looked for on every read.
  const heard = new WeakSet<Document>();
  const listen = (d: Document): void => {
    if (!heard.has(d)) {
      heard.add(d);
      d.addEventListener('input', noteTyping, true);
      d.addEventListener('keydown', noteTyping, true);
    }
    for (const frame of d.getElementsByTagName('iframe')) {
      const inner = frameDoc(frame);
      if (inner !== null) listen(inner);
    }
  };
  listen(doc);
  let touchedAt = Number.NEGATIVE_INFINITY;
  for (const type of ['pointerdown', 'keydown']) doc.addEventListener(type, () => { touchedAt = Date.now(); }, true);
  /** Text in a comment, reply or chat box, wherever the cursor is and however long ago it was typed. (A search counts only while it is being typed: an old one is left in its box.) */
  const hasDraft = (d: Document): boolean =>
    Array.from(d.querySelectorAll<HTMLElement>('textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""]')).some((el) => el.offsetWidth > 0 && hasTypedText(el) && !el.matches(':disabled, [readonly]') && !unseen(win, el, null)) ||
    Array.from(d.getElementsByTagName('iframe')).some((frame) => {
      const inner = frameDoc(frame);
      return inner !== null && hasDraft(inner);
    });
  // Looking through a whole page takes about 2 ms (measured 2026-12-20): once a second is enough.
  let draft = { at: Number.NEGATIVE_INFINITY, there: false };
  const isTyping = (): boolean => {
    const el = focused(doc);
    const inField = hasTypedText(el);
    // A frame met for the first time with the cursor already in a field that has text: keys
    // pressed there until now could not be heard, so it is taken that one just was.
    if (inField && el !== null && !heard.has(el.ownerDocument)) noteTyping();
    listen(doc);
    return inField && Date.now() - lastTypedAt < TYPING_QUIET_MS;
  };

  // Loop: seen on this page while the video itself was in the player, or brought along from the page before.
  /** The video it was read from: another video does not inherit it. */
  let loop: string | null = null;
  let loopFor: string | null = null;
  try {
    const kept = JSON.parse(win.sessionStorage.getItem(KEEP_KEY) ?? 'null') as { loop?: unknown } | null;
    win.sessionStorage.removeItem(KEEP_KEY);
    if (typeof kept?.loop === 'string' && kept.loop === getVideoId(win.location.href)) loopFor = kept.loop;
  } catch {
    /* storage blocked or unreadable: nothing to give back */
  }

  const getPlayer = (): HTMLElement | null => findPlayer(doc);
  const getVideo = (): HTMLVideoElement | null => {
    const inPlayer = getPlayer()?.querySelector('video');
    return inPlayer ?? doc.querySelector('video');
  };

  // While an ad is held muted, YouTube sets the sound back on a moment after we mute (seen on a real ad).
  // Undo that the instant it happens, even after a refresh has gone out and the checks have stopped, but only
  // while the ad is still on screen. A page that kept doing it would loop, so it stops after 20 times in a row
  // and is allowed 20 more at each check (mute(), every 150 ms during an ad).
  // The page is scrolled down (a refresh would send it back to the top) and less than half of the video can be seen,
  // or of what the window has room for. Up to 2026-12-24 100 pixels were enough, with most of the video still in view.
  let awaySince: number | null = null;
  const isAway = (player: Element, now: number): boolean => {
    let away = win.scrollY > 100;
    if (away) {
      const { top, bottom, height } = player.getBoundingClientRect();
      away = (Math.min(bottom, win.innerHeight) - Math.max(top, 0)) * 2 <= Math.min(height, win.innerHeight);
    }
    awaySince = away ? Math.min(awaySince ?? now, now) : null;
    return awaySince !== null && now - awaySince >= AWAY_MS;
  };

  const adOn = (): boolean => AD_CLASSES.some((c) => !!getPlayer()?.classList.contains(c));
  let holding = false;
  let ahead = false; // held silent before anything is known to be an ad
  let fights = 0;
  doc.addEventListener('volumechange', (e) => {
    const v = getVideo() as HTMLVideoElement; // null never equals an event target
    if (holding && e.target === v && !v.muted && (ahead || adOn()) && fights++ < 20) v.muted = true;
  }, true);

  // In a hidden tab the browser stops a video muted since before its first sound on the page: as the tab is left, or a clip starts
  // (Edge and Chrome, tried 2026-12-24). Nobody paused that ad, so it goes on. Any other pause is left alone, and a page
  // that keeps stopping it is not fought over for ever. (Not by the computer's clock, which can be set back.)
  let stopsAt = 0;
  let resumes = 0;
  const mayStop = (): void => void (stopsAt = performance.now());
  doc.addEventListener('visibilitychange', mayStop);
  doc.addEventListener('loadedmetadata', mayStop, true);
  doc.addEventListener('pause', (e) => {
    const v = getVideo() as HTMLVideoElement;
    if (!holding || !doc.hidden || e.target !== v || v.ended || (performance.now() - stopsAt > 1000 && v.currentTime > 0.5) || resumes++ >= 20) return;
    v.play()?.catch(() => {});
  }, true);

  const restoreAudio = (): void => {
    holding = ahead = false;
    resumes = 0;
    if (!mutedByUs) return;
    const video = mutedEl?.isConnected === true ? mutedEl : getVideo();
    // No video yet (page still loading): keep the flag, and undo the mute as soon as there is one.
    if (video === null) {
      restoreWhenReady = true;
      return;
    }
    restoreWhenReady = false;
    mutedByUs = false;
    saveMuteFlag(win, null);
    video.muted = viewersMute(win, mutedSince) ?? mutedBefore;
  };

  const settle = (): boolean => {
    if (restoreWhenReady) restoreAudio();
    return restoreWhenReady;
  };

  return {
    read(now: number): Sample {
      const player = getPlayer();
      // Where the address names no video the player may still be there, ads included: the miniplayer, or a channel's
      // live page. One left behind on another page has no width (both seen 2026-12-20).
      const videoId = getVideoId(win.location.href) ?? (player?.offsetWidth ? (player.id === PLAYER_ID || !player.id ? MINIPLAYER_ID : player.id) : null);
      settle();
      const video = getVideo();
      const typing = isTyping();
      if (videoId === null || player === null || video === null) {
        return {
          now,
          videoId,
          adShowing: false,
          time: 0,
          seeking: false,
          playing: false,
          adDuration: null,
          duration: null,
          typing,
        };
      }
      const adShowing = adOn();
      const rate: unknown = video.playbackRate;
      if (!adShowing && video.duration > 0) {
        if (loopFor !== null && loopFor === videoId) video.loop = true;
        loopFor = null;
        loop = video.loop === true ? videoId : null;
      }
      return {
        now,
        videoId,
        adShowing,
        typing,
        asleep: doc.hidden && !video.duration,
        ready: doc.querySelector('ytd-watch-flexy[video-id]') !== null,
        paused: video.paused && !video.ended && video.currentTime > 0,
        unstarted: adShowing && video.paused && !video.ended && !(video.currentTime > 0),
        touched: Date.now() - touchedAt < TOUCH_MS,
        ...(player.querySelector(STREAM) === null ? {} : { stream: player.querySelector(AT_LIVE) === null ? 'behind' as const : 'edge' as const }),
        scrolled: isAway(player, now),
        time: video.currentTime,
        seeking: video.seeking,
        playing: !video.paused && !video.seeking && video.currentTime > 0,
        // while an ad plays, the shared <video> element's duration is the ad's length
        adDuration:
          adShowing && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
        // ...and when no ad shows it is the main video's length (infinite for a live stream: unknown)
        duration:
          !adShowing && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
        // playback speed (the ad's own while an ad shows); left out if the page gives nothing usable
        ...(typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? { rate } : {}),
      };
    },

    mute(unseen = false): void {
      const video = getVideo();
      if (video === null) return;
      ahead = unseen;
      if (!mutedByUs) {
        mutedBefore = video.muted; // remember the user's own choice
        mutedByUs = true;
        mutedSince = notedAt = Date.now();
        saveMuteFlag(win, { before: mutedBefore, at: notedAt, since: mutedSince });
      } else if (Date.now() - notedAt > 60_000) {
        // a long ad, or one waiting in a tab nobody opens: the note must not grow too old to be believed
        notedAt = Date.now();
        saveMuteFlag(win, { before: mutedBefore, at: notedAt, since: mutedSince });
      }
      mutedEl = video;
      restoreWhenReady = false;
      holding = true;
      fights = 0;
      video.muted = true; // also called every tick during an ad: YouTube switches the sound back on
    },

    restoreAudio,
    settle,

    adOn,

    wouldLose(): CoverReason | null {
      if ((doc.pictureInPictureElement ?? null) !== null) return 'small-window';
      const panel = Array.from(doc.querySelectorAll<HTMLElement>(PANEL)).find((el) => el.offsetWidth > 0);
      // a playlist is in the address and comes back; its shuffled order does not, and a queue has no address
      if (panel !== undefined) {
        if (!/[?&]list=/.test(win.location.href)) return 'queue';
        // Shuffle is the button that says so (read on the real page 2026-12-24; loop never says it is pressed). Where none
        // does, the page is in another language, and any pressed one is taken for it.
        const buttons = Array.from(panel.querySelectorAll('#playlist-action-menu [aria-pressed]'));
        const shuffle = buttons.filter((b) => /shuffle/i.test(b.getAttribute('aria-label') ?? ''));
        if ((shuffle.length > 0 ? shuffle : buttons).some((b) => b.getAttribute('aria-pressed') === 'true')) return 'shuffled';
      }
      if (Math.abs(Date.now() - draft.at) >= 1000) draft = { at: Date.now(), there: hasDraft(doc) };
      return draft.there ? 'draft' : null;
    },

    renewAddress(seconds: number): void {
      const now = new URL(win.location.href).searchParams.get('t');
      const before = Number.parseFloat(now ?? '0');
      const url = buildResumeUrl(win.location.href, seconds);
      // Each change can leave a row in the browser's own history (seen in Edge, 2026-12-26), so
      // not more often than once a minute, unless the video starts over or the viewer went back.
      if (url === null || (seconds - before < 60 && before - seconds < (seconds < 1 ? 1 : 5))) return;
      try {
        win.history.replaceState(win.history.state, '', url);
      } catch {
        /* the address stays as it was */
      }
    },

    isFullScreen(): boolean {
      return (doc.fullscreenElement ?? null) !== null;
    },

    skipButton(): Box | null {
      const player = getPlayer();
      if (player === null) return null;
      for (const button of Array.from(player.querySelectorAll(SKIP_BUTTONS))) {
        const at = button.getBoundingClientRect();
        if (at.width <= 0 || at.height <= 0 || unseen(win, button, player)) continue;
        const base = player.getBoundingClientRect();
        // The page decides what carries these class names. Only something shaped and placed like a
        // Skip button (inside the player, lower half, not large) may open the cover.
        const inside = at.left >= base.left - 1 && at.top >= base.top - 1 && at.left + at.width <= base.left + base.width + 1 && at.top + at.height <= base.top + base.height + 1;
        // the floor of 200 keeps a long-worded button on a very small player
        const small = at.width <= Math.max(base.width * 0.5, 200) && at.height <= base.height * 0.3;
        const low = at.top + at.height / 2 > base.top + base.height / 2;
        if (!inside || !small || !low) continue;
        const width = Math.round(at.width);
        const height = Math.round(at.height);
        const radius = roundingOf(win.getComputedStyle(button).borderTopLeftRadius, width, height);
        return { left: Math.round(at.left - base.left), top: Math.round(at.top - base.top), width, height, radius, frameWidth: Math.round(base.width), frameHeight: Math.round(base.height) };
      }
      return null;
    },

    play(): void {
      const result = getVideo()?.play();
      if (result !== undefined && typeof result.catch === 'function') result.catch(() => {});
    },

    pause(): void {
      getVideo()?.pause();
    },

    seek(seconds: number): void {
      const video = getVideo();
      if (video !== null) video.currentTime = seconds;
    },

    // The added t= stays in the address afterwards on purpose. Seen on real YouTube: with it
    // removed, a manual reload started the video from the beginning.
    refresh(resumeSeconds: number | null): void {
      const id = getVideoId(win.location.href);
      if (id !== null && (loop === id || loopFor === id)) {
        try {
          win.sessionStorage.setItem(KEEP_KEY, JSON.stringify({ loop: id }));
        } catch {
          /* storage blocked: then nothing is refreshed either */
        }
      }
      if (resumeSeconds === null) {
        win.location.reload();
        return;
      }
      const url = buildResumeUrl(win.location.href, resumeSeconds);
      if (url === null) win.location.reload();
      else win.location.replace(url);
    },
  };
}
