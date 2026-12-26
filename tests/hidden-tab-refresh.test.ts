// What the engine does with an ad on a page that our own refresh loaded in a tab nobody is looking at.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, freshState, step, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';

const A = 'dQw4w9WgXcQ';
const cfg = { ...DEFAULT_CONFIG, waitChoicesMs: [3000] };
const go = (s: EpisodeState, over: Partial<Sample>) =>
  step(s, { now: 0, videoId: A, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ready: true, ...over }, cfg, () => 0);

describe('an ad waiting, unstarted, in a tab nobody has opened, after one of our own refreshes', () => {
  it('is not refreshed again and again until the limit is used up', () => {
    // watching at 5:00, an ad shows, the wait runs out, the refresh goes
    let r = go(freshState(A), { now: 1000, time: 300, playing: true, duration: 600 });
    r = go(r.state, { now: 2000, adShowing: true, time: 0.1, adDuration: 15, playing: true });
    r = go(r.state, { now: 5100, adShowing: true, time: 3, adDuration: 15, playing: true });
    expect(r.effects.map((e) => e.type)).toContain('refresh');
    expect(r.state.phase).toBe('awaiting');
    // the viewer has gone to another tab: the new page shows the ad marker but loads no video (asleep)
    const seen: Effect[] = [];
    for (let now = 6000; now < 126_000; now += 150) {
      r = go(r.state, { now, adShowing: true, asleep: true });
      seen.push(...r.effects);
      // a refresh puts the engine back to 'awaiting', as the new page would find it
    }
    const refreshes = seen.filter((e) => e.type === 'refresh').length;
    const gaveUp = seen.filter((e) => e.type === 'gave-up').length;
    expect({ refreshes, gaveUp }).toEqual({ refreshes: 0, gaveUp: 0 });
  });
});
