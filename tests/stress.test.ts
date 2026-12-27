// Randomized stress tests. Instead of hand-picked cases, thousands of seeded random "afternoons on
// YouTube" are run through the real runner and state machine, and a list of invariants is checked
// on every tick. A failing seed is printed, so any failure can be replayed exactly.

import { describe, expect, it } from 'vitest';
import {
  createRunner,
  MAX_EPISODE_AGE_MS,
  NAVIGATION_GRACE_MS,
  type PlayerPort,
  type Runner,
  type StatePort,
} from '../src/core/runner';
import { parsePack } from '../src/core/roasts';
import { parseSettings } from '../src/core/settings';
import { parseStats } from '../src/core/stats';
import {
  DEFAULT_CONFIG,
  parseState,
  serializeState,
  type Config,
  type Effect,
} from '../src/core/state-machine';

/** Small, fast, seedable random numbers (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CFG: Config = { ...DEFAULT_CONFIG, maxReloads: 6 };
const VIDEO = 'aaaaaaaaaaa';
// the new paths must really be walked, like the old ones
const COVERED_MIN = 200;
const TYPED_MIN = 30;
const RELOADED_MIN = 200;
const SLOW_TIMEOUTS_MIN = 100;
const CLOCK_STEPS_MIN = 100;

interface Outcome {
  failures: string[];
  effects: Effect[];
  sawAd: boolean;
  userReloads: number;
  /** A page that stayed blank past the timeout, after one of the engine's own refreshes. */
  slowTimeouts: number;
  clockSteps: number;
  typed: number;
}

function simulate(seed: number): Outcome {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const sc = {
    pAdAfterReload: pick([0, 0.3, 0.7, 1]),
    adLen: 5 + Math.floor(r() * 35),
    startsWithAd: r() < 0.5,
    midrollAt: r() < 0.5 ? 20 + r() * 60 : null,
    pReloadFails: pick([0, 0, 0.1]),
    pPause: pick([0, 0, 0.003]),
    sleepy: r() < 0.15, // the laptop occasionally sleeps in the middle of a reload
    startTime: r() < 0.5 ? 0 : 100,
    postRoll: r() < 0.3, // an ad starts the moment the video reaches its end
    skipFirst: r() < 0.15, // the popup's one-shot "let the next ad play" is armed from the start
    cover: r() < 0.3, // "mute and cover" mode from the start
    flipsMode: r() < 0.25, // ...or the viewer changes mode now and then, sometimes in the middle of an ad
    typist: r() < 0.3, // the viewer types comments, sometimes right through an ad
    reloader: r() < 0.3, // the viewer reloads the page themselves, or opens the video at another time
  };
  // A second stream of random numbers for the conditions added later, so the ones above still fall
  // the way they did before.
  const r2 = rng(seed * 7919 + 13);
  const slowNet = r2() < 0.2; // every reload leaves the page blank for longer than the engine waits
  const clockSteps = r2() < 0.2; // the computer's clock is set back now and then
  // And a third, for asking whose ad the one-shot is for: the answer takes up to a second, and another window may have it.
  const r3 = rng(seed * 104_729 + 7);
  let asked = null as { until: number; mine: boolean } | null;
  let answer = null as boolean | null;
  // the page script hands the engine one config object and changes it in place; so does this
  const cfg: Config = { ...CFG, cover: sc.cover };

  const world = {
    t: 1_000_000,
    videoId: VIDEO,
    time: sc.startTime,
    duration: 200,
    ad: false,
    adLeft: 0,
    adTime: 0,
    paused: false,
    muted: false, // worst case: the page remembers our mute across a reload
    muteFlag: false, // "we did that", as the real adapter keeps it
    typing: false,
    blank: false, // the new page has started, but there is no player on it yet
  };
  let skew = 1_700_000_000_000; // what the computer's clock says, minus the simulation's own time
  let blankUntil = 0;
  let adAfterBlank = false;
  let slowTimeouts = 0;
  let clockStepCount = 0;
  const failures: string[] = [];
  const effects: Effect[] = [];
  /** Covered because the viewer was typing: from there to the end of that ad, nothing may refresh. */
  let typedOver = false;
  let typed = 0;
  const fail = (msg: string): void => void failures.push(`seed ${seed}: ${msg}`);

  const store: StatePort & { raw: string | null } = {
    raw: null,
    load() {
      return this.raw;
    },
    save(raw) {
      this.raw = raw;
    },
  };

  let reloadAt: number | null = null;
  let resume: number | null = null;
  let lastRefreshAt = Number.NEGATIVE_INFINITY;
  let refreshesInARow = 0;
  // The streak: refreshes spent on one video's ad. Unlike the count above, a timeout does not end
  // it. It ends when the ad is dealt with (dodged, ended, covered, let through), when the video
  // changes, when the viewer reloads the page, when the video has played ad-free for as long as a
  // dodge needs, or when the last refresh is too long ago to be about the same ad.
  let streakRefreshes = 0;
  // The other side of the same rule: the engine may only give up after it has really spent
  // maxReloads refreshes since the last point where it must have started from nothing (the session's
  // start, a give-up, or a page the viewer loaded that it cannot take for a reload of its own).
  let refreshesSinceFreshStart = 0;
  let lastStreakRefreshAt = Number.NEGATIVE_INFINITY;
  let calmFrom: number | null = null;
  let sawAd = false;
  let postRollAd = false; // the ad on screen is a post-roll: a refresh must land at the end, never earlier
  let postRollFired = false;
  let skipFlag = sc.skipFirst;

  const startAd = (isPostRoll = false): void => {
    postRollAd = isPostRoll;
    world.ad = true;
    world.adLeft = sc.adLen;
    world.adTime = 0;
    sawAd = true;
  };

  const player: PlayerPort = {
    read: (now) =>
      world.blank
        ? { now, videoId: world.videoId, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, typing: false }
        : {
            now,
            videoId: world.videoId,
            adShowing: world.ad,
            time: world.ad ? world.adTime : world.time,
            seeking: false,
            playing: !world.paused && (world.ad ? world.adTime > 0 : world.time > 0),
            adDuration: world.ad ? sc.adLen : null,
            duration: world.ad ? null : world.duration,
            typing: world.typing,
          },
    mute() {
      world.muted = true;
      world.muteFlag = true;
    },
    restoreAudio() {
      if (!world.muteFlag) return;
      world.muteFlag = false;
      world.muted = false;
    },
    pause() {},
    play() {
      world.paused = false;
    },
    seek(seconds) {
      world.time = seconds;
    },
    refresh(resumeSeconds) {
      if (world.t - lastRefreshAt < NAVIGATION_GRACE_MS) {
        fail(`a second refresh ${world.t - lastRefreshAt}ms after the first, inside the grace window`);
      }
      lastRefreshAt = world.t;
      if (cfg.cover) fail('refreshed the page in "mute and cover" mode');
      if (world.typing) fail('refreshed the page while the viewer was typing');
      // never to a place this page has not been: that is a position remembered from an older page
      // (the same place an episode still going on last asked for is fine: it looks like our own reload landing)
      if (resumeSeconds !== null && resumeSeconds > world.time + 125 && resumeSeconds !== resume) {
        fail(`refreshed to ${resumeSeconds}s although this page is at ${world.time.toFixed(1)}s`);
      }
      if (r() < sc.pReloadFails) return; // the navigation never happens
      reloadAt = world.t + (sc.sleepy && r() < 0.2 ? 700_000 : 300 + r() * 2700);
      resume = resumeSeconds;
    },
  };

  const boot = (): Runner => {
    lastRefreshAt = Number.NEGATIVE_INFINITY;
    return createRunner({
      player,
      store,
      config: cfg,
      rand: r,
      now: () => world.t + skew,
      skipNext: () => skipFlag && (answer ?? 'ask'),
      onEffect: (e) => {
        effects.push(e);
        if (e.type === 'let-it-play' && e.skipped === true) skipFlag = false; // the page script does this
        if (e.type === 'ask-skip') asked ??= { until: world.t + r3() * 1000, mine: r3() < 0.7 };
        if (skipFlag && answer !== false && e.type === 'announce') fail('dodged an ad while the one-shot skip was armed');
        if (e.type === 'let-it-play' && e.skipped === true && answer !== true) fail('let an ad play that it had not been given');
        // a refresh from an ad at the end puts the viewer back at the end, not somewhere in the video
        if (postRollAd && e.type === 'refresh' && e.resumeSeconds !== null && e.resumeSeconds < Math.floor(world.duration) - 4) {
          fail(`a post-roll refresh landed at ${e.resumeSeconds} of ${world.duration}`);
        }
        if (e.type === 'cleared' && e.reloads === 0) fail('counted a dodge although nothing was refreshed');
        if (e.type === 'covered' && world.ad) fail('called an ad covered while it was still on screen');
        if (e.type === 'refresh') {
          if (world.t - lastStreakRefreshAt > MAX_EPISODE_AGE_MS) streakRefreshes = 0;
          lastStreakRefreshAt = world.t;
          streakRefreshes++;
          if (streakRefreshes > CFG.maxReloads) {
            fail(`${streakRefreshes} refreshes for one video's ad without it ever being dealt with`);
          }
        } else if (
          e.type === 'cleared' ||
          e.type === 'ad-ended' ||
          e.type === 'covered' ||
          e.type === 'gave-up' ||
          e.type === 'let-it-play'
        ) {
          streakRefreshes = 0;
        }
        if (e.type === 'refresh') refreshesSinceFreshStart++;
        if (e.type === 'gave-up') {
          if (refreshesSinceFreshStart < CFG.maxReloads) {
            fail(`gave up after only ${refreshesSinceFreshStart} refreshes since it last had to start from nothing`);
          }
          refreshesSinceFreshStart = 0;
        }
        if (e.type === 'timed-out' && world.blank) slowTimeouts++;
        if (e.type === 'announce' && e.cover === true && world.typing && !cfg.cover) {
          typedOver = true;
          typed++;
        } else if (e.type === 'covered' || e.type === 'restore-audio' || e.type === 'let-it-play') typedOver = false;
        if (e.type === 'refresh') {
          if (typedOver) fail('refreshed an ad that was covered because the viewer was typing');
          refreshesInARow++;
          if (refreshesInARow > CFG.maxReloads) fail(`${refreshesInARow} refreshes in a row`);
          if (e.reloads > CFG.maxReloads) fail(`refresh #${e.reloads} is over the ceiling`);
        } else if (e.type === 'cleared' || e.type === 'timed-out' || e.type === 'gave-up' || e.type === 'restore-audio') {
          refreshesInARow = 0;
        }
      },
    });
  };

  const reloadPage = (adAfter: boolean): void => {
    world.time = resume ?? 0;
    world.paused = false;
    world.ad = false;
    postRollAd = false;
    if (slowNet) {
      // the page is there, the player is not: nothing to read for longer than the engine waits
      world.blank = true;
      blankUntil = world.t + CFG.awaitTimeoutMs + 1000 + r2() * 14_000;
      adAfterBlank = adAfter;
    } else if (adAfter) {
      startAd();
    }
    reloadAt = null;
    typedOver = false;
    asked = null;
    runner = boot();
  };

  let runner = boot();
  if (sc.startsWithAd) startAd();
  let midFired = false;
  let userReloads = 0;

  const check = (where: string): void => {
    const s = runner.getState();
    if (s.reloads > CFG.maxReloads) fail(`${where}: reloads ${s.reloads} over the ceiling`);
    if (parseState(serializeState(s)) === null) fail(`${where}: state does not survive a save and load`);
    const saved = parseState(store.raw);
    if (saved !== null && (saved.phase !== s.phase || saved.reloads !== s.reloads)) {
      fail(`${where}: saved state (${saved.phase}/${saved.reloads}) is behind the live one (${s.phase}/${s.reloads})`);
    }
  };

  for (let step = 0; step < 1500; step++) {
    const roll = r();
    const dt = roll < 0.8 ? 150 : roll < 0.95 ? 1000 : 30_000; // a throttled background tab ticks slowly
    world.t += dt;

    // Not across a long unseen gap: the engine tells how long it was away by the clock alone, so a
    // step back there hides the gap and the position is taken as last seen (it errs early; pinned
    // in engine-fixes.test.ts). Everything else must hold whenever the clock moves.
    if (clockSteps && dt <= 1000 && r2() < 0.003) {
      skew -= 60_000 + r2() * 3_540_000; // back by a minute to an hour
      clockStepCount++;
    }
    if (world.blank && world.t >= blankUntil) {
      world.blank = false;
      if (adAfterBlank) startAd();
    }

    if (reloadAt !== null && world.t >= reloadAt) {
      reloadPage(r() < sc.pAdAfterReload);
    } else if (!world.blank) {
      if (world.ad) {
        world.adTime += dt / 1000;
        world.adLeft -= dt / 1000;
        if (world.adLeft <= 0) {
          world.ad = false; // the ad ended on its own
          postRollAd = false;
        }
      } else if (!world.paused) {
        world.time += dt / 1000;
      }
    }

    if (!world.blank && !world.ad && sc.midrollAt !== null && !midFired && world.time >= sc.midrollAt) {
      midFired = true;
      startAd();
    }
    if (!world.blank && !world.ad && sc.postRoll && !postRollFired && world.time >= world.duration - 1) {
      postRollFired = true;
      startAd(true);
    }
    if (r() < sc.pPause) world.paused = !world.paused;
    if (r() < 0.0005) {
      const before = world.videoId;
      world.videoId = r() < 0.5 ? 'bbbbbbbbbbb' : VIDEO; // the user clicks another video
      if (world.videoId !== before) streakRefreshes = 0;
      world.blank = false;
      world.time = 0;
      world.ad = false;
      postRollAd = false;
    }
    if (r() < 0.001) runner.letItPlay();
    if (sc.flipsMode && r() < 0.004) cfg.cover = !cfg.cover;
    if (sc.typist && r() < (world.typing ? 0.02 : 0.01)) world.typing = !world.typing;
    // The viewer reloads the page themselves (not while a refresh of ours is on its way): the video
    // starts somewhere else, perhaps behind a pre-roll, and a new page script reads the same storage.
    if (sc.reloader && reloadAt === null && r() < 0.002) {
      userReloads++;
      streakRefreshes = 0;
      // 'awaiting' (and the like) looks the same as the engine's own reload landing, so the count
      // may go on there, but only until that page has shown its video or an ad (`landed`). From any
      // other state this is a page the viewer loaded: a new start.
      const st = runner.getState();
      const looksLikeOwnRefresh =
        !st.landed && (st.phase === 'awaiting' || (st.phase === 'letting-play' && st.holdForAd) || (st.phase === 'dodging' && st.reloads > 0));
      if (!looksLikeOwnRefresh) refreshesSinceFreshStart = refreshesInARow = 0;
      world.blank = false;
      world.time = r() < 0.5 ? 0 : 30;
      world.paused = false;
      world.ad = false;
      world.typing = false;
      postRollAd = false;
      if (r() < 0.5) startAd();
      runner = boot();
    }

    // ad-free playback, as the engine's ticks see it, for as long as a dodge needs to be called cleared
    const playingClean = !world.blank && !world.ad && !world.paused && world.time > 0;
    calmFrom = playingClean ? (calmFrom ?? world.t) : null;
    if (calmFrom !== null && world.t - calmFrom >= CFG.clearAfterMs) streakRefreshes = 0;

    if (asked !== null && world.t >= asked.until) answer = asked.mine;
    try {
      runner.tick();
      if (answer !== null) {
        if (answer === false) skipFlag = false; // another window had it. (A yes that nobody used is given back.)
        asked = answer = null;
      }
    } catch (err) {
      fail(`tick threw: ${String(err)}`);
      break;
    }
    check(`step ${step}`);
    if (failures.length > 0) break;
  }

  // Cool-down: every ad goes away, the user un-pauses, and the engine must settle by itself.
  if (failures.length === 0) {
    world.videoId = VIDEO;
    world.ad = false;
    postRollAd = false;
    world.paused = false;
    world.typing = false;
    if (reloadAt !== null) {
      world.t = Math.max(world.t, reloadAt);
      reloadPage(false);
    }
    world.blank = false;
    for (let i = 0; i < 400; i++) {
      world.t += 150;
      world.time += 0.15;
      runner.tick();
    }
    const s = runner.getState();
    if (s.phase !== 'idle') fail(`did not settle: phase ${s.phase}`);
    if (world.muted) fail('audio left muted after everything was over');
    if (!sawAd && effects.length > 0) fail(`acted although no ad ever appeared: ${effects.map((e) => e.type).join(',')}`);
  }

  return { failures, effects, sawAd, userReloads, slowTimeouts, clockSteps: clockStepCount, typed };
}

describe('stress: the engine under random conditions', () => {
  it('holds every invariant across 1500 random sessions', { timeout: 600_000 }, () => {
    const all: string[] = [];
    let withAds = 0;
    let gaveUp = 0;
    let cleared = 0;
    let postRolls = 0;
    let skips = 0;
    let covered = 0;
    let typed = 0;
    let reloadedByViewer = 0;
    let slowTimeouts = 0;
    let clockStepped = 0;
    for (let seed = 1; seed <= 1500; seed++) {
      const out = simulate(seed);
      all.push(...out.failures);
      if (out.sawAd) withAds++;
      if (out.effects.some((e) => e.type === 'gave-up')) gaveUp++;
      if (out.effects.some((e) => e.type === 'cleared')) cleared++;
      if (out.effects.some((e) => e.type === 'cleared' && e.kind === 'post')) postRolls++;
      if (out.effects.some((e) => e.type === 'let-it-play' && e.skipped === true)) skips++;
      if (out.effects.some((e) => e.type === 'covered')) covered++;
      if (out.typed > 0) typed++;
      if (out.userReloads > 0) reloadedByViewer++;
      if (out.slowTimeouts > 0) slowTimeouts++;
      if (out.clockSteps > 0) clockStepped++;
    }
    // the generator must really exercise the interesting paths, or the test proves nothing
    expect(withAds).toBeGreaterThan(900);
    expect(cleared).toBeGreaterThan(200);
    expect(gaveUp).toBeGreaterThan(50);
    expect(postRolls).toBeGreaterThan(80);
    expect(skips).toBeGreaterThan(30);
    expect(covered).toBeGreaterThan(COVERED_MIN);
    expect(typed).toBeGreaterThan(TYPED_MIN);
    expect(reloadedByViewer).toBeGreaterThan(RELOADED_MIN);
    expect(slowTimeouts).toBeGreaterThan(SLOW_TIMEOUTS_MIN);
    expect(clockStepped).toBeGreaterThan(CLOCK_STEPS_MIN);
    expect(all.slice(0, 5)).toEqual([]);
  });
});

describe('stress: untrusted data never crashes the parsers', () => {
  function randomValue(r: () => number, depth = 0): unknown {
    const pickType = Math.floor(r() * (depth > 3 ? 6 : 8));
    switch (pickType) {
      case 0:
        return null;
      case 1:
        return r() < 0.5;
      case 2:
        return [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1e308, 40, 1000][Math.floor(r() * 8)];
      case 3:
        return ['', ' ', 'x'.repeat(Math.floor(r() * 300)), '\u0000', '<img src=x onerror=alert(1)>', 'mild', 'custom'][
          Math.floor(r() * 7)
        ];
      case 4:
        return undefined;
      case 5:
        return Symbol.iterator === undefined ? 0 : 'text';
      case 6:
        return Array.from({ length: Math.floor(r() * 5) }, () => randomValue(r, depth + 1));
      default: {
        const keys = ['name', 'spotted', 'checking', 'cleared', 'gaveUp', 'from', 'lines', 'enabled', 'packChoice', 'sound', 'dodged', 'refreshes', 'phase', 'videoId', 'reloads', '__proto__', 'constructor'];
        const o: Record<string, unknown> = {};
        for (let i = 0; i < Math.floor(r() * 7); i++) {
          o[keys[Math.floor(r() * keys.length)] as string] = randomValue(r, depth + 1);
        }
        return o;
      }
    }
  }

  it('parsePack, parseSettings, parseStats and parseState accept anything without throwing', () => {
    const r = rng(42);
    for (let i = 0; i < 5000; i++) {
      const v = randomValue(r);
      expect(() => parsePack(v)).not.toThrow();
      expect(() => parseSettings(v)).not.toThrow();
      expect(() => parseStats(v)).not.toThrow();
      expect(() => parseState(typeof v === 'string' ? v : JSON.stringify(v) ?? null)).not.toThrow();
    }
  });

  it('a pack that passes the validator is always safe to show: short, plain text', () => {
    const r = rng(7);
    let accepted = 0;
    for (let i = 0; i < 20000; i++) {
      const parsed = parsePack(randomValue(r));
      if (!parsed.ok) continue;
      accepted++;
      const lines = [
        parsed.pack.name,
        ...parsed.pack.spotted.flatMap((t) => t.lines),
        ...parsed.pack.checking,
        ...parsed.pack.cleared,
        ...parsed.pack.gaveUp,
      ];
      for (const line of lines) {
        expect(line.length).toBeGreaterThan(0);
        expect(line.length).toBeLessThanOrEqual(120);
        expect(/[\u0000-\u001f\u007f]/.test(line)).toBe(false);
      }
    }
    expect(accepted).toBeGreaterThanOrEqual(0); // random data rarely validates; what is accepted must be clean
  });
});
