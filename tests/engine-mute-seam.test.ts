// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// The runner joined to the real page adapter, for one path: the engine's refresh lands on a page
// that stays blank for longer than it waits, the wait runs out, and the viewer then reloads.

import { beforeEach, describe, expect, it } from 'vitest';
import { createDomPlayerPort, MUTE_KEY } from '../src/content/detector';
import { createRunner } from '../src/core/runner';
import { DEFAULT_CONFIG, freshState, parseState, serializeState } from '../src/core/state-machine';

const RUN_KEY = 'nobody-asked:run:v1';
const ID = 'dQw4w9WgXcQ';

/** A page whose video came back muted, as when YouTube kept our mute as the viewer's choice. */
function page(muted = true): HTMLVideoElement {
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  const video = document.querySelector('video') as HTMLVideoElement;
  let m = muted;
  Object.defineProperties(video, {
    currentTime: { value: 100, writable: true, configurable: true },
    duration: { value: 600, writable: true, configurable: true },
    paused: { value: false, writable: true, configurable: true },
    seeking: { value: false, writable: true, configurable: true },
    muted: { get: () => m, set: (v: boolean) => void (m = v), configurable: true },
  });
  return video;
}

const runStore = {
  load: () => sessionStorage.getItem(RUN_KEY),
  save: (raw: string) => sessionStorage.setItem(RUN_KEY, raw),
};

beforeEach(() => {
  sessionStorage.clear();
  document.body.innerHTML = '';
});

describe('the wait ran out on a blank page, then the viewer reloaded', () => {
  it('the reloaded page gets its sound back, and the note that we muted it is put away', () => {
    const t = Date.now();
    // the engine muted, refreshed, and the new page has had no player for longer than it waits
    sessionStorage.setItem(
      RUN_KEY,
      serializeState({
        ...freshState(ID),
        phase: 'awaiting',
        kind: 'mid',
        reloads: 1,
        episodeStart: t - DEFAULT_CONFIG.awaitTimeoutMs - 2000,
        awaitingSince: t - DEFAULT_CONFIG.awaitTimeoutMs - 1000,
        lastGoodTime: 100,
        resumeTarget: 100,
      }),
    );
    sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: false, at: t - DEFAULT_CONFIG.awaitTimeoutMs - 1000 }));
    let later = 0;
    const blank = createRunner({ player: createDomPlayerPort(window), store: runStore, now: () => Date.now() + later });
    blank.tick();
    later = DEFAULT_CONFIG.awaitTimeoutMs + 1000; // the wait starts on the new page
    blank.tick();
    // the wait is over and idle is saved, but there was no video to un-mute: the note is still there
    expect(parseState(sessionStorage.getItem(RUN_KEY))?.phase).toBe('idle');
    expect(sessionStorage.getItem(MUTE_KEY)).not.toBeNull();

    // F5: a new page script, the same tab storage, and YouTube brings the video back muted
    const video = page(true);
    const reloaded = createRunner({ player: createDomPlayerPort(window), store: runStore });
    reloaded.tick();
    expect(video.muted).toBe(false);
    expect(sessionStorage.getItem(MUTE_KEY)).toBeNull();
  });

  it('a viewer who had muted the tab themselves stays muted', () => {
    sessionStorage.setItem(RUN_KEY, serializeState(freshState(ID)));
    sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: true, at: Date.now() - 40_000 }));
    const video = page(true);
    createRunner({ player: createDomPlayerPort(window), store: runStore }).tick();
    expect(video.muted).toBe(true);
    expect(sessionStorage.getItem(MUTE_KEY)).toBeNull();
  });

  it('a muted tab with no note of ours is not touched', () => {
    sessionStorage.setItem(RUN_KEY, serializeState(freshState(ID)));
    const video = page(true);
    createRunner({ player: createDomPlayerPort(window), store: runStore }).tick();
    expect(video.muted).toBe(true);
  });
});
