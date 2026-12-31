// What a full check found on 31 December 2026 in 0.17.3, and the older known leftovers.
// The tests of a fault failed on 0.17.3 (tried against its source). Those beside them that also passed there say what must not change.

import { describe, expect, it } from 'vitest';
import { asAds, summarize, type EpisodeRecord } from '../src/core/history';
import { createRunner, NAVIGATION_GRACE_MS, type PlayerPort } from '../src/core/runner';
import { DEFAULT_CONFIG, freshState, letItPlay, parseState, serializeState, step, type Config, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';
import { EMPTY_STATS, recordCleared, recordCovered, recordGaveUp, recordTimedOut, recordUndodged } from '../src/core/stats';

const ID = 'dQw4w9WgXcQ';
const cfg: Config = { ...DEFAULT_CONFIG };
const base: Sample = { now: 0, videoId: ID, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null };
const go = (s: EpisodeState, over: Partial<Sample>, c = cfg) => step(s, { ...base, ...over }, c, () => 0);
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);
const video = (now: number, time: number, over: Partial<Sample> = {}): Partial<Sample> => ({ now, time, playing: true, duration: 600, ...over });
const ad = (now: number, over: Partial<Sample> = {}): Partial<Sample> => ({ now, adShowing: true, time: 1, playing: true, adDuration: 15, ...over });
const watching = (time = 300): EpisodeState => go(freshState(ID), video(1000, time)).state;

describe('the refresh limit', () => {
  it('holds when the last refresh never arrives and the marker blinks between two ads', () => {
    const clock = { now: 1000 };
    let shown: Partial<Sample> = video(1000, 300);
    let sent = 0;
    const effects: Effect[] = [];
    const store = { raw: null as string | null, load: () => store.raw, save: (r: string) => void (store.raw = r) };
    const player: PlayerPort = { read: (now) => ({ ...base, ...shown, now }), mute() {}, restoreAudio() {}, play() {}, pause() {}, seek() {}, refresh: () => void sent++ };
    const boot = () => createRunner({ player, store, config: { ...cfg, maxReloads: 3 }, rand: () => 0, now: () => clock.now, onEffect: (e) => effects.push(e) });
    let runner = boot();
    runner.tick();
    for (let i = 0; i < 3; i++) {
      if (i > 0) runner = boot();
      clock.now += 1000;
      shown = ad(0);
      runner.tick();
    }
    expect(sent).toBe(3);
    // the third one never arrives; the marker goes for a moment, and the next ad has it again
    clock.now += 25_000;
    const unmarked = { time: 14, playing: true, duration: 15 };
    for (const next of [unmarked, unmarked, ad(0, { adDuration: 20 }), ad(0, { adDuration: 20 })]) {
      runner.tick();
      clock.now += 700;
      shown = next;
    }
    for (let i = 0; i < 200; i++) { runner.tick(); clock.now += 1000; }
    expect(sent).toBe(3);
    expect(parseState(store.raw, 3)).not.toBeNull(); // (over 40 it was thrown away, and counting began again)
    expect(effects.filter((e) => e.type === 'refresh')).toHaveLength(3);
  });

  it('a blink of the marker does not cut the wait for a slow page short', () => {
    const clock = { now: 1000 };
    let shown: Partial<Sample> = ad(0);
    let sent = 0;
    const store = { raw: null as string | null, load: () => store.raw, save: (r: string) => void (store.raw = r) };
    const player: PlayerPort = { read: (now) => ({ ...base, ...shown, now }), mute() {}, restoreAudio() {}, play() {}, pause() {}, seek() {}, refresh: () => void sent++ };
    const runner = createRunner({ player, store, config: cfg, rand: () => 0, now: () => clock.now });
    runner.tick();
    clock.now += 30_000;
    shown = { ...ad(0), adShowing: false, adDuration: null, duration: 15 };
    runner.tick();
    clock.now += 150;
    shown = ad(0);
    runner.tick();
    clock.now += 1000;
    runner.tick();
    expect(sent).toBe(1);
    clock.now += NAVIGATION_GRACE_MS;
    runner.tick();
    expect(sent).toBe(2);
  });

  it('lowered in the middle of a fight: every refresh spent is still counted', () => {
    const fighting = go(watching(), ad(2000)).state;
    const saved = parseState(serializeState({ ...fighting, reloads: 10 }), 5) as EpisodeState;
    const r = go(saved, ad(3000), { ...cfg, maxReloads: 5 });
    expect(r.effects).toContainEqual(expect.objectContaining({ type: 'gave-up', reloads: 10, total: 10 }));
  });

  it('a marker that never goes off costs two videos their refreshes, not every one', () => {
    const three = { ...cfg, maxReloads: 3 };
    let s = freshState('video000001');
    let refreshed = 0;
    const watch = (id: string, at: number): void => {
      for (let i = 0; i < 12; i++) {
        const r = go(s, ad(at + i * 1000, { videoId: id }), three);
        refreshed += types(r).filter((t) => t === 'refresh').length;
        s = types(r).includes('refresh') ? (parseState(serializeState(r.state), 3) as EpisodeState) : r.state;
      }
    };
    for (let v = 1; v <= 5; v++) watch(`video00000${v}`, v * 100_000);
    expect(refreshed).toBe(6);
    // and once a video plays, ads are refreshed away again
    s = go(s, { now: 700_000, videoId: 'video000006', time: 5, playing: true, duration: 600 }).state;
    s = go(s, { now: 701_000, videoId: 'video000006', time: 6, playing: true, duration: 600 }).state;
    expect(types(go(s, ad(702_000, { videoId: 'video000006' }), three))).toContain('refresh');
  });
});

/** Dodged once, and then the same ad again. */
const backAgain = (seconds = 30): EpisodeState => {
  let s = go(watching(), ad(2000, { adDuration: seconds })).state;
  s = { ...(parseState(serializeState(s)) as EpisodeState), reloads: 3 };
  for (let t = 3000; t <= 11_200; t += 150) s = go(s, video(t, 300 + (t - 3000) / 1000)).state;
  expect(s).toMatchObject({ phase: 'idle', streak: { dodged: true } });
  return s;
};

describe('an ad that comes back after it was dodged', () => {
  it('brings along what it had cost, what was credited, and when', () => {
    const r = go(backAgain(), ad(12_000, { adDuration: 15 }), { ...cfg, cover: true });
    const over = go(r.state, video(27_000, 309));
    const covered = over.effects.find((e) => e.type === 'covered');
    expect(covered).toMatchObject({ again: true, earlier: { reloads: 3, seconds: 30 } });
    expect((covered as { earlier: { at: number } }).earlier.at).toBeLessThan(12_000);
  });

  it('that still does so after a refresh and a timeout', () => {
    let s = go(backAgain(), ad(12_000)).state;
    s = parseState(serializeState({ ...s, awaitingSince: 12_000 })) as EpisodeState;
    const out = go(s, { now: 43_000 });
    expect(out.effects).toContainEqual(expect.objectContaining({ type: 'timed-out', earlier: expect.objectContaining({ reloads: 3 }) }));
    const again = go(out.state, ad(44_000), { ...cfg, cover: true }).state;
    expect(again).toMatchObject({ again: true, earlier: { reloads: 4, seconds: 30 } });
  });

  it('is not mixed up with another ad met since: that one timing out takes no dodge back', () => {
    let s = go(backAgain(), video(11_300, 500, { seeking: true, playing: false })).state;
    s = go(s, video(11_450, 500)).state;
    s = go(s, ad(12_000)).state; // another place in the video
    expect(s.again).toBe(false);
    s = parseState(serializeState({ ...s, awaitingSince: 12_000 })) as EpisodeState;
    s = go(s, { now: 43_000 }).state; // the page stayed blank
    const back = go(s, ad(44_000), { ...cfg, cover: true }).state;
    expect(back).toMatchObject({ phase: 'covering', again: false, earlier: null });
  });

  it('makes the longest argument as long as it was', () => {
    let s = recordCleared(EMPTY_STATS, { reloads: 3, adSeconds: 30 }, 1);
    expect(recordTimedOut(s, 4, 2, 3)).toMatchObject({ refreshes: 7, longestFight: 7 });
    expect(recordGaveUp(s, 4, 2, 3)).toMatchObject({ refreshes: 7, longestFight: 7 });
    s = recordTimedOut(s, 0, 2, 3);
    expect(s.longestFight).toBe(3);
  });

  it('takes back what was credited, but nothing from numbers begun after a reset', () => {
    const s = recordCleared(recordCleared(EMPTY_STATS, { reloads: 1, adSeconds: 100 }, 1000), { reloads: 1, adSeconds: 30 }, 5000);
    expect(recordUndodged(s, 30, 5000)).toMatchObject({ dodged: 1, secondsDodged: 100 });
    const reset = recordCleared(EMPTY_STATS, { reloads: 1, adSeconds: 20 }, 60_000);
    expect(recordUndodged(reset, 30, 5000)).toEqual(reset);
    expect(recordUndodged(recordCovered(EMPTY_STATS, 5003), 30, 5000).covered).toBe(1); // (the very first number of all)
  });

  const row = (over: Partial<EpisodeRecord>): EpisodeRecord => ({ at: 0, kind: 'mid', outcome: 'cleared', reloads: 1, durationMs: 10_000, adSeconds: 15, resumeDeltaSec: null, ...over });
  it('is one ad in the history, however long the second round took', () => {
    const log = [row({ at: 1_000_000 }), row({ at: 1_355_000, outcome: 'gave-up', reloads: 39, durationMs: 345_000, again: true })];
    expect(asAds(log)).toHaveLength(1);
    expect(summarize(log)).toMatchObject({ episodes: 1, cleared: 0, gaveUp: 1 });
    const let1 = [row({ at: 1_000_000 }), row({ at: 1_400_000, outcome: 'let-it-play', reloads: 20, durationMs: null, again: true })];
    expect(summarize(let1)).toMatchObject({ episodes: 1, cleared: 0, letItPlay: 1 });
    // but not with one that was over long before it began
    const apart = [row({ at: 1_000_000 }), row({ at: 1_400_000, outcome: 'covered', reloads: 0, durationMs: 15_000, again: true })];
    expect(summarize(apart).cleared).toBe(1);
  });
});

describe('where the video goes on', () => {
  it('back at the beginning, where the viewer was, although the new page starts further on', () => {
    let s = watching(300);
    s = go(s, { now: 1500, time: 0, seeking: true, duration: 600 }).state;
    s = go(s, ad(1700)).state;
    s = parseState(serializeState({ ...s, awaitingSince: 1700 })) as EpisodeState;
    const r = go(s, video(3000, 300));
    expect(r.effects).toEqual([{ type: 'seek', seconds: 0 }]);
    expect(types(go(r.state, video(3150, 300.1)))).not.toContain('seek'); // once
    const far = go(s, video(3000, 300, { touched: true }));
    expect(types(far)).not.toContain('seek'); // the viewer's own jump
    expect(types(go(s, video(20_000, 12)))).not.toContain('seek'); // it may have played that far unseen
  });

  it('a hidden tab whose ad has no length yet: the wait is not taken for playing on', () => {
    const r = go(watching(300), ad(1200, { asleep: true, adDuration: null, playing: false, time: 0 }));
    const later = go(r.state, ad(41_000));
    expect(later.effects).toContainEqual(expect.objectContaining({ type: 'refresh', resumeSeconds: 300 }));
  });

  it('an ad in the player before its marker shows is not learned from', () => {
    let s = watching(300);
    s = go(s, { now: 1150, time: 0.2, playing: true, duration: 15 }).state;
    expect(s).toMatchObject({ lastGoodTime: 300, mainDuration: 600 });
    expect(go(s, ad(1300)).effects).toContainEqual(expect.objectContaining({ type: 'refresh', resumeSeconds: 300 }));
    // a length that stays is believed
    let t = go(watching(300), { now: 1150, time: 20, playing: true, duration: 90 }).state;
    t = go(t, { now: 1700, time: 20.5, playing: true, duration: 90 }).state;
    expect(t).toMatchObject({ mainDuration: 90, lastGoodTime: 20.5 });
  });
});

describe('a live stream', () => {
  const live = (): EpisodeState => {
    let s = freshState(ID);
    for (let i = 0; i <= 5; i++) s = go(s, { now: 1000 + i * 1000, time: 6900 + i, playing: true, duration: 7000 + i }).state;
    expect(s.live).toBe(true);
    return s;
  };
  it('is still one after a pause of two minutes', () => {
    let s = live();
    for (let t = 7000; t < 127_000; t += 1000) s = go(s, { now: t, time: 6905, paused: true, duration: 7005 }).state;
    s = go(s, { now: 127_000, time: 6905.1, playing: true, duration: 7005 }).state;
    expect(s.live).toBe(true);
    expect(go(s, ad(127_150)).state).toMatchObject({ phase: 'covering', why: 'live' });
  });
  it('and one that has stood still for a minute while it plays is not', () => {
    let s = live();
    for (let t = 7000; t < 69_000; t += 1000) s = go(s, { now: t, time: 6900 + t / 1000, playing: true, duration: 7005 }).state;
    expect(s.live).toBe(false);
  });
});

describe('what the cover is told', () => {
  const wait = { ...cfg, waitChoicesMs: [3000] };
  it('says so again when the reason for waiting changes', () => {
    let r = go(go(watching(), ad(2000), wait).state, ad(2500), wait);
    r = go(r.state, ad(5500, { paused: true, playing: false }), { ...wait, hold: true });
    expect(r.effects).toEqual([{ type: 'held', paused: true }]);
    r = go(r.state, ad(6000), { ...wait, hold: true });
    expect(r.effects).toEqual([{ type: 'held', paused: false }]);
    expect(types(go(r.state, ad(6150), { ...wait, hold: true }))).toEqual([]);
  });

  it('an ad that was being asked about when its marker went is covered, not only silent', () => {
    const asked = go(watching(), ad(2000, { skip: 'ask' })).state;
    const unmarked = { now: 2600, time: 1.6, playing: true, duration: 15 };
    const still = go(asked, { ...unmarked, now: 2150, skip: 'ask' });
    expect(types(still)).toEqual([]);
    const no = go(still.state, { ...unmarked, skip: false }, wait);
    expect(types(no)).toEqual(['mute', 'announce']);
    expect(no.state.phase).toBe('dodging');
    expect(go(still.state, { ...unmarked, skip: true }, wait).state.phase).toBe('letting-play');
  });
});

describe('"Let this one play", pressed before it is known whether the ad is back', () => {
  const pressed = () => {
    const s = parseState(serializeState({ ...go(watching(), ad(2000)).state, awaitingSince: 2000 })) as EpisodeState;
    return letItPlay(s);
  };
  it('is not logged at once', () => expect(types(pressed())).toEqual(['restore-audio']));
  it('logged when the ad turns up', () => {
    const r = go(pressed().state, ad(3000));
    expect(r.effects).toEqual([expect.objectContaining({ type: 'let-it-play', reloads: 1, adSeconds: 15 })]);
    expect(types(go(r.state, ad(3150)))).toEqual([]);
  });
  it('and a dodge after all when it does not', () => {
    let s = pressed().state;
    const seen: Effect[] = [];
    for (let t = 3000; t < 12_000; t += 150) { const r = go(s, video(t, 300 + (t - 3000) / 1000)); s = r.state; seen.push(...r.effects); }
    expect(seen.filter((e) => e.type !== 'restore-audio')).toEqual([expect.objectContaining({ type: 'cleared', reloads: 1 })]);
  });
  it('leaving before that still counts the refreshes', () => {
    expect(go(pressed().state, { now: 3000, videoId: 'aaaaaaaaaaa' }).effects).toContainEqual(expect.objectContaining({ type: 'left', reloads: 1 }));
  });
});

describe('two copies of one page', () => {
  const setup = (raw: string, copied = false) => {
    const effects: Effect[] = [];
    const store = { raw, load: () => store.raw, save: (r: string) => void (store.raw = r) };
    const player: PlayerPort = { read: (now) => ({ ...base, ...ad(now), now }), mute() {}, restoreAudio() {}, play() {}, pause() {}, seek() {}, refresh() {} };
    return { effects, store, runner: createRunner({ player, store, copied, config: { ...cfg, waitChoicesMs: [3000] }, rand: () => 0, now: () => 5000, onEffect: (e) => effects.push(e) }) };
  };
  const fighting = serializeState({ ...go(watching(), ad(4000), { ...cfg, waitChoicesMs: [3000] }).state, reloads: 2, landed: true });

  it('a duplicated tab does not count what the first one is still busy with', () => {
    const own = setup(fighting);
    own.runner.tick();
    expect(own.effects.map((e) => e.type)).toContain('left');
    const copy = setup(fighting, true);
    copy.runner.tick();
    expect(copy.effects.map((e) => e.type)).not.toContain('left');
  });

  it('nor does a page brought back by the Back button what the page after it has counted', () => {
    const page = setup(serializeState(freshState(ID)));
    page.runner.tick();
    expect(page.runner.getState().phase).toBe('dodging');
    page.runner.back(); // nobody wrote anything meanwhile: it just goes on
    expect(page.runner.getState().phase).toBe('dodging');
    page.store.raw = serializeState(freshState('aaaaaaaaaaa'));
    page.runner.back();
    expect(page.runner.getState()).toMatchObject({ phase: 'idle', reloads: 0 });
    expect(page.effects.map((e) => e.type)).not.toContain('left');
  });
});

describe('the very first thing on a page', () => {
  it('being an ad whose marker is late: its length is not taken for the video\'s', () => {
    let s = go(freshState(ID), { now: 1000, time: 0.2, playing: true, duration: 39 }).state;
    s = go(s, ad(1150, { time: 0.35, adDuration: 39 }), { ...cfg, cover: true }).state;
    expect(s).toMatchObject({ phase: 'covering', mainDuration: null, adSeconds: null });
    s = go(s, ad(1800, { time: 1, adDuration: 39 }), { ...cfg, cover: true }).state; // it stays that long: then it is the ad's
    expect(s.adSeconds).toBe(39);
    // so the marker blinking is not the end of it
    expect(types(go(s, { now: 3000, time: 2.2, playing: true, duration: 39 }, { ...cfg, cover: true }))).toEqual([]);
  });
});

// Seen on a real stream, 31 December 2026: its length stood still, an hour ahead of the live edge, so it was never taken for a stream
describe('a live stream, by YouTube\'s own word', () => {
  const at = (now: number, time: number, over: Partial<Sample> = {}): Partial<Sample> => ({ now, time, playing: true, duration: 50_390, stream: 'edge', ...over });
  const watchingLive = (): EpisodeState => { let s = freshState(ID); for (let i = 0; i < 20; i++) s = go(s, at(1000 + i * 1000, 46_790 + i)).state; return s; };
  it('is known as one, however still its length stands', () => {
    let s = watchingLive();
    for (let i = 20; i < 120; i++) s = go(s, at(1000 + i * 1000, 46_790 + i)).state;
    expect(s.live).toBe(true);
  });
  it('at the live edge an ad is refreshed away with no time in the address, and the page may land anywhere', () => {
    const r = go(watchingLive(), ad(20_500));
    expect(r.effects).toContainEqual(expect.objectContaining({ type: 'refresh', resumeSeconds: 0 }));
    expect(r.state.resumeTarget).toBeNull();
    let s = parseState(serializeState({ ...r.state, awaitingSince: 20_500 })) as EpisodeState;
    const seen: Effect[] = [];
    for (let i = 0; i < 80; i++) { const x = go(s, at(23_000 + i * 150, 46_813 + i * 0.15)); s = x.state; seen.push(...x.effects); }
    expect(seen.map((e) => e.type)).not.toContain('seek');
    expect(seen).toContainEqual(expect.objectContaining({ type: 'cleared', resumeDeltaSec: null }));
  });
  it('from half an hour behind it is covered, also while the badge still says live', () => {
    let s = watchingLive();
    s = go(s, at(20_500, 45_000, { seeking: true, playing: false })).state;
    s = go(s, at(21_000, 45_000.2)).state;
    expect(go(s, ad(21_200)).state).toMatchObject({ phase: 'covering', why: 'live' });
    // and refreshed again once back at the edge
    s = go(s, at(30_000, 46_819)).state;
    expect(types(go(s, ad(30_200)))).toContain('refresh');
  });
  it('after a pause of two minutes it is two minutes behind', () => {
    let s = watchingLive();
    for (let t = 21_000; t < 141_000; t += 1000) s = go(s, at(t, 46_809, { playing: false, paused: true })).state;
    s = go(s, at(141_000, 46_809.2)).state;
    expect(go(s, ad(141_200)).state).toMatchObject({ phase: 'covering', why: 'live' });
  });
  it('a page opened behind the edge does not know how far, and covers', () => {
    let s = freshState(ID);
    for (let i = 0; i < 10; i++) s = go(s, at(1000 + i * 150, 3605 + i * 0.15, { stream: 'behind' })).state;
    expect(go(s, ad(2500)).state).toMatchObject({ phase: 'covering', why: 'live' });
  });
  it('ten refreshes later, each page counting the time from anew, it is still at the edge (as before)', () => {
    const clock = { now: 1000 };
    let shown: Partial<Sample> = at(0, 46_790);
    const effects: Effect[] = [];
    const store = { raw: null as string | null, load: () => store.raw, save: (r: string) => void (store.raw = r) };
    const player: PlayerPort = { read: (now) => ({ ...base, ...shown, now }), mute() {}, restoreAudio() {}, play() {}, pause() {}, seek() {}, refresh() {} };
    const boot = () => createRunner({ player, store, config: cfg, rand: () => 0, now: () => clock.now, onEffect: (e) => effects.push(e) });
    let runner = boot();
    for (let i = 0; i < 10; i++) { runner.tick(); clock.now += 150; shown = at(0, 46_790 + i * 0.15); }
    for (let i = 0; i < 10; i++) {
      shown = ad(0);
      runner.tick();
      clock.now += 15_000;
      runner = boot();
      shown = at(0, 46_790); // a moment of the stream first
      runner.tick();
      clock.now += 150;
    }
    expect(effects.filter((e) => e.type === 'refresh')).toHaveLength(10);
    expect(effects.filter((e) => e.type === 'announce' && e.cover === true)).toEqual([]);
  });
  it('an ad before anything of the stream was seen is refreshed, also on a page opened again', () => {
    const saved = parseState(serializeState({ ...freshState(ID), live: true, mainDuration: 50_390 })) as EpisodeState;
    expect(types(go(saved, ad(1000)))).toContain('refresh');
  });
  it('one early "behind" from the badge does not make a page cover for ever', () => {
    let s = freshState(ID);
    let t = 1000;
    const look = (stream: 'edge' | 'behind', n: number): void => { for (let i = 0; i < n; i++, t += 150) s = go(s, at(t, 46_790 + (t - 1000) / 1000, { stream })).state; };
    look('behind', 3);
    look('edge', 40);
    expect(types(go(s, ad(t)))).toContain('refresh');
    // and where it had said so for longer, it is believed again after a while of "live"
    s = freshState(ID); t = 1000;
    look('behind', 20);
    expect(go(s, ad(t)).state.phase).toBe('covering');
    look('edge', 120);
    expect(types(go(s, ad(t)))).toContain('refresh');
  });
  it('a mark left over from the stream before does not make a stream of an ordinary video', () => {
    const plain = (now: number, time: number, over: Partial<Sample> = {}) => at(now, time, { duration: 600, stream: undefined, ...over });
    let s = go(freshState(ID), plain(1000, 1, { stream: 'edge' })).state;
    for (let i = 1; i < 45; i++) s = go(s, plain(1000 + i * 1000, 1 + i)).state;
    expect(s.live).toBe(false);
    expect(go(s, ad(46_000)).effects).toContainEqual(expect.objectContaining({ type: 'refresh', resumeSeconds: 45 }));
    // nor for longer than a second after it goes, where it had been there for longer
    s = freshState(ID);
    for (let i = 0; i < 20; i++) s = go(s, plain(1000 + i * 150, 1 + i * 0.15, { stream: 'edge' })).state;
    expect(s.live).toBe(true);
    for (let i = 20; i < 30; i++) s = go(s, plain(1000 + i * 150, 1 + i * 0.15)).state;
    expect(s).toMatchObject({ live: false, edge: null });
  });
  it('what was saved about the edge is only believed where it makes sense', () => {
    const saved = JSON.parse(serializeState(watchingLive())) as Record<string, unknown>;
    expect(parseState(JSON.stringify(saved))?.edge).toEqual({ time: 46_791, at: 2000 });
    for (const bad of [5, 'x', { time: 'a', at: 1 }, { time: -1, at: 1 }]) expect(parseState(JSON.stringify({ ...saved, edge: bad }))?.edge).toBeNull();
  });
});

// From the independent review of 0.17.4 itself
describe('found in the fixes', () => {
  it('a marker that comes before the ad does: the length of the video is not credited as ad time', () => {
    const wait = { ...cfg, waitChoicesMs: [3000] };
    let s = go(freshState(ID), { now: 1000, time: 0.1, playing: true, duration: 540 }, wait).state;
    s = go(s, ad(1150, { time: 0.2, adDuration: 540 }), wait).state; // the video is still in the player
    s = go(s, ad(1300, { time: 0.1, adDuration: 15 }), wait).state;
    s = go(s, ad(4200, { time: 3, adDuration: 15 }), wait).state;
    s = parseState(serializeState({ ...s, awaitingSince: 4200 })) as EpisodeState;
    const seen: Effect[] = [];
    for (let t = 5000; t < 14_500; t += 150) { const r = go(s, { now: t, time: (t - 4990) / 1000, playing: true, duration: 540 }); s = r.state; seen.push(...r.effects); }
    expect(seen).toContainEqual(expect.objectContaining({ type: 'cleared', adSeconds: 15 }));
  });
  it('a stream known from the page before is one at the first look, wherever this page starts counting', () => {
    for (const from of [46_790, 3600]) for (const own of [true, false]) {
      const clock = { now: 1000 };
      let shown: Partial<Sample> = {};
      const effects: Effect[] = [];
      const store = { raw: null as string | null, load: () => store.raw, save: (r: string) => void (store.raw = r) };
      const player: PlayerPort = { read: (now) => ({ ...base, ...shown, now }), mute() {}, restoreAudio() {}, play() {}, pause() {}, seek() {}, refresh() {} };
      const boot = () => createRunner({ player, store, config: cfg, rand: () => 0, now: () => clock.now, onEffect: (e) => effects.push(e) });
      const look = (r: ReturnType<typeof boot>, start: number, n: number): void => { for (let i = 0; i < n; i++) { shown = { time: start + i * 0.15, playing: true, duration: 50_390, stream: 'edge' }; r.tick(); clock.now += 150; } };
      const first = boot();
      look(first, 46_790, 20);
      if (own) { shown = ad(0); first.tick(); }
      clock.now += 3000;
      const second = boot();
      look(second, from, 3);
      effects.length = 0;
      shown = ad(0);
      second.tick();
      expect(effects.map((e) => e.type), `${from} ${own}`).toContain('refresh');
    }
  });
  it('one look twenty seconds ago is not proof that the video was the ad', () => {
    const s = go(freshState(ID), { now: 1000, time: 0.5, playing: true, duration: 540 }).state;
    const r = go(s, ad(21_000, { time: 20.5, adDuration: 540 }));
    expect(r.effects).toContainEqual(expect.objectContaining({ type: 'refresh', resumeSeconds: 20 }));
  });
  it('the time an ad takes does not count for a badge that is late', () => {
    const at = (now: number, time: number, over: Partial<Sample> = {}): Partial<Sample> => ({ now, time, playing: true, duration: 50_390, stream: 'edge', ...over });
    let s = freshState(ID);
    for (let i = 0; i < 20; i++) s = go(s, at(1000 + i * 150, 46_790 + i * 0.15)).state;
    s = go(s, at(4000, 45_000, { seeking: true, playing: false })).state;
    for (let i = 0; i < 20; i++) s = go(s, at(4150 + i * 150, 45_000 + i * 0.15)).state;
    s = go(s, ad(7200)).state;
    expect(s.why).toBe('live');
    s = go(s, ad(27_000, { time: 14.9 })).state;
    s = go(s, at(27_200, 45_003)).state;
    expect(go(s, ad(27_400, { adDuration: 20 })).state).toMatchObject({ phase: 'covering', why: 'live' });
  });
  it('after a refresh, what has another length than the video does not count as the video being back', () => {
    const s = parseState(serializeState({ ...go(freshState(ID), video(900, 0.5)).state, phase: 'awaiting', reloads: 1, awaitingSince: 1000, episodeStart: 900 })) as EpisodeState;
    const odd = go(s, { now: 2000, time: 0.2, playing: true, duration: 15 });
    expect(odd.state).toMatchObject({ phase: 'awaiting', arrived: false });
    expect(go(odd.state, { now: 2150, time: 0.2, playing: true, duration: 600 }).state.arrived).toBe(true);
  });
});
