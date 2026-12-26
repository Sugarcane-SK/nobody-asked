// What the engine does with three rare ads, written down: taking out one clause for each went unnoticed by every other test.
import { describe, expect, it } from 'vitest';
import * as engine from '../src/core/state-machine';

type S = engine.Sample;
const base = (now: number, videoId: string): S => ({ now, videoId, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ready: true });

/** Runs the samples and returns "time:effect" for every effect, plus the last state. */
function run(cfg: engine.Config, samples: S[]): { log: string[]; state: engine.EpisodeState } {
  let state = engine.freshState(null);
  const log: string[] = [];
  for (const s of samples) {
    const r = engine.step(state, s, cfg, () => 0);
    state = r.state;
    for (const e of r.effects) log.push(`${s.now}:${e.type}${e.type === 'cleared' && e.again ? '(again)' : ''}`);
  }
  return { log, state };
}

describe('an ad like the one before it', () => {
  it('a new video that opens with an ad as long as the last one covered', () => {
    const cfg = { ...engine.DEFAULT_CONFIG, cover: true, coverWhy: 'mode' as const };
    const samples: S[] = [];
    let t = 0;
    // video A plays, then a 15 s ad is covered to its end, then A plays on
    for (; t < 3000; t += 150) samples.push({ ...base(t, 'AAAAAAAAAAA'), time: 50 + t / 1000, playing: true, duration: 600 });
    for (let a = 0; a < 15_000; a += 150, t += 150) samples.push({ ...base(t, 'AAAAAAAAAAA'), adShowing: true, time: a / 1000 + 0.1, playing: true, adDuration: 15 });
    for (let p = 0; p < 20_000; p += 150, t += 150) samples.push({ ...base(t, 'AAAAAAAAAAA'), time: 53 + p / 1000, playing: true, duration: 600 });
    // the viewer clicks video B, which opens with its own 15 s ad
    const startB = t;
    for (let a = 0; a < 6000; a += 150, t += 150) samples.push({ ...base(t, 'BBBBBBBBBBB'), adShowing: true, time: a / 1000 + 0.1, playing: true, adDuration: 15 });
    const a = run(cfg, samples).log.filter((l) => Number(l.split(':')[0]) >= startB);
    expect(a.map((l) => `${Number(l.split(':')[0]) - startB}:${l.split(':')[1]}`)).toEqual(['0:mute', '0:announce']);
  });

  it('an ad at the end, a few seconds after one in the middle was dodged', () => {
    const cfg = { ...engine.DEFAULT_CONFIG };
    const samples: S[] = [];
    let t = 0;
    for (; t < 3000; t += 150) samples.push({ ...base(t, 'AAAAAAAAAAA'), time: 587 + t / 1000, playing: true, duration: 600 });
    // an ad 10 s before the end: refreshed at once (no wait in the default config)
    samples.push({ ...base(t, 'AAAAAAAAAAA'), adShowing: true, time: 0.1, playing: true, adDuration: 15 }); t += 150;
    // back without the ad: plays from 590 for 9.6 s, to 599.6
    for (let p = 0; p < 9600; p += 150, t += 150) samples.push({ ...base(t, 'AAAAAAAAAAA'), time: 590 + p / 1000, playing: true, duration: 600 });
    // the ad at the end
    for (let a = 0; a < 600; a += 150, t += 150) samples.push({ ...base(t, 'AAAAAAAAAAA'), adShowing: true, time: a / 1000 + 0.1, playing: true, adDuration: 20 });
    const a = run(cfg, samples);
    expect({ again: a.state.again, kind: a.state.kind }).toMatchObject({ again: false, kind: 'post' });
  });

  it('the viewer clicks another video while an ad is being dodged, and that video opens with an ad of the same length', () => {
    const cfg = { ...engine.DEFAULT_CONFIG, waitChoicesMs: [3000] };
    const samples: S[] = [];
    let t = 0;
    for (; t < 3000; t += 150) samples.push({ ...base(t, 'AAAAAAAAAAA'), time: 50 + t / 1000, playing: true, duration: 600 });
    for (let a = 0; a < 900; a += 150, t += 150) samples.push({ ...base(t, 'AAAAAAAAAAA'), adShowing: true, time: a / 1000 + 0.1, playing: true, adDuration: 15 });
    const startB = t;
    for (let a = 0; a < 14_000; a += 150, t += 150) samples.push({ ...base(t, 'BBBBBBBBBBB'), adShowing: true, time: a / 1000 + 0.1, playing: true, adDuration: 15 });
    const a = run(cfg, samples).log;
    expect(a.map((l) => `${Number(l.split(':')[0]) - startB}:${l.split(':')[1]}`)).toEqual([
      '-900:mute', '-900:announce',
      // the new video's own ad: seen as a new one once the wait of the old one would have run out, and given its full wait
      '3000:restore-audio', '3000:mute', '3000:announce',
      '6000:refresh', '6150:mute', '6150:announce', '9150:refresh', '9300:mute', '9300:announce', '12300:refresh', '12450:mute', '12450:announce',
    ]);
  });
});
