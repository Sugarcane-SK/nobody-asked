// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// The seam between the engine's runner and the real page adapter around "we muted this tab".
// Each half had its own test with a stand-in for the other; the bugs sat where they meet.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRunner, MAX_EPISODE_AGE_MS } from '../src/core/runner';
import { freshState, serializeState } from '../src/core/state-machine';
import { createDomPlayerPort, MUTE_FLAG_MAX_AGE_MS, MUTE_KEY } from '../src/content/detector';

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

// Every player port listens on the shared test document; in the extension there is one per page. Take each
// listener off again after its test, so an earlier test's port cannot act on a later test's video.
const listening: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
const realAdd = document.addEventListener.bind(document);
document.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
  listening.push([type, fn, opts]);
  realAdd(type, fn, opts);
}) as typeof document.addEventListener;
afterEach(() => {
  for (const [type, fn, opts] of listening.splice(0)) document.removeEventListener(type, fn, opts);
});

beforeEach(() => {
  sessionStorage.clear();
});

describe('the "we muted this tab" note and the engine\'s leftover rule', () => {
  it('the note outlives the age at which the engine abandons an episode', () => {
    // Equal lifetimes are the bug: the engine says "give the sound back" for an episode whose note
    // has just expired, and nothing is undone.
    expect(MUTE_FLAG_MAX_AGE_MS).toBeGreaterThan(MAX_EPISODE_AGE_MS);
  });

  it('a leftover episode that muted the tab gives the sound back (the laptop slept through the reload)', () => {
    const longAgo = Date.now() - MAX_EPISODE_AGE_MS - 1000;
    sessionStorage.setItem(
      RUN_KEY,
      serializeState({ ...freshState(ID), phase: 'awaiting', kind: 'mid', reloads: 1, episodeStart: longAgo, awaitingSince: longAgo, lastGoodTime: 100 }),
    );
    // written by mute() in the same tick as the refresh, so it is exactly as old as the episode
    sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: false, at: longAgo }));
    const video = page();

    const runner = createRunner({ player: createDomPlayerPort(window), store: runStore });
    runner.tick();
    expect(runner.getState().phase).toBe('idle'); // the episode is discarded, as designed
    expect(video.muted).toBe(false); // the viewer was not muted before we touched it
    expect(sessionStorage.getItem(MUTE_KEY)).toBeNull();
  });

  it('...and still leaves the viewer\'s own mute alone', () => {
    const longAgo = Date.now() - MAX_EPISODE_AGE_MS - 1000;
    sessionStorage.setItem(
      RUN_KEY,
      serializeState({ ...freshState(ID), phase: 'awaiting', kind: 'mid', reloads: 1, episodeStart: longAgo, awaitingSince: longAgo, lastGoodTime: 100 }),
    );
    sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: true, at: longAgo }));
    const video = page();
    createRunner({ player: createDomPlayerPort(window), store: runStore }).tick();
    expect(video.muted).toBe(true);
  });

  it('...and when the page has no video yet, the sound comes back once it has one', () => {
    const longAgo = Date.now() - MAX_EPISODE_AGE_MS - 1000;
    sessionStorage.setItem(
      RUN_KEY,
      serializeState({ ...freshState(ID), phase: 'awaiting', kind: 'mid', reloads: 1, episodeStart: longAgo, awaitingSince: longAgo, lastGoodTime: 100 }),
    );
    sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: false, at: longAgo }));
    document.body.innerHTML = '';
    const runner = createRunner({ player: createDomPlayerPort(window), store: runStore });
    const video = page();
    runner.tick();
    expect(video.muted).toBe(false);
  });
});

describe('settle(): finishing an un-mute that had to wait for the video', () => {
  it('un-mutes once the video exists, without a read', () => {
    sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: false, at: Date.now() }));
    document.body.innerHTML = '';
    const port = createDomPlayerPort(window);
    port.restoreAudio(); // asked before there was a video
    expect(port.settle()).toBe(true); // still waiting
    const video = page();
    expect(port.settle()).toBe(false); // done
    expect(video.muted).toBe(false);
    expect(sessionStorage.getItem(MUTE_KEY)).toBeNull();
  });

  it('does nothing at all unless an un-mute is waiting', () => {
    // a note from the page before, but nobody has asked for the sound back: not settle's business
    sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: false, at: Date.now() }));
    const video = page();
    const port = createDomPlayerPort(window);
    expect(port.settle()).toBe(false);
    expect(video.muted).toBe(true);
    expect(sessionStorage.getItem(MUTE_KEY)).not.toBeNull();
  });

  it('never touches a video the viewer muted', () => {
    const video = page();
    const port = createDomPlayerPort(window);
    expect(port.settle()).toBe(false);
    expect(video.muted).toBe(true);
    port.mute();
    port.restoreAudio(); // done at once: the video is there
    video.muted = true; // the viewer mutes by hand afterwards
    expect(port.settle()).toBe(false);
    expect(video.muted).toBe(true);
  });

  it('is called off by a new mute', () => {
    sessionStorage.setItem(MUTE_KEY, JSON.stringify({ before: false, at: Date.now() }));
    document.body.innerHTML = '';
    const port = createDomPlayerPort(window);
    port.restoreAudio();
    const video = page(false);
    port.mute(); // a new ad on the page that just arrived
    expect(port.settle()).toBe(false);
    expect(video.muted).toBe(true);
  });
});

describe('asking to mute again while an ad is on', () => {
  it('mutes the video again if the page switched the sound back on, without rewriting the note', () => {
    const video = page(false);
    const port = createDomPlayerPort(window);
    const writes = vi.spyOn(Storage.prototype, 'setItem');
    port.mute();
    video.muted = false; // the page, a moment later
    port.mute();
    port.mute();
    expect(video.muted).toBe(true);
    expect(writes.mock.calls.filter(([key]) => key === MUTE_KEY)).toHaveLength(1);
    writes.mockRestore();
  });

  it('still remembers the viewer\'s own choice from before the first mute', () => {
    const video = page(true); // the viewer had it muted
    const port = createDomPlayerPort(window);
    port.mute();
    video.muted = false;
    port.mute();
    port.restoreAudio();
    expect(video.muted).toBe(true);
  });
});

describe('YouTube switching the sound back on while an ad is held muted', () => {
  const unmute = (video: HTMLVideoElement): void => {
    video.muted = false;
    video.dispatchEvent(new Event('volumechange'));
  };
  /** A page with an ad on screen, as YouTube marks it. */
  const adPage = (muted = false): HTMLVideoElement => {
    const video = page(muted);
    document.getElementById('movie_player')?.classList.add('ad-showing');
    return video;
  };

  it('is undone at once, without waiting for the next check', () => {
    const video = adPage();
    const port = createDomPlayerPort(window);
    port.mute();
    unmute(video);
    expect(video.muted).toBe(true);
  });

  it('is left alone before an ad is muted, and after the sound was given back', () => {
    const video = adPage();
    const port = createDomPlayerPort(window);
    unmute(video);
    expect(video.muted).toBe(false);
    port.mute();
    port.restoreAudio();
    unmute(video);
    expect(video.muted).toBe(false);
  });

  it('ends with the ad, even if nothing gave the sound back (a refresh that did not navigate)', () => {
    const video = adPage();
    const port = createDomPlayerPort(window);
    port.mute();
    document.getElementById('movie_player')?.classList.remove('ad-showing'); // the ad is over, restoreAudio never ran
    unmute(video); // the viewer wants to hear their video
    expect(video.muted).toBe(false);
  });

  it('gives up after 20 times in a row, so a page that keeps fighting back cannot start a loop', () => {
    const video = adPage();
    const port = createDomPlayerPort(window);
    port.mute();
    for (let i = 0; i < 20; i++) {
      unmute(video);
      expect(video.muted, `time ${i + 1}`).toBe(true);
    }
    unmute(video);
    expect(video.muted).toBe(false);
  });

  it('is allowed another 20 at the next check, so it cannot go dead for a long ad', () => {
    const video = adPage();
    const port = createDomPlayerPort(window);
    port.mute();
    for (let i = 0; i < 25; i++) unmute(video);
    expect(video.muted).toBe(false);
    port.mute(); // the check every 150 ms during an ad
    unmute(video);
    expect(video.muted).toBe(true);
  });

  it('ignores a video that is not the player\'s', () => {
    adPage();
    const port = createDomPlayerPort(window);
    port.mute();
    const other = document.createElement('video');
    document.body.append(other);
    other.dispatchEvent(new Event('volumechange'));
    expect(other.muted).toBe(false);
  });
});
