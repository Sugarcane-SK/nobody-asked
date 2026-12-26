// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=60s"}
//
// What a refresh would take from the viewer (measured on a real page, 2026-12-20: speed and volume survive one; loop, the
// queue and picture-in-picture do not), and the players that are not the one on a watch page.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDomPlayerPort, findPlayer } from '../src/content/detector';

const wide = (el: Element | null, width = 600): void => void Object.defineProperty(el, 'offsetWidth', { value: width, configurable: true });
const page = (html: string): void => void (document.body.innerHTML = html);
const video = (): HTMLVideoElement => document.querySelector('video') as HTMLVideoElement;
const set = (over: Record<string, unknown>): void => { for (const [k, value] of Object.entries(over)) Object.defineProperty(video(), k, { value, writable: true, configurable: true }); };
/** jsdom cannot load a page: the two ways of doing it are stood in for. */
const portAt = (href: string) => {
  const location = { href, replace: vi.fn(), reload: vi.fn() };
  const win = new Proxy(window, { get: (t, k) => (k === 'location' ? location : typeof Reflect.get(t, k) === 'function' && k !== 'Event' ? (Reflect.get(t, k) as () => unknown).bind(t) : Reflect.get(t, k)) });
  return { port: createDomPlayerPort(win as unknown as Window), location };
};
const WATCH = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

beforeEach(() => { sessionStorage.clear(); page('<div id="movie_player"><video></video></div>'); set({ duration: 213, currentTime: 100 }); });
afterEach(() => vi.restoreAllMocks());

describe('loop', () => {
  const reload = (href = WATCH) => { page('<div id="movie_player"><video></video></div>'); set({ duration: 213, currentTime: 100 }); return portAt(href).port; };
  it('is on again after our refresh, once the video itself is back', () => {
    const { port } = portAt(WATCH);
    video().loop = true;
    port.read(1);
    port.refresh(100);
    const next = reload();
    document.getElementById('movie_player')?.classList.add('ad-showing');
    next.read(2);
    expect(video().loop).toBe(false); // not on the ad
    document.getElementById('movie_player')?.classList.remove('ad-showing');
    next.read(3);
    expect(video().loop).toBe(true);
    video().loop = false; // and then it is the viewer's again
    next.read(4);
    expect(video().loop).toBe(false);
  });
  it('is carried through several refreshes in a row', () => {
    const { port } = portAt(WATCH);
    video().loop = true;
    port.read(1);
    port.refresh(100);
    const second = reload();
    document.getElementById('movie_player')?.classList.add('ad-showing');
    second.read(2);
    second.refresh(100);
    const third = reload();
    third.read(3);
    expect(video().loop).toBe(true);
  });
  it('is never put on another video, nor where it was off', () => {
    const { port } = portAt(WATCH);
    video().loop = true;
    port.read(1);
    port.refresh(100);
    reload('https://www.youtube.com/watch?v=aqz-KE-bpKQ').read(2);
    expect(video().loop).toBe(false);
    sessionStorage.clear();
    const off = reload();
    off.read(3);
    off.refresh(100);
    reload().read(4);
    expect(video().loop).toBe(false);
  });
});

describe('what cannot be given back is not risked', () => {
  it('a queue: the list would be gone', () => {
    const { port } = portAt(WATCH);
    expect(port.wouldLose()).toBeNull();
    document.body.insertAdjacentHTML('beforeend', '<ytd-playlist-panel-renderer></ytd-playlist-panel-renderer>');
    expect(port.wouldLose()).toBeNull(); // there, but not shown
    wide(document.querySelector('ytd-playlist-panel-renderer'));
    expect(port.wouldLose()).toBe('queue');
    expect(portAt(`${WATCH}&list=PL123`).port.wouldLose()).toBeNull(); // a playlist is in the address and survives
  });
  it('picture-in-picture: the small window would close', () => {
    const { port } = portAt(WATCH);
    Object.defineProperty(document, 'pictureInPictureElement', { value: video(), configurable: true });
    expect(port.wouldLose()).toBe('small-window');
    Object.defineProperty(document, 'pictureInPictureElement', { value: null, configurable: true });
    expect(port.wouldLose()).toBeNull();
  });
});

describe('the page is ready', () => {
  it('once the watch page names its video', () => {
    const { port } = portAt(WATCH);
    expect(port.read(1).ready).toBe(false);
    document.body.insertAdjacentHTML('beforeend', '<ytd-watch-flexy video-id="dQw4w9WgXcQ"></ytd-watch-flexy>');
    expect(port.read(2).ready).toBe(true);
  });
});

describe('the other players', () => {
  const both = (id: string): void => page(`<div id="movie_player"><video></video></div><div id="${id}"><video></video></div>`);
  it('a channel\'s own video and Shorts are found where the main player is not in use', () => {
    for (const [id, href] of [['c4-player', 'https://www.youtube.com/@Google'], ['shorts-player', 'https://www.youtube.com/shorts/abcdefghijk']] as const) {
      both(id);
      wide(document.getElementById(id));
      expect(findPlayer(document)?.id).toBe(id);
      const { port } = portAt(href);
      const el = document.getElementById(id) as HTMLElement;
      expect(port.read(1)).toMatchObject({ adShowing: false });
      el.classList.add('ad-showing');
      expect(port.read(2)).toMatchObject({ adShowing: true });
      expect(port.read(2).videoId).not.toBeNull();
      port.mute();
      expect((el.querySelector('video') as HTMLVideoElement).muted).toBe(true);
      expect(video().muted).toBe(false); // the idle one
    }
  });
  it('the miniplayer comes first, and a watch page never looks further', () => {
    both('c4-player');
    wide(document.getElementById('c4-player'));
    wide(document.getElementById('movie_player'));
    expect(findPlayer(document)?.id).toBe('movie_player');
    page('<div id="movie_player"><video></video></div>');
    expect(findPlayer(document)?.id).toBe('movie_player');
  });
});

describe('the address after a dodge', () => {
  it('follows the video, so a reload by hand comes back to where it was', () => {
    history.replaceState({ kept: 1 }, '', '/watch?v=dQw4w9WgXcQ&t=60s&list=PL1');
    const port = createDomPlayerPort(window);
    port.renewAddress(119);
    expect(location.search).toContain('t=60s'); // once a minute: each change can leave a row in the browser's history
    port.renewAddress(120.7);
    expect(location.search).toBe('?v=dQw4w9WgXcQ&t=120s&list=PL1');
    expect(history.state).toEqual({ kept: 1 });
    port.renewAddress(0);
    expect(location.search).toBe('?v=dQw4w9WgXcQ&list=PL1');
  });
  it('does not wait a minute when the video starts over or the viewer goes back', () => {
    history.replaceState(null, '', '/watch?v=dQw4w9WgXcQ&t=45s');
    const port = createDomPlayerPort(window);
    port.renewAddress(0); // the last seconds of a short video: a reload starts it again
    expect(location.search).toBe('?v=dQw4w9WgXcQ');
    port.renewAddress(300);
    port.renewAddress(296); // (a few seconds are not worth a row)
    expect(location.search).toContain('t=300s');
    port.renewAddress(250);
    expect(location.search).toContain('t=250s');
  });
});
