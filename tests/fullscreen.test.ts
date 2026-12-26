// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// In the player's full screen an ad is covered, not refreshed (a reload would throw the viewer out of
// full screen), and the cover leaves YouTube's Skip button reachable.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openingPath } from '../src/content/overlay';
import { roundingOf } from '../src/content/detector';
import { DEFAULT_SETTINGS, parseSettings } from '../src/core/settings';
import { KEYS } from '../src/core/storage';

type Changes = Record<string, { newValue?: unknown }>;

function stubChrome(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const listeners = new Set<(changes: Changes, area: string) => void>();
  const set = (items: Record<string, unknown>): Promise<void> => {
    const changes: Changes = {};
    for (const [k, v] of Object.entries(items)) {
      data[k] = v;
      changes[k] = { newValue: v };
    }
    for (const l of listeners) l(changes, 'local');
    return Promise.resolve();
  };
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: (keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))), set },
      onChanged: {
        addListener: (f: (c: Changes, a: string) => void) => listeners.add(f),
        removeListener: (f: (c: Changes, a: string) => void) => listeners.delete(f),
      },
    },
  });
  return { data, set };
}

let video: HTMLVideoElement;
let player: HTMLElement;
let fullScreen: Element | null = null;

function buildPage(): void {
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  player = document.getElementById('movie_player') as HTMLElement;
  video = player.querySelector('video') as HTMLVideoElement;
  let muted = false;
  Object.defineProperties(video, {
    currentTime: { value: 100, writable: true, configurable: true },
    duration: { value: 600, writable: true, configurable: true },
    paused: { value: false, writable: true, configurable: true },
    seeking: { value: false, writable: true, configurable: true },
    muted: { get: () => muted, set: (v: boolean) => void (muted = v), configurable: true },
  });
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullScreen });
}

const box = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

/** YouTube's Skip button, bottom right of the player. */
function addSkipButton(className = 'ytp-skip-ad-button'): HTMLElement {
  player.getBoundingClientRect = () => box(10, 20, 1280, 720);
  const button = document.createElement('button');
  button.className = className;
  button.style.borderRadius = '999px'; // YouTube's Skip button is a pill
  button.getBoundingClientRect = () => box(1130, 640, 130, 40);
  player.append(button);
  return button;
}

async function load(): Promise<void> {
  delete (window as Window & { __nobodyAsked?: boolean }).__nobodyAsked;
  sessionStorage.clear();
  vi.resetModules();
  await import('../src/content/index');
  await vi.advanceTimersByTimeAsync(400);
}

const ad = (on: boolean): void => void player.classList.toggle('ad-showing', on);
const phase = (): string => (JSON.parse(sessionStorage.getItem('nobody-asked:run:v1') ?? '{}') as { phase?: string }).phase ?? 'none';
const wrap = (): HTMLElement => document.getElementById('nobody-asked-overlay')!.shadowRoot!.querySelector('.wrap') as HTMLElement;
const meta = (): string => document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.meta')?.textContent ?? '';
const tick = (ms = 300): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0); // the wait before a refresh is drawn at random: 0 is "no wait"
  fullScreen = null;
  buildPage();
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  ad(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the "In full screen" setting', () => {
  it('stays in full screen by default, including for settings saved before it existed', () => {
    expect(DEFAULT_SETTINGS.inFullScreen).toBe('cover');
    expect(parseSettings({ enabled: true }).inFullScreen).toBe('cover');
    expect(parseSettings({ inFullScreen: 'refresh' }).inFullScreen).toBe('refresh');
    expect(parseSettings({ inFullScreen: 'nonsense' }).inFullScreen).toBe('cover');
  });
});

describe('an ad while the player is in full screen', () => {
  it('is muted and covered, never refreshed, and the cover says why', async () => {
    stubChrome();
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    expect(video.muted).toBe(true);
    expect(phase()).toBe('covering');
    expect(wrap().className).toContain('cover on');
    expect(meta()).toBe("It won't refresh in full screen. The ad stays hidden until it ends.");
  });

  it('is refreshed as usual when not in full screen', async () => {
    stubChrome({ [KEYS.settings]: { ...DEFAULT_SETTINGS, refreshWait: 0 } });
    await load();
    ad(true);
    await tick();
    expect(phase()).toBe('awaiting');
  });

  it('is refreshed in full screen when the viewer chose "Refresh anyway"', async () => {
    stubChrome({ [KEYS.settings]: { ...DEFAULT_SETTINGS, inFullScreen: 'refresh', refreshWait: 0 } });
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    expect(phase()).toBe('awaiting');
  });

  it('is not suddenly refreshed when the viewer leaves full screen half way through it', async () => {
    stubChrome();
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    fullScreen = null;
    await tick(2000);
    expect(phase()).toBe('covering');
    ad(false);
    await tick(2000);
    expect(video.muted).toBe(false);
    expect(wrap().className).not.toContain(' on');
  });
});

describe('the Skip button stays reachable', () => {
  it('cuts the cover open around it, and closes it again when the ad ends', async () => {
    stubChrome();
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    expect(wrap().dataset['opening']).toBeUndefined();
    addSkipButton(); // YouTube shows it a few seconds into the ad
    await tick();
    // relative to the player: 1130-10, 640-20
    expect(wrap().dataset['opening']).toBe('1120,620,130,40');
    // the hole hugs the button, rounded as it is (its own border-radius, here a pill), with no margin for the ad to show in
    expect(wrap().dataset['shape']).toContain('M1140 620H1230A20 20 0 0 1 1250 640');
    expect(wrap().style.getPropertyValue('clip-path')).toMatch(/^path\(evenodd/);
    ad(false);
    await tick(2000);
    expect(wrap().dataset['opening']).toBeUndefined();
    expect(wrap().style.getPropertyValue('clip-path')).toBe('');
  });

  it.each(['ytp-ad-skip-button-modern', 'ytp-ad-skip-button'])('knows the button called %s too', async (name) => {
    stubChrome({ [KEYS.settings]: { ...DEFAULT_SETTINGS, mode: 'cover' } });
    await load();
    ad(true);
    await tick();
    addSkipButton(name);
    await tick();
    expect(wrap().dataset['opening']).toBe('1120,620,130,40');
  });

  it('leaves the cover whole while the button is hidden', async () => {
    stubChrome();
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    addSkipButton().style.visibility = 'hidden';
    await tick();
    expect(wrap().dataset['opening']).toBeUndefined();
  });

  it.each([
    ['is see-through', (b: HTMLElement) => void (b.style.opacity = '0')],
    ['sits in a see-through box', (b: HTMLElement) => {
      const box = document.createElement('div');
      box.style.opacity = '0';
      b.replaceWith(box);
      box.append(b);
    }],
  ])('leaves the cover whole while the button %s', async (_why, hideIt) => {
    stubChrome();
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    hideIt(addSkipButton());
    await tick();
    expect(wrap().dataset['opening']).toBeUndefined();
  });

  it('closes the opening when the viewer presses "Let this one play"', async () => {
    stubChrome();
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    addSkipButton();
    await tick();
    document.getElementById('nobody-asked-overlay')!.shadowRoot!.querySelector('button')!.click();
    await tick();
    expect(wrap().dataset['opening']).toBeUndefined();
    expect(wrap().className).not.toContain(' on');
  });

  // the page decides what carries the Skip class, so a box that is not button-shaped must not open the cover
  it.each([
    ['as wide as the player', box(10, 640, 1280, 40)],
    ['as tall as half the player', box(1130, 380, 130, 360)],
    ['in the top half', box(1130, 100, 130, 40)],
    ['partly outside the player', box(1230, 640, 130, 40)],
  ])('leaves the cover whole for a button %s', async (_why, at) => {
    stubChrome();
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    addSkipButton().getBoundingClientRect = () => at;
    await tick();
    expect(wrap().dataset['opening']).toBeUndefined();
  });

  it('still opens for a long-worded button on a very small player', async () => {
    stubChrome({ [KEYS.settings]: { ...DEFAULT_SETTINGS, mode: 'cover' } });
    await load();
    ad(true);
    await tick();
    const button = addSkipButton();
    player.getBoundingClientRect = () => box(0, 0, 300, 170);
    button.getBoundingClientRect = () => box(130, 120, 165, 34);
    await tick();
    expect(wrap().dataset['opening']).toBe('130,120,165,34');
  });

  it("draws the opening as a hole in the cover in the button's own shape: no square corners for the ad to show in", () => {
    expect(openingPath({ left: 1120, top: 620, width: 130, height: 40, radius: 20, frameWidth: 1280, frameHeight: 720 })).toBe(
      'path(evenodd, "M0 0H1280V720H0Z M1140 620H1230A20 20 0 0 1 1250 640V640A20 20 0 0 1 1230 660H1140A20 20 0 0 1 1120 640V640A20 20 0 0 1 1140 620Z")',
    );
    // a square button gets a square hole, and no rounding can be more than half the button
    expect(openingPath({ left: 0, top: 0, width: 10, height: 4, radius: 0, frameWidth: 50, frameHeight: 20 })).toContain('M0 0H10A0 0 0 0 1 10 0V4');
    expect(openingPath({ left: 0, top: 0, width: 10, height: 4, radius: 99, frameWidth: 50, frameHeight: 20 })).toContain('M2 0H8A2 2 0 0 1 10 2');
  });

  it('makes sense of any rounding the page gives', () => {
    for (const [style, r] of [['18px', 18], ['50%', 20], ['25%', 10], ['999px', 20], ['', 0], ['nonsense', 0], ['-4px', 0], ['NaNpx', 0], ['12.5px', 12.5]] as const) expect(roundingOf(style, 130, 40)).toBe(r);
  });

  it.each([['18px', 18], ['50%', 20], ['999px', 20], ['0px', 0]])('reads the button\'s rounding from its style (%s)', async (radius, expected) => {
    stubChrome();
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    addSkipButton().style.borderRadius = radius;
    await tick();
    expect(wrap().dataset['shape']).toContain(`M${1120 + expected} 620`);
  });
});

describe('entering full screen while a refresh is being checked', () => {
  it('covers the ad that came back instead of refreshing again', async () => {
    stubChrome({ [KEYS.settings]: { ...DEFAULT_SETTINGS, refreshWait: 0 } });
    await load();
    ad(true);
    await tick();
    expect(phase()).toBe('awaiting');
    fullScreen = player;
    await tick(61_000); // past the pause that follows a refresh
    expect(phase()).toBe('covering');
    expect(video.muted).toBe(true);
  });
});

describe('where tab storage is blocked', () => {
  it('still covers the next ad after "Let this one play" and a trip out of full screen', async () => {
    stubChrome();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    document.getElementById('nobody-asked-overlay')!.shadowRoot!.querySelector('button')!.click();
    fullScreen = null;
    await tick();
    ad(false);
    await tick(3000);
    // the next ad is already on screen when the viewer goes back into full screen
    ad(true);
    fullScreen = player;
    await tick();
    expect(video.muted).toBe(true);
    expect(wrap().className).toContain('cover on');
  });

  it('does not leave the tab muted when full screen is left during a covered ad', async () => {
    stubChrome();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await load();
    fullScreen = player;
    ad(true);
    await tick();
    expect(video.muted).toBe(true);
    fullScreen = null;
    await tick();
    ad(false);
    await tick(3000);
    expect(video.muted).toBe(false);
  });
});
