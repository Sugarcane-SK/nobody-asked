// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// One press of "Let the next ad play" lets one ad play, however many YouTube windows have one on at that moment
// (from a review of 0.16.3, 27 December 2026: eight windows, one press, eight ads). The windows no longer decide for
// themselves: each asks the extension's background script, which hands the press to one of them.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRunner, type PlayerPort } from '../src/core/runner';
import { createSkipDesk, UNDONE, type SkipRequest } from '../src/core/skip-desk';
import { DEFAULT_CONFIG, type Effect, type Sample } from '../src/core/state-machine';
import { KEYS, memoryStore } from '../src/core/storage';

const NOW = 1_800_000_000_000;

describe('the desk that hands out the press', () => {
  it('eight windows ask at once: one gets it, and it is used up', async () => {
    const store = memoryStore({ [KEYS.skipNext]: NOW });
    const desk = createSkipDesk(store, () => NOW + 1000);
    const answers = await Promise.all(Array.from({ length: 8 }, () => desk({ skip: 'take' })));
    expect(answers.filter((a) => a !== null)).toEqual([NOW]);
    expect(store.data[KEYS.skipNext]).toBe(false);
  });
  it('no press, one that ran out, or nonsense: nobody gets it', async () => {
    for (const raw of [undefined, false, true, 'yes', NOW - 31 * 60_000]) {
      expect(await createSkipDesk(memoryStore({ [KEYS.skipNext]: raw }), () => NOW)({ skip: 'take' })).toBeNull();
    }
  });
  it('a press nobody used can be given back, with the time it was pressed, and then goes to one window again', async () => {
    const store = memoryStore({ [KEYS.skipNext]: NOW });
    const desk = createSkipDesk(store, () => NOW + 1000);
    await desk({ skip: 'take' });
    await desk({ skip: 'back', at: NOW });
    expect(store.data[KEYS.skipNext]).toBe(NOW);
    expect((await Promise.all([desk({ skip: 'take' }), desk({ skip: 'take' })])).filter((a) => a !== null)).toEqual([NOW]);
  });
  it('giving back does not bring back what the viewer has undone since', async () => {
    const store = memoryStore({ [KEYS.skipNext]: NOW });
    const desk = createSkipDesk(store, () => NOW + 1000);
    await desk({ skip: 'take' });
    await store.set({ [KEYS.skipNext]: NOW + 500 }); // pressed again, as the popup showed it as used
    await store.set({ [KEYS.skipNext]: UNDONE });
    await desk({ skip: 'back', at: NOW });
    expect(await desk({ skip: 'take' })).toBeNull();
  });
  it('giving back does not touch a newer press', async () => {
    const store = memoryStore({ [KEYS.skipNext]: NOW + 500 });
    await createSkipDesk(store, () => NOW + 1000)({ skip: 'back', at: NOW });
    expect(store.data[KEYS.skipNext]).toBe(NOW + 500);
  });
  it('what could not be put away is not handed out, and the next one asking is still served', async () => {
    const store = memoryStore({ [KEYS.skipNext]: NOW });
    const broken = vi.spyOn(store, 'set').mockRejectedValueOnce(new Error('full'));
    const desk = createSkipDesk(store, () => NOW);
    expect(await desk({ skip: 'take' }).catch(() => null)).toBeNull();
    broken.mockRestore();
    expect(await desk({ skip: 'take' })).toBe(NOW);
  });
});

describe('the background script', () => {
  const load = async (data: Record<string, unknown>) => {
    const heard: ((m: unknown, from: unknown, reply: (a: unknown) => void) => unknown)[] = [];
    const store = memoryStore(data);
    const on = { addListener: vi.fn(), removeListener: vi.fn() };
    vi.stubGlobal('chrome', {
      action: { setBadgeText: () => Promise.resolve(), setBadgeBackgroundColor: () => Promise.resolve() },
      runtime: { onInstalled: on, onStartup: on, onMessage: { addListener: (f: (typeof heard)[number]) => heard.push(f) }, getURL: String },
      storage: { local: { get: store.get, set: store.set }, onChanged: on },
    });
    vi.resetModules();
    await import('../src/background');
    const send = (m: unknown): Promise<unknown> | undefined => {
      let answer: (a: unknown) => void = () => {};
      const answered = new Promise((r) => (answer = r));
      return heard.some((f) => f(m, {}, answer) === true) ? answered : undefined;
    };
    return { store, send };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('answers one window yes and the others no', async () => {
    const { store, send } = await load({ [KEYS.skipNext]: Date.now() });
    const answers = await Promise.all([1, 2, 3].map(() => send({ skip: 'take' })));
    expect(answers.map((a) => typeof a)).toEqual(['number', 'object', 'object']);
    expect(store.data[KEYS.skipNext]).toBe(false);
  });
  it('answers nothing else', async () => {
    const { store, send } = await load({ [KEYS.skipNext]: 5 });
    for (const m of [null, undefined, 'take', {}, { skip: 'all' }, { skip: 'back' }, { skip: 'back', at: 'now' }, { skip: 'back', at: NaN }]) expect(send(m)).toBeUndefined();
    expect(store.data[KEYS.skipNext]).toBe(5);
  });
});

describe('the engine, while the answer is on its way', () => {
  const setUp = (cover = true) => {
    const effects: Effect[] = [];
    const v = { now: NOW, id: 'dQw4w9WgXcQ', ad: false, time: 100, muted: false, skip: false as boolean | 'ask', odd: {} as Partial<Sample> };
    const player: PlayerPort = {
      read: (now): Sample => ({ now, videoId: v.id, adShowing: v.ad, time: v.ad ? 1 : v.time, seeking: false, playing: true, adDuration: v.ad ? 15 : null, duration: v.ad ? null : 600, ...v.odd }),
      mute: () => void (v.muted = true), restoreAudio: () => void (v.muted = false),
      play() {}, pause() {}, seek() {}, refresh() {},
    };
    const runner = createRunner({ player, store: { load: () => null, save: () => true }, config: { ...DEFAULT_CONFIG, cover, maxReloads: 2 }, now: () => v.now, onEffect: (e) => effects.push(e), skipNext: () => v.skip });
    const tick = (n = 1): void => { while (n-- > 0) { v.now += 150; runner.tick(); } };
    tick(5);
    effects.length = 0;
    return { effects, v, runner, tick, types: () => effects.map((e) => e.type) };
  };
  it('it is muted at once, and nothing is decided', () => {
    const { v, tick, runner, types } = setUp();
    v.skip = 'ask';
    tick(3);
    expect(types()).not.toContain('ask-skip'); // no ad, nothing to ask
    v.ad = true;
    tick(3);
    expect(v.muted).toBe(true);
    expect(runner.getState().phase).toBe('idle');
    expect(new Set(types())).toEqual(new Set(['mute', 'ask-skip']));
  });
  it('yes: it plays, with its sound', () => {
    const { v, tick, runner } = setUp();
    v.skip = 'ask'; v.ad = true; tick(2);
    v.skip = true; tick();
    expect([v.muted, runner.getState().phase]).toEqual([false, 'letting-play']);
  });
  it('no: it is dealt with like any other', () => {
    const { v, tick, runner } = setUp();
    v.skip = 'ask'; v.ad = true; tick(2);
    v.skip = false; tick();
    expect([v.muted, runner.getState().phase]).toEqual([true, 'covering']);
    expect(runner.getState().lastGoodTime).toBe(100);
  });
  // from the review of this very change: until the answer the engine is "idle", where it takes whatever has no ad marker for the video
  it('the ad marker drops out for a moment: still silent, and the place in the video is kept', () => {
    for (const pressed of [false, true]) {
      const { v, tick, runner, effects } = setUp(false);
      v.skip = pressed && 'ask'; v.ad = true; tick();
      v.odd = { adShowing: false, adDuration: null, duration: 15 }; tick();
      expect(v.muted).toBe(true);
      v.odd = {}; tick();
      v.skip = false; tick(40);
      expect(runner.getState()).toMatchObject({ kind: 'mid', lastGoodTime: 100, mainDuration: 600 });
      expect(effects.find((e) => e.type === 'refresh')).toMatchObject({ resumeSeconds: 100 });
    }
  });
  it('on to another video while it asks: the old ad still in the player is not the one the press is for', () => {
    const { v, tick, types } = setUp(false);
    v.skip = 'ask'; v.ad = true; tick(2);
    v.id = 'aaaaaaaaaaa'; v.skip = true; tick(3);
    expect(v.muted).toBe(true);
    v.ad = false; v.time = 5; tick(2);
    expect(v.muted).toBe(false);
    expect(types()).not.toContain('let-it-play');
    expect(types()).not.toContain('announce');
  });
  it('the refresh limit reached for one ad does not count for a later one', () => {
    const { v, tick, runner, types } = setUp(false);
    v.ad = true;
    for (let i = 0; i < 2000 && !runner.getState().gaveUp; i++) tick();
    expect(runner.getState().gaveUp).toBe(true);
    runner.letItPlay(); v.odd = { time: 9 }; tick(3);
    v.skip = 'ask'; v.odd = { time: 0.5 }; tick(4); // the next ad of the same break
    expect(types().at(-1)).toBe('ask-skip');
    v.ad = false; v.odd = {}; tick(500);
    v.skip = false; v.ad = true; tick(2);
    expect(runner.getState().gaveUp).toBe(false);
    expect(types().at(-1)).toBe('refresh'); // not only covered
  });
  it('the ad is gone before the answer comes: the video has its sound', () => {
    const { v, tick, types } = setUp();
    v.skip = 'ask'; v.ad = true; tick(2);
    v.ad = false; tick();
    expect(v.muted).toBe(false);
    expect(types()).not.toContain('let-it-play');
  });
});

describe('the page', () => {
  type Changes = Record<string, { newValue?: unknown }>;
  let video: HTMLVideoElement;
  let player: HTMLElement;
  let answer: (request: SkipRequest) => Promise<unknown>;
  let sent: SkipRequest[];
  let set: (items: Record<string, unknown>) => Promise<void>;
  let data: Record<string, unknown>;
  const outcomes = (): string[] => ((data[KEYS.history] ?? []) as { outcome: string }[]).map((e) => e.outcome);
  const covered = (): boolean => document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.wrap')?.className.includes('cover on') ?? false;
  const ad = (on: boolean): void => {
    (video as { duration: number }).duration = on ? 15 : 600;
    player.classList.toggle('ad-showing', on);
  };
  const after = <T,>(ms: number, value: T): Promise<T> => new Promise((r) => setTimeout(r, ms, value));
  const press = async (): Promise<number> => {
    const at = Date.now();
    await set({ [KEYS.skipNext]: at });
    return at;
  };

  const listening: [EventTarget, Parameters<EventTarget['addEventListener']>][] = [];
  beforeEach(async () => {
    vi.useFakeTimers();
    for (const target of [document, window]) {
      const real = target.addEventListener.bind(target) as EventTarget['addEventListener'];
      vi.spyOn(target, 'addEventListener').mockImplementation(((...args: Parameters<EventTarget['addEventListener']>) => {
        listening.push([target, args]);
        real(...args);
      }) as typeof target.addEventListener);
    }
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    document.body.innerHTML = '<div id="movie_player"><video></video></div>';
    player = document.getElementById('movie_player') as HTMLElement;
    video = player.querySelector('video') as HTMLVideoElement;
    let muted = false;
    const fixed = (value: unknown): PropertyDescriptor => ({ value, writable: true, configurable: true });
    Object.defineProperties(video, { currentTime: fixed(100), duration: fixed(600), paused: fixed(false), seeking: fixed(false), muted: { get: () => muted, set: (m: boolean) => void (muted = m), configurable: true } });
    data = { [KEYS.settings]: { enabled: true, mode: 'cover' } };
    sent = [];
    const listeners = new Set<(c: Changes, area: string) => void>();
    set = async (items) => {
      Object.assign(data, items);
      const changes = Object.fromEntries(Object.entries(items).map(([k, newValue]) => [k, { newValue }]));
      for (const l of listeners) l(changes, 'local');
    };
    answer = () => Promise.resolve(null);
    vi.stubGlobal('chrome', {
      runtime: { sendMessage: (m: SkipRequest) => { sent.push(m); return answer(m); } },
      storage: {
        local: { get: (keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))), set },
        onChanged: { addListener: (f: (c: Changes, a: string) => void) => listeners.add(f), removeListener: () => {} },
      },
    });
    sessionStorage.clear();
    delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
    vi.resetModules();
    await import('../src/content/index');
    await vi.advanceTimersByTimeAsync(400);
  });
  afterEach(() => {
    for (const [target, args] of listening.splice(0)) target.removeEventListener(...args);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks nobody anything while the button has not been pressed', async () => {
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(sent).toEqual([]);
    expect(covered()).toBe(true);
  });
  it('the press went to another window: this ad is covered', async () => {
    await press();
    ad(true);
    await vi.advanceTimersByTimeAsync(600);
    expect([video.muted, covered()]).toEqual([true, true]);
    expect(sent).toEqual([{ skip: 'take' }]);
    await set({ [KEYS.skipNext]: false });
    ad(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(outcomes()).toEqual(['covered']);
  });
  it('silent while it asks, and heard as soon as the answer is yes', async () => {
    const at = await press();
    answer = () => after(80, at);
    ad(true);
    await vi.advanceTimersByTimeAsync(40);
    expect(video.muted).toBe(true);
    await vi.advanceTimersByTimeAsync(50); // no waiting for the next check
    expect([video.muted, covered()]).toEqual([false, false]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent).toEqual([{ skip: 'take' }, { skip: 'used', at }]); // asked once, and nothing to give back
    expect(outcomes()).toEqual(['skipped']);
  });
  it('YouTube switching the sound on while it asks is overruled, also where the ad marker drops out', async () => {
    const at = await press();
    answer = () => after(700, at);
    ad(true);
    await vi.advanceTimersByTimeAsync(200);
    player.classList.remove('ad-showing');
    await vi.advanceTimersByTimeAsync(10);
    video.muted = false;
    await vi.advanceTimersByTimeAsync(200);
    expect(video.muted).toBe(true);
  });
  it('told that the press is used up before being told that it got it: it still plays', async () => {
    const at = await press();
    answer = () => { void set({ [KEYS.skipNext]: false }); return after(400, at); };
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(covered()).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect([video.muted, covered()]).toEqual([false, false]);
  });
  it('nobody answers: covered after a second, and the next ad asks again', async () => {
    await press();
    answer = () => new Promise(() => {});
    ad(true);
    await vi.advanceTimersByTimeAsync(1300);
    expect([video.muted, covered()]).toEqual([true, true]);
    ad(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(video.muted).toBe(false);
    ad(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(sent.filter((m) => m.skip === 'take')).toHaveLength(2);
  });
  it.each([['cannot be reached', () => Promise.reject(new Error('gone'))], ['is gone altogether', () => { throw new Error('Extension context invalidated.'); }], ['says something odd', () => Promise.resolve('yes')]])('an extension that %s: covered at once', async (_, does) => {
    await press();
    answer = does as typeof answer;
    ad(true);
    await vi.advanceTimersByTimeAsync(200);
    expect([video.muted, covered()]).toEqual([true, true]);
  });
  it('a yes that comes too late is given back', async () => {
    const at = await press();
    answer = (m) => (m.skip === 'take' ? after(1500, at) : Promise.resolve(null));
    ad(true);
    await vi.advanceTimersByTimeAsync(1300);
    expect(covered()).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(covered()).toBe(true);
    expect(sent).toEqual([{ skip: 'take' }, { skip: 'back', at }]);
  });
  it('an ad that was over before the answer came: the press is given back, and the video has its sound', async () => {
    const at = await press();
    answer = (m) => (m.skip === 'take' ? after(600, at) : Promise.resolve(null));
    ad(true);
    await vi.advanceTimersByTimeAsync(200);
    ad(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.muted).toBe(false);
    expect(sent).toEqual([{ skip: 'take' }, { skip: 'back', at }]);
    expect(outcomes()).toEqual([]);
  });
  it('switched off while it asks: the sound is back and the press is given back', async () => {
    const at = await press();
    answer = (m) => (m.skip === 'take' ? after(600, at) : Promise.resolve(null));
    ad(true);
    await vi.advanceTimersByTimeAsync(200);
    await set({ [KEYS.settings]: { enabled: false, mode: 'cover' } });
    await vi.advanceTimersByTimeAsync(1000);
    expect([video.muted, covered()]).toEqual([false, false]);
    expect(sent.at(-1)).toEqual({ skip: 'back', at });
  });
  it('looked away from while it asks: covered, and the press is given back', async () => {
    const at = await press();
    answer = (m) => (m.skip === 'take' ? after(600, at) : Promise.resolve(null));
    ad(true);
    await vi.advanceTimersByTimeAsync(200);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect([video.muted, covered()]).toEqual([true, true]);
    expect(sent.at(-1)).toEqual({ skip: 'back', at });
  });
});
