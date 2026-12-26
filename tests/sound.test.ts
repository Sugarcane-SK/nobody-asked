import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playDodgeSound } from '../src/content/sound';

function fakeAudio() {
  const started: number[] = [];
  const freqs: number[] = [];
  const close = vi.fn(() => Promise.resolve());
  class FakeCtx {
    currentTime = 10;
    destination = {};
    createOscillator() {
      const osc = {
        type: '',
        frequency: { value: 0 },
        connect: vi.fn(),
        start: (t: number) => started.push(t),
        stop: vi.fn(),
      };
      return new Proxy(osc, {
        set(target, prop, value) {
          if (prop === 'frequency') return true;
          (target as Record<string | symbol, unknown>)[prop] = value;
          return true;
        },
        get(target, prop) {
          if (prop === 'frequency') {
            return new Proxy(target.frequency, {
              set(f, p, v) {
                if (p === 'value') freqs.push(v as number);
                (f as Record<string | symbol, unknown>)[p] = v;
                return true;
              },
            });
          }
          return (target as Record<string | symbol, unknown>)[prop];
        },
      });
    }
    createGain() {
      return {
        gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
      };
    }
    resume = vi.fn(() => Promise.resolve());
    close = close;
  }
  return { Ctor: FakeCtx as unknown as new () => AudioContext, started, freqs, close };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('playDodgeSound', () => {
  it('plays two rising notes and then releases the audio context', () => {
    const { Ctor, started, freqs, close } = fakeAudio();
    playDodgeSound(Ctor);
    expect(freqs).toEqual([660, 880]);
    expect(started).toEqual([10, 10.09]);
    vi.advanceTimersByTime(700);
    expect(close).toHaveBeenCalled();
  });

  it('stays silent when audio is unavailable', () => {
    expect(() => playDodgeSound(undefined)).not.toThrow();
  });

  it('swallows errors from a blocked or broken audio context', () => {
    class Boom {
      constructor() {
        throw new Error('blocked');
      }
    }
    expect(() => playDodgeSound(Boom as unknown as new () => AudioContext)).not.toThrow();
  });
});
