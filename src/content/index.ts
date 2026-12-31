// Content-script entry. Wires the real page, sessionStorage, saved settings, stats and the
// overlay into the engine.

import { createRunner, type Runner, type StatePort } from '../core/runner';
import type { CoverReason } from '../core/cover-reason';
import { parseSeen, withSeen } from '../core/roasts';
import { DEFAULT_CONFIG, type Config, type Earlier, type Effect } from '../core/state-machine';
import {
  DEFAULT_SETTINGS,
  parseCustomPack,
  parseSettings,
  resolvePack,
  type Settings } from '../core/settings';
import { clearedAt, clearedKey, historySince, statsSince } from '../core/cleared';
import { parseHistory, recordEpisode, type EpisodeRecord } from '../core/history';
import { COMMAND_MAX_AGE_MS, isCommandFresh, nextLive, parseCommand, parseFlag, parseLive, pickLive, type Command, type LiveStatus } from '../core/live';
import type { SkipRequest } from '../core/skip-desk';
import { parseStats, recordCleared, recordCovered, recordGaveUp, recordTimedOut, type Stats, recordUndodged } from '../core/stats';
import { chromeLocalStore, KEYS } from '../core/storage';
import { getVideoId } from '../core/video-url';
import { createDomPlayerPort, findPlayer } from './detector';
import { createOverlay, HOST_ID } from './overlay';
import { playDodgeSound } from './sound';

const STORAGE_KEY = 'nobody-asked:run:v1';
const TAB_KEY = 'nobody-asked:tab';
/**
 * Which jokes this tab showed, as numbers. YouTube can read it, so never more than that: only the last one where the
 * extension keeps the list (in case the page goes before the list is saved), all of this tab's where it does not.
 */
const LINE_KEY = 'nobody-asked:line:v1';
const TICK_MS = 150;
/** How long an ad stays silent, uncovered, while the background script is asked whether it may play. (It takes a few ms.) */
const CLAIM_MS = 1000;

const guard = window as Window & { __nobodyAsked?: boolean };

async function start(): Promise<void> {
  // ---- saved settings (local only). Without chrome.storage we run on defaults. ----
  const kv = chromeLocalStore();
  let settings: Settings = DEFAULT_SETTINGS;
  let customPack = null as ReturnType<typeof parseCustomPack>;
  /** The popup's one-shot "let the next ad play": when it was pressed. Whose ad it is for, the background script says. */
  let skipAt: unknown = false;
  let claim: 'none' | 'asking' | 'mine' | 'refused' = 'none';
  let pendingCommand: unknown;
  let saidLast: LiveStatus | null = null; // what the popup was last told, by whichever tab
  /** What the extension remembers of every window it counts, and what this tab showed itself. */
  let seen: number[] = [];
  let own: number[] = [];
  if (kv !== null) {
    try {
      const saved = await kv.get([KEYS.settings, KEYS.customPack, KEYS.skipNext, KEYS.command, KEYS.live, KEYS.seen]);
      pendingCommand = saved[KEYS.command];
      saidLast = parseLive(saved[KEYS.live]);
      settings = parseSettings(saved[KEYS.settings]);
      customPack = parseCustomPack(saved[KEYS.customPack]);
      skipAt = saved[KEYS.skipNext];
      seen = parseSeen(saved[KEYS.seen]);
    } catch {
      /* unreadable storage: defaults are fine */
    }
  }

  // ---- stats and history: read-modify-write, queued within this tab and locked across tabs ----
  // The queue keeps this tab from racing itself. Web Locks are shared by every tab of the same
  // origin (all of YouTube), so two tabs finishing a dodge at once take turns instead of one
  // overwriting the other's update.
  // The page shares these locks and could hold one for ever, so the wait has an end.
  const LOCK_WAIT_MS = 2000;
  // In Firefox the page's side of the browser, which keeps the lock, may not touch a function or a promise of ours, only
  // ones handed over to it (tried in Firefox 162). Until 0.16.3 it let go at once, and of two ads saved together one was lost.
  const { exportFunction } = globalThis as { exportFunction?: <F>(f: F, to: Window) => F };
  const handOver = typeof exportFunction === 'function' ? exportFunction : undefined;
  let queue: Promise<void> = Promise.resolve();
  const updateKey = <T,>(key: string, parse: (raw: unknown) => T, update: (value: T, when: number) => T, since: (value: T, at: number) => T = (value) => value): void => {
    if (kv === null) return;
    const when = Date.now(); // it happened now, however long the saving waits: cleared in between, it goes too
    const run = async (): Promise<void> => {
      const note = clearedKey(key);
      const saved = await kv.get([key, note]);
      const at = clearedAt(saved[note]);
      // a time still to come: the clock was ahead when Clear was pressed. Kept, it would eat the ads saved until then
      const ahead = at > Date.now();
      const kept = since(parse(saved[key]), ahead ? 0 : at);
      const next = !ahead && when <= at ? kept : update(kept, when);
      await kv.set({ [key]: next });
      // cleared while this was being written: what it was cleared of has just been put back
      const now = clearedAt((await kv.get([note]))[note]);
      if (now !== at) await kv.set({ [key]: since(next, now) });
      else if (ahead) await kv.set({ [note]: 0 });
    };
    queue = queue
      .then(async () => {
        let began = false;
        let saving = Promise.resolve();
        const stop = new AbortController();
        const late = setTimeout(() => stop.abort(), LOCK_WAIT_MS); // (one already granted isn't taken back)
        try {
          const turn = (): Promise<void> => {
            began = true;
            saving = run();
            return handOver === undefined ? saving : new window.Promise(handOver((done: () => void) => void saving.then(() => done(), () => done()), window));
          };
          await navigator.locks.request(`nobody-asked:${key}`, { signal: stop.signal }, handOver?.(turn, window) ?? turn);
          await saving;
        } catch {
          // No lock to be had (the browser has none, refused the request, or something kept it too long): an update made
          // without it beats an update lost. One that did begin is not repeated, only waited for.
          if (began) return saving;
          await run();
        } finally {
          clearTimeout(late);
        }
      })
      .catch(() => {
        /* a failed stat or history update must never affect watching */
      });
  };
  // In a private window an ad is dodged as usual but leaves nothing behind.
  const api = (globalThis as { chrome?: typeof chrome }).chrome;
  /** Asks the background script. No answer to be had (the extension was updated under this page) is a no. */
  const askDesk = async (request: SkipRequest): Promise<number | null> => {
    try {
      const at: unknown = await api?.runtime.sendMessage(request);
      return typeof at === 'number' ? at : null;
    } catch {
      return null;
    }
  };
  const privateWindow = api?.extension?.inIncognitoContext === true;
  const keeps = (): boolean => !privateWindow;
  const bumpStats = (update: (s: Stats, now: number) => Stats): void => {
    if (keeps()) updateKey(KEYS.stats, parseStats, update, statsSince);
  };
  // the same ad, back after a "dodged", then played after all: the earlier dodge is taken back
  const undo = (effect: { again?: boolean; earlier?: Earlier; adSeconds: number | null }, s: Stats): Stats =>
    effect.again ? recordUndodged(s, effect.earlier === undefined ? effect.adSeconds : effect.earlier.seconds, effect.earlier?.at) : s;
  const addEpisode = (record: Omit<EpisodeRecord, 'at'>): void => {
    if (!keeps()) return;
    // The wait is noted for every ad that cost a refresh, however it ended.
    const refreshed = record.reloads > 0 || ['cleared', 'gave-up', 'timed-out'].includes(record.outcome);
    const wait = refreshed && record.waitMs === undefined ? { waitMs: runner.getState().waitMs } : {};
    const v = api?.runtime?.getManifest?.().version;
    updateKey(KEYS.history, parseHistory, (h, at) => recordEpisode(h, { ...record, ...wait, ...(v === undefined ? {} : { v }), at }), historySince);
  };

  /** For an ad that was only covered: why. */
  const why = (outcome: EpisodeRecord['outcome']): { why?: CoverReason } => {
    const reason = outcome === 'covered' || outcome === 'uncovered' ? runner.getState().why : null;
    return reason === null ? {} : { why: reason };
  };
  /** An ad that was not dodged, with what its result says about it. */
  const logAs = (outcome: EpisodeRecord['outcome'], effect: Extract<Effect, { type: 'covered' | 'gave-up' | 'timed-out' | 'ad-ended' | 'left' }>): void => {
    const { kind, again, reloads, durationMs, adSeconds } = effect;
    // (one cut short brings its own wait: the engine is at the next video by now)
    const wait = effect.type === 'left' && effect.waitMs !== undefined ? { waitMs: effect.waitMs } : {};
    addEpisode({ kind, outcome, ...why(outcome), ...(again ? { again: true } : {}), reloads, durationMs, adSeconds, resumeDeltaSec: null, ...wait });
  };

  // sessionStorage is per-tab and survives the hard reloads the engine performs.
  const runStore: StatePort = {
    load() {
      try {
        return sessionStorage.getItem(STORAGE_KEY);
      } catch {
        return null;
      }
    },
    save(raw) {
      try {
        sessionStorage.setItem(STORAGE_KEY, raw);
        canCount = true; // (again, where it was only full)
        return true;
      } catch {
        canCount = false; // blocked, or full: from here on ads are only covered
        return false;
      }
    },
  };

  // Without somewhere to keep count across reloads, the reload limit could never be reached and a
  // stubborn ad would reload the page for ever. In that case ads are muted and covered instead.
  let canCount = ((): boolean => {
    try {
      sessionStorage.setItem(`${STORAGE_KEY}:probe`, '1');
      sessionStorage.removeItem(`${STORAGE_KEY}:probe`);
      return true;
    } catch {
      return false;
    }
  })();

  try {
    own = parseSeen(JSON.parse(sessionStorage.getItem(LINE_KEY) ?? '[]'));
    seen = [...seen.filter((m) => !own.includes(m)), ...own];
  } catch {}
  document.getElementById(HOST_ID)?.remove(); // a cover left by the script this one replaces has nobody to lift it
  const overlay = createOverlay({
    doc: document,
    pack: resolvePack(settings, customPack),
    memory: {
      get: () => (kv !== null && keeps() ? seen : own),
      add(line, lines) {
        seen = withSeen(seen, line, lines);
        own = withSeen(own, line, lines);
        const kept = kv !== null && keeps();
        if (kept) updateKey(KEYS.seen, parseSeen, (all) => withSeen(all, line, lines));
        try { sessionStorage.setItem(LINE_KEY, JSON.stringify(kept ? own.slice(-1) : own)); } catch {}
      },
    },
    onLetItPlay: () => runner.letItPlay(),
    onStart: () => port.play(),
  });

  // the engine reads this object on every tick, so changing the limit takes effect at once
  const config: Config = { ...DEFAULT_CONFIG, maxReloads: settings.maxReloads };

  const port = createDomPlayerPort();

  // In full screen a reload would throw the viewer out of it, so unless they chose otherwise the ad
  // is covered instead. Read before every tick, so entering or leaving full screen is picked up at once.
  // The miniplayer has no address of its own to reload, and without a refresh count nothing may be reloaded:
  // there too the ad is covered. And so it is where a refresh would lose what cannot be given back.
  const coverNow = (): void => {
    let reason: CoverReason | null = null;
    if (settings.mode === 'cover') reason = 'mode';
    else if (!canCount) reason = 'no-storage';
    else if (getVideoId(location.href) === null) reason = 'other-player';
    else if (settings.inFullScreen === 'cover' && port.isFullScreen()) reason = 'full-screen';
    else if (port.adOn()) reason = port.wouldLose();
    config.cover = reason !== null;
    config.coverWhy = reason;
  };
  coverNow();

  // What this tab noted as its last page went away. A copy of a tab brings the note of a page that is still open: no number in it.
  // (Nor is there one after the browser crashed: then what was going on is not counted either.)
  let noted = null as { id?: number; front?: number } | null;
  try {
    noted = JSON.parse(sessionStorage.getItem(TAB_KEY) ?? 'null') as typeof noted;
  } catch {}

  const runner: Runner = createRunner({
    config,
    copied: noted !== null && !Number(noted.id),
    player: port,
    store: runStore,
    // Not used up by a tab nobody is looking at. (Once asked for, the answer counts: the flag is put away before it comes.)
    skipNext: () => !document.hidden && claim !== 'refused' && (claim === 'mine' || ((claim === 'asking' || parseFlag(skipAt, Date.now())) && 'ask')),
    onEffect: (effect) => {
      console.debug('[Nobody Asked]', effect.type, effect);
      switch (effect.type) {
        case 'ask-skip':
          void claimSkip();
          break;
        case 'announce':
          overlay.spotted(effect.reloads, effect.kind, effect.cover === true, runner.getState().why);
          break;
        case 'held':
          overlay.held(effect.paused);
          break;
        case 'covered':
          // The ad ran its full length, silent and hidden. That is not a dodge: it gets its own
          // count and its own line in the history, and adds nothing to "ads dodged".
          bumpStats((s, now) => undo(effect, recordCovered(recordTimedOut(s, effect.reloads, now, effect.earlier?.reloads), now)));
          logAs('covered', effect);
          break;
        case 'cleared':
          // the time shown is until the video was back, not that plus the check after it
          overlay.cleared(effect.reloads, effect.backMs ?? effect.durationMs);
          // the same ad back after a "dodged" was counted then: only its refreshes are added now
          bumpStats((s, now) => (effect.again ? recordTimedOut(s, effect.reloads, now, effect.earlier?.reloads) : recordCleared(s, effect, now)));
          addEpisode({
            kind: effect.kind,
            outcome: 'cleared',
            reloads: effect.reloads,
            durationMs: effect.durationMs,
            adSeconds: effect.adSeconds,
            resumeDeltaSec: effect.resumeDeltaSec,
            ...(effect.backMs === undefined ? {} : { backMs: effect.backMs }),
            ...(effect.waitMs === undefined ? {} : { waitMs: effect.waitMs }),
            ...(effect.again ? { again: true } : {}),
          });
          if (settings.sound) playDodgeSound();
          break;
        case 'gave-up':
          overlay.gaveUp(effect.total);
          bumpStats((s, now) => undo(effect, recordGaveUp(s, effect.reloads, now, effect.earlier?.reloads)));
          logAs('gave-up', effect);
          break;
        case 'timed-out':
          overlay.hide();
          bumpStats((s, now) => recordTimedOut(s, effect.reloads, now, effect.earlier?.reloads));
          logAs('timed-out', effect);
          break;
        case 'let-it-play':
          if (effect.skipped === true) claim = 'none'; // used
          // refreshes already spent on this ad still happened
          bumpStats((s, now) => undo(effect, recordTimedOut(s, effect.reloads, now, effect.earlier?.reloads)));
          addEpisode({
            kind: effect.kind,
            outcome: effect.skipped === true ? 'skipped' : effect.covered === true ? 'uncovered' : 'let-it-play',
            ...(effect.covered === true ? why('uncovered') : {}),
            ...(effect.again ? { again: true } : {}),
            reloads: effect.reloads,
            durationMs: null,
            adSeconds: effect.adSeconds,
            resumeDeltaSec: null,
          });
          break;
        case 'ad-ended':
        case 'left':
          // refreshes already spent on this ad still happened
          bumpStats((s, now) => undo(effect, recordTimedOut(s, effect.reloads, now, effect.earlier?.reloads)));
          logAs(effect.type, effect);
          break;
        case 'restore-audio':
          // the ad ended or was skipped before we acted, or the video changed: lift the cover
          overlay.endCover();
          break;
        default:
          break;
      }
    },
  });

  // This page's own number, new each time, so that no two pages ever answer to one. It is handed on only as the page
  // goes away: whoever duplicates a tab copies its note too, while it is still open. The next page then still takes a
  // press meant for the one before the refresh, for as long as a press is fresh. When the tab was last in front stays.
  const tab = { id: 1 + Math.floor(Math.random() * 1e12), front: 0 };
  const loadedAt = Date.now();
  let pageBefore = 0;
  const keepTab = (id: number): void => {
    try {
      sessionStorage.setItem(TAB_KEY, JSON.stringify({ id, front: tab.front }));
    } catch {}
  };
  try {
    // (none yet: a new tab, in front since it was opened. It may have lost the keyboard to the popup already)
    const last: NonNullable<typeof noted> = noted ?? { front: document.hidden ? 0 : Math.floor(performance.timeOrigin) };
    pageBefore = Number(last.id) || 0;
    // (the page can write here too: only a time from the last day is taken)
    const { front = 0 } = last;
    if (Number.isInteger(front) && front <= loadedAt && front > loadedAt - 86_400_000) tab.front = front;
  } catch {}
  /** Looked at on every check, not only as the window comes to the front: a click into the live chat tells the page nothing. */
  const watchFront = (): void => {
    if (document.hasFocus()) tab.front = Date.now();
  };
  watchFront();
  keepTab(0);
  const forThisTab = ({ tab: to = 0 }: Command): boolean =>
    to !== 0 && (to === tab.id || (to === pageBefore && Date.now() - loadedAt <= COMMAND_MAX_AGE_MS));

  // "let this one play" clicked while this page was still loading: there was nobody to hear it then
  const missed = parseCommand(pendingCommand);
  const before = runner.getState();
  if (!document.hidden && isCommandFresh(missed, Date.now()) && forThisTab(missed) && before.phase !== 'idle' && missed.at >= before.episodeStart) {
    runner.letItPlay();
  }

  // Just reloaded in the middle of dodging: the "checking" box (further down) keeps the UI continuous while we find out.
  if (!settings.enabled) runner.reset();
  // The time our refresh put in the address is kept up to date while that video plays on.
  let ours = before.phase === 'awaiting' && before.resumeTarget !== null ? before.videoId : null;
  // When ad-free playback last (re)started after a refresh: the "checking" box and its length go with it.
  let checkedFrom: number | null = null;
  let boxUntil = 0; // when the "checking" box last shown runs out

  // ---- react to the options page, live ----
  const changed = (key: string, value: unknown): void => {
    if (key === KEYS.settings) {
      const wasEnabled = settings.enabled;
      settings = parseSettings(value);
      config.maxReloads = settings.maxReloads;
      // The engine reads this on its next tick. Switched to "mute and cover" mid-ad, a pending
      // refresh is dropped and the ad stays covered; switched back, an ad being covered is seen out.
      coverNow();
      overlay.setPack(resolvePack(settings, customPack));
      if (wasEnabled && !settings.enabled) {
        runner.reset();
        overlay.hide();
        port.restoreAudio(); // whatever was muted: nothing is watching any more
        publishLive();
      } else if (!wasEnabled && settings.enabled) {
        runner.wake();
      }
    } else if (key === KEYS.customPack) {
      customPack = parseCustomPack(value);
      overlay.setPack(resolvePack(settings, customPack));
    } else if (key === KEYS.seen) {
      if (keeps()) seen = parseSeen(value); // another tab showed one
    } else if (key === KEYS.skipNext) {
      skipAt = value;
    } else if (key === KEYS.ping && value !== 0 && !document.hidden) {
      publishLive(true); // the popup asks what is going on here, even if that is nothing
      void kv?.set({ [KEYS.ping]: 0 }).catch(() => {}); // and whether anybody is here
    } else if (key === KEYS.live) {
      saidLast = parseLive(value);
    } else if (key === KEYS.command) {
      // "let this one play" from the popup. Only a tab with an episode in progress reacts
      // (the others have nothing to let play), and only while the command is fresh. A hidden tab
      // never does: the popup is talking about the tab you are looking at. Nor does another window's.
      const command = parseCommand(value);
      if (!document.hidden && isCommandFresh(command, Date.now()) && forThisTab(command) && runner.getState().phase !== 'idle') {
        runner.letItPlay();
        overlay.hide();
      }
    }
  };
  kv?.subscribe(changed);
  // A page the Back button brings back was put away whole, and may have missed a change made meanwhile.
  addEventListener('pageshow', (event) => {
    const keys = [KEYS.settings, KEYS.customPack, KEYS.skipNext];
    if (event.persisted) runner.back(); // and the page after it may have counted what this one was busy with
    if (event.persisted) kv?.get(keys).then((saved) => keys.forEach((key) => changed(key, saved[key]))).catch(() => {});
  });

  // ---- tell the popup what is happening here ----
  // Only the tab being looked at reports (a hidden tab must not overwrite what you are watching),
  // and only when something changes, plus a slow heartbeat while an episode runs.
  let lastLive: LiveStatus | null = null;
  const publishLive = (asked = false): void => {
    if (kv === null || document.hidden || !keeps()) return;
    const { phase, reloads } = runner.getState();
    const next = asked ? { phase, reloads, at: Date.now() } : nextLive(lastLive, { phase, reloads }, Date.now());
    if (next === null) return;
    // Never over the word of a tab that was in front later. That one may be between two pages, and the popup open over it.
    const mine: LiveStatus = { ...next, tab: tab.id, front: Math.min(tab.front, next.at) };
    if (pickLive(saidLast, mine, next.at) !== mine) return;
    lastLive = next;
    saidLast = mine;
    void kv.set({ [KEYS.live]: mine }).catch(() => {});
  };
  /** Nobody is looking at this tab any more, or it goes elsewhere: the popup must not go on about its ad. */
  const sayNothing = (): void => {
    if (saidLast?.tab !== tab.id || saidLast.phase === 'idle') return;
    lastLive = { phase: 'idle', reloads: 0, at: Date.now() };
    saidLast = { ...lastLive, tab: tab.id, front: tab.front };
    void kv?.set({ [KEYS.live]: saidLast }).catch(() => {});
  };
  let leaving = false; // on the way out a page is hidden as well
  for (const type of ['focus', 'visibilitychange']) {
    addEventListener(type, () => {
      if (!document.hidden) {
        tab.front = Date.now();
        if (runner.getState().phase !== 'idle') publishLive(true);
      } else if (!leaving) sayNothing();
    });
  }
  addEventListener('pageshow', () => (leaving = false));
  addEventListener('pagehide', () => {
    leaving = true;
    keepTab(tab.id);
    if (runner.getState().phase !== 'awaiting') sayNothing(); // our own refresh: the next page carries on
  });

  // Chrome leaves this script running in open tabs after the extension is updated, reloaded or removed,
  // where the popup can no longer reach it, and does not start the new one there. It carries on until the
  // page is next loaded: until 0.14.0 it stopped, and after an update every ad in that tab got through.
  // Nothing but the counting needs the extension, and a failed count is never fatal. The first refresh it
  // sends brings the new script in. (It cannot tell an update from a removal: the same happens then.)

  let failing: number | null = null; // since when every check has gone wrong
  let letGo = false;
  const safeTick = (): void => {
    watchFront();
    // Switched off, nothing below runs. An un-mute that was put off until the
    // page has a video must still happen, or the tab stays muted; this does nothing else.
    try {
      port.settle();
      if (!settings.enabled) return void (failing = null);
      coverNow();
      // The wait before a refresh: as long as the roast that will go on the cover takes to read, or the viewer's fixed wait.
      // (Should picking the roast ever fail, the ad is still dealt with, after a plain wait.)
      let wait: number = settings.refreshWait === 'read' ? 3000 : settings.refreshWait;
      if (settings.refreshWait === 'read') try { wait = overlay.prepare(runner.getState().reloads); } catch {}
      config.waitChoicesMs = [wait];
      config.hold = overlay.hasKeyboard();
      runner.tick();
      const after = runner.getState();
      const phase = after.phase;
      // The video is playing again after a refresh (so a slow reload does not lose the box): the check for a returning ad
      // lasts as long as the "checking" box takes to read, and the box stays up for all of it. Any pause or stall starts
      // the check over, and the box with it, so there is never a gap before "dodged".
      // It is shown again just before it runs out for as long as the check is still waiting (a buffering or slow video),
      // up to 30 s, so nothing is blank between it and "dodged".
      const at = Date.now();
      if (phase === 'awaiting' && after.calmSince !== null && (after.calmSince !== checkedFrom || (at > boxUntil - 300 && at - after.calmSince < 30_000))) {
        const same = after.calmSince === checkedFrom; // the same check shown again: silent, same line
        checkedFrom = after.calmSince;
        config.clearAfterMs = overlay.checking(after.reloads, same);
        boxUntil = at + config.clearAfterMs + 500;
      }
      // YouTube sets the sound back on a moment after it is muted (seen on a real ad), so while an ad is
      // being dodged or covered the mute is asserted again on every check.
      if (phase === 'dodging' || phase === 'covering' || after.asking) port.mute();
      // After a refresh the ad may be there again before it can be told from the video: nothing is heard until one of them is.
      // The video plays: so its sound is back, wherever in it that is (a stream may never get to where it was), and
      // whatever the viewer does to it from here on is theirs.
      if (phase === 'awaiting') after.sawPlaying ? port.restoreAudio() : port.mute(true);
      if (ours !== null && after.videoId !== ours) ours = null;
      if (ours !== null && phase === 'idle' && after.lastGoodPlaying && !after.live) {
        // (near its end there is nothing to come back to: a reload then starts the video again, as it always did)
        port.renewAddress(after.mainDuration !== null && after.mainDuration - after.lastGoodTime < 10 ? 0 : after.lastGoodTime);
      }
      // YouTube shows its Skip button a few seconds into an ad: keep it reachable through the cover.
      try { overlay.setOpening(phase === 'covering' || (phase === 'dodging' && after.held) ? port.skipButton() : null); } catch {}
      publishLive();
      if (letGo && (phase === 'covering' || phase === 'dodging')) overlay.spotted(after.reloads, after.kind, phase === 'covering', after.why);
      failing = null;
      letGo = false;
    } catch (err) {
      // 3 s of nothing but failures: let go, so nobody is left with a black, silent video. An ad may then show, until a check works again.
      const at = Date.now();
      failing = Math.min(failing ?? at, at);
      if (at - failing < 3000) console.warn('[Nobody Asked] tick', err);
      else {
        letGo = true;
        overlay.hide();
        port.restoreAudio();
      }
    }
  };

  // Poll as the baseline (robust to YouTube swapping elements during in-page navigation), plus a
  // class-attribute observer on the player so an ad is noticed (and muted) the moment it starts.
  let observed: Element | null = null;
  const observer = new MutationObserver(safeTick);
  const claimSkip = async (): Promise<void> => {
    if (claim !== 'none') return;
    claim = 'asking';
    const asked = askDesk({ skip: 'take' });
    claim = (await Promise.race([asked, new Promise<null>((r) => setTimeout(r, CLAIM_MS, null))])) === null ? 'refused' : 'mine';
    poll(); // the ad has been silent for long enough: used here, or never
    const used = (claim as string) === 'none';
    claim = 'none';
    // the ad was over by then, nobody is looking any more, or the yes came too late: it is for the next one
    const at = await asked;
    if (at !== null) void askDesk({ skip: used ? 'used' : 'back', at });
  };
  const poll = (): void => {
    safeTick();
    const player = findPlayer(document);
    if (player !== null && player !== observed) {
      observer.disconnect();
      observer.observe(player, { attributes: true, attributeFilter: ['class'] });
      observed = player;
    }
  };
  setInterval(poll, TICK_MS);
  // The video's own events are not slowed down in a background tab, as timers are, and catch a jump or a start too quick
  // for the poll. They do not bubble, so they are caught on their way down.
  for (const type of ['seeking', 'play', 'playing', 'loadedmetadata']) document.addEventListener(type, poll, true);
  // Nor is this one, which comes a few times a second: only used while the end of an ad is waiting to be sure, and for the
  // video's sound after a refresh. (It says "playing" while it is still at 0:00, which doesn't count yet.)
  document.addEventListener('timeupdate', () => {
    const { offSince, phase, sawPlaying } = runner.getState();
    if (offSince !== null || (phase === 'awaiting' && !sawPlaying)) poll();
  }, true);
  document.addEventListener('visibilitychange', poll);
  poll(); // at once too: after a refresh the ad may already be there, with its sound on
}

if (!guard.__nobodyAsked) {
  guard.__nobodyAsked = true;
  void start();
}
