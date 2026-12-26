import { describe, expect, it } from 'vitest';
import {
  COMMAND_MAX_AGE_MS,
  HEARTBEAT_MS,
  isCommandFresh,
  isLive,
  LIVE_FRESH_MS,
  nextLive,
  parseCommand,
  parseFlag,
  SKIP_MAX_AGE_MS,
  parseLive,
  type LiveStatus,
} from '../src/core/live';

const status = (over: Partial<LiveStatus> = {}): LiveStatus => ({ phase: 'dodging', reloads: 1, at: 100_000, ...over });

describe('parseLive', () => {
  it('accepts a good status', () => {
    expect(parseLive(status())).toEqual(status());
    expect(parseLive(status({ phase: 'covering', reloads: 0 }))?.phase).toBe('covering');
    expect(parseLive({ ...status(), reloads: 2.9 })?.reloads).toBe(2);
  });

  it('rejects anything malformed', () => {
    for (const bad of [null, undefined, 'x', 5, [], {}, { ...status(), phase: 'bogus' }, { ...status(), reloads: -1 }, { ...status(), reloads: 5000 }, { ...status(), at: 0 }, { ...status(), at: 'now' }, { ...status(), reloads: Number.NaN }]) {
      expect(parseLive(bad)).toBeNull();
    }
  });
});

describe('isLive', () => {
  it('is true for a fresh status in the middle of an episode', () => {
    expect(isLive(status(), 100_000 + 1000)).toBe(true);
    expect(isLive(status({ phase: 'awaiting' }), 100_000 + LIVE_FRESH_MS)).toBe(true);
    expect(isLive(status({ phase: 'letting-play' }), 100_500)).toBe(true);
  });

  it('is false for idle, stale, missing or clock-skewed statuses', () => {
    expect(isLive(null, 100_000)).toBe(false);
    expect(isLive(status({ phase: 'idle' }), 100_100)).toBe(false);
    expect(isLive(status(), 100_000 + LIVE_FRESH_MS + 1)).toBe(false); // the tab went away
    expect(isLive(status({ at: 500_000 }), 100_000)).toBe(false); // from the future
  });
});

describe('nextLive: when the page speaks', () => {
  it('says nothing while nothing has ever happened', () => {
    expect(nextLive(null, { phase: 'idle', reloads: 0 }, 1000)).toBeNull();
  });

  it('speaks when an episode starts', () => {
    expect(nextLive(null, { phase: 'dodging', reloads: 0 }, 1000)).toEqual({ phase: 'dodging', reloads: 0, at: 1000 });
  });

  it('speaks when the phase or the refresh count changes, and not otherwise', () => {
    const prev = status({ phase: 'dodging', reloads: 0, at: 1000 });
    expect(nextLive(prev, { phase: 'dodging', reloads: 0 }, 1500)).toBeNull();
    expect(nextLive(prev, { phase: 'awaiting', reloads: 1 }, 1500)).toMatchObject({ phase: 'awaiting', reloads: 1 });
    expect(nextLive(prev, { phase: 'dodging', reloads: 1 }, 1500)).toMatchObject({ reloads: 1 });
  });

  it('repeats itself as a heartbeat during an episode, so the status stays fresh', () => {
    const prev = status({ at: 1000 });
    expect(nextLive(prev, { phase: 'dodging', reloads: 1 }, 1000 + HEARTBEAT_MS - 1)).toBeNull();
    expect(nextLive(prev, { phase: 'dodging', reloads: 1 }, 1000 + HEARTBEAT_MS)).toMatchObject({ at: 1000 + HEARTBEAT_MS });
  });

  it('says "idle" once when an episode ends, then goes quiet again', () => {
    const during = status({ at: 1000 });
    const ended = nextLive(during, { phase: 'idle', reloads: 0 }, 2000);
    expect(ended).toEqual({ phase: 'idle', reloads: 0, at: 2000 });
    expect(nextLive(ended, { phase: 'idle', reloads: 0 }, 2000 + HEARTBEAT_MS * 4)).toBeNull();
  });

  it('a stream of ticks produces only a handful of writes', () => {
    let prev: LiveStatus | null = null;
    let writes = 0;
    for (let t = 0; t < 120_000; t += 150) {
      const state = t < 30_000 ? { phase: 'idle' as const, reloads: 0 } : t < 60_000 ? { phase: 'awaiting' as const, reloads: 2 } : { phase: 'idle' as const, reloads: 0 };
      const next = nextLive(prev, state, 1_000_000 + t);
      if (next !== null) {
        prev = next;
        writes++;
      }
    }
    expect(writes).toBeLessThanOrEqual(10); // start, heartbeats every 5s for 30s, then idle
  });
});

describe('commands from the popup', () => {
  it('parses only a well-formed let-it-play command', () => {
    expect(parseCommand({ kind: 'let-it-play', at: 5 })).toEqual({ kind: 'let-it-play', at: 5 });
    for (const bad of [null, 'x', {}, { kind: 'format-disk', at: 5 }, { kind: 'let-it-play', at: 0 }, { kind: 'let-it-play', at: 'now' }]) {
      expect(parseCommand(bad)).toBeNull();
    }
  });

  it('acts only on a fresh command, so an old one cannot fire on a later page', () => {
    const c = { kind: 'let-it-play' as const, at: 100_000 };
    expect(isCommandFresh(c, 100_000 + 1000)).toBe(true);
    expect(isCommandFresh(c, 100_000 + COMMAND_MAX_AGE_MS + 1)).toBe(false);
    expect(isCommandFresh(null, 100_000)).toBe(false);
    expect(isCommandFresh({ kind: 'let-it-play', at: 900_000 }, 100_000)).toBe(false);
  });

  it('reads the skip flag strictly', () => {
    const t = 1_700_000_000_000;
    expect(parseFlag(t, t)).toBe(true);
    expect(parseFlag(t, t + SKIP_MAX_AGE_MS)).toBe(true);
    expect(parseFlag(t, t + SKIP_MAX_AGE_MS + 1)).toBe(false); // pressed and forgotten
    expect(parseFlag(t + 60_000, t)).toBe(false); // from the future: the clock was set back
    for (const v of [true, false, undefined, null, 'true', 1, {}, Number.NaN]) expect(parseFlag(v, t)).toBe(false);
  });
});
