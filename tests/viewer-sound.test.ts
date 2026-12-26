// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// The viewer's own sound, words and keys, around an ad (found by the hunt of 2026-12-20).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDomPlayerPort, MUTE_KEY } from '../src/content/detector';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import { DEFAULT_PACK } from '../src/core/roasts';

const video = (): HTMLVideoElement => document.querySelector('video') as HTMLVideoElement;
const ad = (on: boolean): void => void document.getElementById('movie_player')?.classList.toggle('ad-showing', on);
const wide = (el: Element | null): void => void Object.defineProperty(el, 'offsetWidth', { value: 300, configurable: true });
/** What YouTube writes when the viewer mutes or un-mutes (copied from a real page, 2026-12-20). */
const youtubeNotes = (muted: boolean, creation = Date.now()): void => sessionStorage.setItem('yt-player-volume', JSON.stringify({ data: JSON.stringify({ volume: 100, muted }), creation }));

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  document.body.innerHTML = '<div id="movie_player" tabindex="-1"><video></video></div>';
});
afterEach(() => vi.useRealTimers());

describe('sound', () => {
  it('a viewer who mutes during an ad stays muted after it', () => {
    const port = createDomPlayerPort(window);
    port.mute();
    vi.advanceTimersByTime(3000);
    youtubeNotes(true);
    port.restoreAudio();
    expect(video().muted).toBe(true);
  });
  it('one who un-mutes during it hears the video, also when a refresh came in between', () => {
    video().muted = true;
    const port = createDomPlayerPort(window);
    port.mute();
    vi.advanceTimersByTime(3000);
    youtubeNotes(false);
    vi.advanceTimersByTime(3000);
    createDomPlayerPort(window).restoreAudio(); // the next page
    expect(video().muted).toBe(false);
  });
  it('an older note says nothing: the sound comes back as it was', () => {
    youtubeNotes(true, Date.now() - 60_000);
    const port = createDomPlayerPort(window);
    port.mute();
    port.restoreAudio();
    expect(video().muted).toBe(false);
  });
  it('a note that makes no sense is ignored', () => {
    const port = createDomPlayerPort(window);
    port.mute();
    for (const bad of ['{', 'null', '3', '{"data":"{","creation":9e15}', '{"data":"null","creation":9e15}', '{"data":"{\\"muted\\":1}","creation":9e15}']) {
      sessionStorage.setItem('yt-player-volume', bad);
      port.mute();
      expect(() => port.restoreAudio()).not.toThrow();
      expect(video().muted).toBe(false);
    }
  });
  it('our own note does not grow too old during a very long ad', () => {
    const port = createDomPlayerPort(window);
    port.mute();
    for (let i = 0; i < 130; i++) { vi.advanceTimersByTime(60_000); port.mute(); } // over two hours
    const note = JSON.parse(sessionStorage.getItem(MUTE_KEY) ?? '{}') as { at: number; since: number };
    expect(Date.now() - note.at).toBeLessThan(180_000);
    expect(Date.now() - note.since).toBeGreaterThan(7_000_000);
    createDomPlayerPort(window).restoreAudio();
    expect(video().muted).toBe(false);
  });
});

describe('a half-written comment', () => {
  const box = (html: string): HTMLElement => {
    document.body.insertAdjacentHTML('beforeend', html);
    const el = document.body.lastElementChild as HTMLElement;
    wide(el);
    return el;
  };
  it('is never refreshed away, however long ago it was typed and wherever the cursor is', () => {
    const port = createDomPlayerPort(window);
    const el = box('<div contenteditable="true"></div>');
    expect(port.wouldLose()).toBeNull(); // empty
    el.textContent = 'great point at 12:';
    vi.advanceTimersByTime(600_000);
    expect(port.wouldLose()).toBe('draft');
    Object.defineProperty(el, 'offsetWidth', { value: 0, configurable: true }); // cancelled: YouTube hides the box
    vi.advanceTimersByTime(1000); // the page is searched once a second
    expect(port.wouldLose()).toBeNull();
  });
  it('what is typed in the search box holds a refresh up only while it is being typed, as before', () => {
    const port = createDomPlayerPort(window);
    (box('<input type="text">') as HTMLInputElement).value = 'cats';
    expect(port.wouldLose()).toBeNull();
  });
});

describe('the cover', () => {
  const make = () => createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay: () => {} });
  it('gives the keyboard back to the player once its button is gone', () => {
    const overlay = make();
    overlay.spotted(0, 'mid');
    const root = document.getElementById(HOST_ID)?.shadowRoot;
    const button = root?.querySelector('button') as HTMLButtonElement;
    button.focus();
    expect(root?.activeElement).toBe(button);
    button.click();
    expect(root?.activeElement).toBeNull();
    expect(document.activeElement?.id).toBe('movie_player');
  });
  it('replaces one left behind by an earlier version of the script, which nobody could lift', () => {
    document.getElementById('movie_player')?.insertAdjacentHTML('beforeend', `<div id="${HOST_ID}" data-old></div>`);
    make().spotted(0, 'mid');
    expect(document.querySelectorAll(`#${HOST_ID}`)).toHaveLength(1);
    expect(document.querySelector('[data-old]')).toBeNull();
  });
  it('reads out its button too, and says when a paused ad is holding things up', () => {
    const overlay = make();
    overlay.spotted(0, 'mid');
    const card = document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.card');
    vi.advanceTimersByTime(200);
    expect(document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.voice')?.textContent).toContain('There\'s a "Let this one play" button if you want it.');
    overlay.held(true);
    expect(card?.textContent).toContain("It's paused, so it waits. Press K to start it.");
  });
  it('covers the player that is in use', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="c4-player"><video></video></div>');
    wide(document.getElementById('c4-player'));
    make().spotted(0, 'mid', true);
    expect(document.getElementById(HOST_ID)?.parentElement?.id).toBe('c4-player');
    ad(false);
  });
});
