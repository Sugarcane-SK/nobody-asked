// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// What the owner met on a second laptop: ads that stayed covered until Skip because
// the page had been scrolled a little, one that got through, and a page that jumped.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDomPlayerPort } from '../src/content/detector';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import { COVER_WORDS, type CoverReason } from '../src/core/cover-reason';
import { outcomeText, parseHistory, type EpisodeRecord } from '../src/core/history';
import { popupView } from '../src/core/popup-model';
import { problemReport } from '../src/core/report';
import { DEFAULT_PACK } from '../src/core/roasts';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { DEFAULT_CONFIG, freshState, letItPlay, step, wakeState, type Config, type Effect, type EpisodeState, type Sample } from '../src/core/state-machine';
import { EMPTY_STATS } from '../src/core/stats';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountPopup } from '../src/popup/page';

const ID = 'dQw4w9WgXcQ';
const cfg: Config = { ...DEFAULT_CONFIG, clearAfterMs: 3000, waitChoicesMs: [3000] };
const sample = (over: Partial<Sample>): Sample => ({
  now: 0, videoId: ID, adShowing: false, time: 0, seeking: false, playing: false, adDuration: null, duration: null, ...over,
});
const go = (s: EpisodeState, over: Partial<Sample>, c = cfg) => step(s, sample(over), c, () => 0);
const types = (r: { effects: Effect[] }): string[] => r.effects.map((e) => e.type);
const ad = (now: number, over: Partial<Sample> = {}): Partial<Sample> => ({ now, adShowing: true, time: (now - 1000) / 1000, playing: true, adDuration: 15, ...over });

describe('an ad covered because the page was scrolled down', () => {
  const covered = (over: Partial<EpisodeState> = {}) => go({ ...freshState(ID), ...over }, ad(2000, { scrolled: true }));

  it('is refreshed after all once the video is back in view, after the usual wait', () => {
    const first = covered();
    expect(first.state).toMatchObject({ phase: 'covering', why: 'scrolled' });
    const back = go(first.state, ad(4000));
    expect(back.state).toMatchObject({ phase: 'dodging', refreshAt: 7000 });
    expect(back.effects).toEqual([{ type: 'mute' }, { type: 'announce', reloads: 0, kind: 'pre' }]);
    expect(types(go(back.state, ad(6900)))).toEqual([]);
    expect(types(go(back.state, ad(7000)))).toEqual(['refresh']);
  });

  it('is covered again when the viewer scrolls away again during that wait', () => {
    const back = go(covered().state, ad(4000));
    const again = go(back.state, ad(5000, { scrolled: true }));
    expect(again.state).toMatchObject({ phase: 'covering', why: 'scrolled' });
    expect(types(go(again.state, ad(9000, { scrolled: true })))).toEqual([]);
  });

  it('keeps the place in the video, what kind of ad it is and what it has cost', () => {
    const mid = go(freshState(ID), { now: 1000, time: 100, playing: true, duration: 213 }).state;
    const hidden = go(mid, ad(2000, { scrolled: true })).state;
    const r = go(go(hidden, ad(4000)).state, ad(7000));
    expect(r.effects).toEqual([{ type: 'refresh', resumeSeconds: 100, reloads: 1 }]);
    expect(r.state).toMatchObject({ kind: 'mid', episodeStart: 2000 });
  });

  it('never goes past the refresh limit that way', () => {
    const tried: EpisodeState = { ...freshState(ID), phase: 'awaiting', reloads: 5, episodeStart: 1000, awaitingSince: 1500 };
    const five = { ...cfg, maxReloads: 5 };
    const hidden = go(tried, ad(2000, { scrolled: true }), five);
    expect(hidden.state).toMatchObject({ phase: 'covering', gaveUp: false });
    const back = go(hidden.state, ad(4000), five);
    expect(types(back)).toEqual(['mute', 'gave-up']);
    expect(back.state).toMatchObject({ phase: 'covering', gaveUp: true });
    expect(types(go(back.state, ad(9000), five))).toEqual([]);
  });

  it('waits while the viewer has paused it', () => {
    const hidden = go(covered().state, ad(3000, { scrolled: true, playing: false, paused: true, time: 1.5 })).state;
    const back = go(hidden, ad(4000, { playing: false, paused: true, time: 1.5 })).state;
    const due = go(back, ad(8000, { playing: false, paused: true, time: 1.5 }));
    expect(types(due)).toEqual(['held']);
    expect(types(go(due.state, ad(8200)))).toEqual(['refresh']);
  });

  it('says that the limit is reached once it is, not that the page is scrolled', () => {
    const one = { ...cfg, maxReloads: 1 };
    let r = go({ ...freshState(ID), streak: { reloads: 1, at: 900 } } as EpisodeState, ad(1000, { scrolled: true }), one);
    expect(r.state.why).toBe('scrolled');
    r = go(r.state, ad(1300), one);
    if (r.state.gaveUp) expect(r.state.why).toBe('limit');
    else throw new Error('did not give up: ' + types(r).join());
  });
  it('stays covered where something else asks for it: the mode, full screen, or switching on during the ad', () => {
    const cover: Config = { ...cfg, cover: true, coverWhy: 'full-screen' };
    // (said again, with the reason it has now: until 0.17.4 the cover went on promising a refresh)
    const now = go(covered().state, ad(4000), cover);
    expect(types(now)).toEqual(['mute', 'announce']);
    expect(now.state).toMatchObject({ phase: 'covering', why: 'full-screen' });
    expect(types(go(now.state, ad(4150), cover))).toEqual([]);
    const full = go(freshState(ID), ad(2000), cover).state;
    expect(full.why).toBe('full-screen');
    expect(types(go(full, ad(4000)))).toEqual([]); // left full screen: seen out as it is, as before
    const woken = wakeState(sample(ad(2000)));
    expect(woken).toMatchObject({ phase: 'covering', why: 'switched-on' });
    expect(types(go(woken, ad(4000)))).toEqual([]);
  });

  it('is left alone once the viewer has let it play', () => {
    const let1 = letItPlay(covered().state);
    expect(types(go(let1.state, ad(4000)))).toEqual([]);
  });
});

// Seen in a real browser, 2026-12-24: an ad that starts in a background tab is stopped by the browser itself a moment after it
// is muted. That was taken for the viewer's own pause, and the ad was never refreshed.
describe('an ad the browser stops as it starts', () => {
  const stopped = { playing: false, paused: true, time: 0.04 };
  it('is refreshed like any other', () => {
    const r = go(go(freshState(ID), ad(2000, { time: 0.04 })).state, ad(2150, stopped));
    expect(types(go(r.state, ad(5000, stopped)))).toEqual(['refresh']);
  });
  it('also when the video itself was still in the player as the marker came on', () => {
    const mid = go(freshState(ID), { now: 1000, time: 100, playing: true, duration: 213 }).state;
    const r = go(go(mid, ad(2000, { time: 100.5, adDuration: 213 })).state, ad(2150, stopped));
    expect(types(go(r.state, ad(5000, stopped)))).toEqual(['refresh']);
  });
  // (found by the independent review)
  it('while the pause of a viewer still counts in an ad just as long as the video', () => {
    const like = { adDuration: 30.4 };
    let r = go(freshState(ID), { now: 500, time: 0, duration: 30 });
    for (const [now, time] of [[1000, 0.2], [2000, 1.2], [3000, 2.2]] as const) r = go(r.state, ad(now, { ...like, time }));
    r = go(r.state, ad(3150, { ...like, playing: false, paused: true, time: 2.3 }));
    expect(types(go(r.state, ad(9000, { ...like, playing: false, paused: true, time: 2.3 })))).not.toContain('refresh');
  });
  it('and one the viewer pauses later still waits for them', () => {
    const r = go(go(freshState(ID), ad(2000, { time: 0.6 })).state, ad(2150, { ...stopped, time: 0.7 }));
    expect(types(go(r.state, ad(5000, { ...stopped, time: 0.7 })))).toEqual(['held']);
  });
});

describe('"scrolled down" means the video is mostly out of view', () => {
  let port: ReturnType<typeof createDomPlayerPort>;
  let y = 0;
  let height = 540;
  let inside = 0; // the player's own box pushed up, with the page itself at the top
  const at = (scroll: number, now: number): boolean | undefined => { y = scroll; return port.read(now).scrolled; };
  beforeEach(() => {
    y = 0; height = 540; inside = 0;
    document.body.innerHTML = '<div id="movie_player"><video></video></div>';
    const player = document.getElementById('movie_player') as HTMLElement;
    // as measured on the real page, 2026-12-24: 68 px from the top, 540 high, in a window 900 high
    player.getBoundingClientRect = () => { const top = 68 - y - inside; return { top, bottom: top + height, height, left: 0, right: 960, width: 960, x: 0, y: top } as DOMRect; };
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
    vi.stubGlobal('innerHeight', 900);
    port = createDomPlayerPort(window);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('a little is not: 130 and 300 pixels keep most of the video in view', () => {
    for (const px of [0, 130, 300]) { at(px, 1000); expect(at(px, 3000), `${px} px`).toBe(false); }
  });
  it('past half of it is, once it has lasted half a second', () => {
    expect(at(500, 1000)).toBe(false);
    expect(at(500, 1400)).toBe(false);
    expect(at(500, 1500)).toBe(true);
    expect(at(0, 1600)).toBe(false); // back at once
    expect(at(500, 1700)).toBe(false); // and it starts again
  });
  it('a video taller than the window counts by what the window can show', () => {
    height = 2000;
    at(200, 1000);
    expect(at(200, 2000)).toBe(false);
    at(1700, 3000);
    expect(at(1700, 4000)).toBe(true);
  });
  it('a player pushed out of its own frame is not a scrolled page: a refresh loses nothing there', () => {
    inside = 400;
    at(0, 1000);
    expect(at(0, 2000)).toBe(false);
  });
  it('a clock that is set back does not hold it up for long', () => {
    at(500, 100_000);
    at(500, 5000);
    expect(at(500, 5500)).toBe(true);
  });
});

describe('the ad marker dropping out between two ads', () => {
  const HALF = 500;
  /** An ad before the video: the video's own length has never been seen. */
  const first = (c = cfg): EpisodeState => go(freshState(ID), ad(2000), c).state;
  const cover: Config = { ...cfg, cover: true, coverWhy: 'mode' };

  for (const [name, c] of [['waiting for a refresh', { ...cfg, waitChoicesMs: [5000] }], ['only covered', cover]] as const) {
    for (const [what, gap] of [['with another length', { duration: 20, playing: true, time: 0.1 }], ['with no length yet', { duration: null, playing: false }]] as const) {
      it(`${name}: the next ad ${what} is not let through`, () => {
        const one = first(c);
        const during = go(one, { now: 3000, ...gap }, c);
        expect(types(during)).toEqual([]);
        expect(during.state.phase).toBe(one.phase);
        const next = go(during.state, ad(3000 + HALF - 50, { time: 0.4, adDuration: 20 }), c);
        expect(types(next)).toEqual([]);
        expect(next.state).toMatchObject({ phase: one.phase, mainDuration: null, lastGoodTime: 0 });
      });
    }
    it(`${name}: when no ad follows it is lifted after half a second`, () => {
      const during = go(first(c), { now: 3000, duration: 213, playing: true, time: 0.1 }, c);
      const over = go(during.state, { now: 3000 + HALF, duration: 213, playing: true, time: 0.6 }, c);
      expect(types(over)).toContain('restore-audio');
      expect(over.state).toMatchObject({ phase: 'idle', mainDuration: 213, lastGoodTime: 0.6 });
    });
  }

  it('no refresh goes out during the gap', () => {
    const one = first();
    const during = go(one, { now: 4900, duration: 20, playing: true, time: 0.1 });
    expect(types(go(during.state, { now: 5100, duration: 20, playing: true, time: 0.3 }))).toEqual([]);
  });
  it('in the middle of a video too, and the video itself is shown at once', () => {
    const mid = go(freshState(ID), { now: 1000, time: 100, playing: true, duration: 213 }, cover).state;
    const one = go(mid, ad(2000), cover).state;
    expect(types(go(one, { now: 3000, duration: null }, cover))).toEqual([]);
    expect(types(go(one, { now: 3000, duration: 213, playing: true, time: 100.1 }, cover))).toEqual(['covered', 'restore-audio']);
  });
});

describe('the cover says why there is no refresh', () => {
  beforeEach(() => void (document.body.innerHTML = '<div id="movie_player" tabindex="-1"><video></video></div>'));
  const make = () => createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay: () => {} });
  const meta = (): string => document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.meta')?.textContent ?? '';

  it('for every reason but the mode the viewer chose', () => {
    const overlay = make();
    for (const [why, words] of Object.entries(COVER_WORDS) as [CoverReason, string][]) {
      overlay.spotted(0, 'pre', true, why);
      expect(meta(), why).toBe(why === 'mode' ? "It's muted and hidden until it's over." : why === 'scrolled' ? 'It refreshes when you scroll back up.' : `It won't refresh ${words}. The ad stays hidden until it ends.`);
      if (why !== 'mode') expect(words.length, why).toBeGreaterThan(5);
    }
  });
  // the words themselves, so that a change to them is a decision; and none so long that it fills a small player
  it('in words that are true of every place they are used', () => {
    expect(COVER_WORDS).toEqual({
      mode: 'in this mode', 'full-screen': 'in full screen', scrolled: 'with the page scrolled down', queue: 'with a queue open', shuffled: 'in a shuffled playlist',
      draft: "while something's half written", 'small-window': 'with picture in picture on', 'other-player': 'outside a video page', live: "while you catch up on a live stream",
      'no-storage': "while it can't keep its place", 'switched-on': 'for an ad that was already playing', limit: 'any more for this one',
    });
    for (const words of Object.values(COVER_WORDS)) expect(words.length).toBeLessThan(36);
  });
  it('and promises nothing of the kind when a refresh is coming', () => {
    const overlay = make();
    overlay.spotted(0, 'pre', false, 'scrolled');
    expect(meta()).toBe("It'll refresh in a moment.");
  });
  it('giving the keyboard back to the player does not move the page', () => {
    const overlay = make();
    overlay.spotted(0, 'mid');
    const player = document.getElementById('movie_player') as HTMLElement;
    const focus = vi.spyOn(player, 'focus');
    document.getElementById(HOST_ID)?.shadowRoot?.querySelector('button')?.focus();
    overlay.hide();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });
});

describe('what counts as something a refresh would lose', () => {
  const wide = (el: Element | null): void => void Object.defineProperty(el, 'offsetWidth', { value: 377, configurable: true });
  let port: ReturnType<typeof createDomPlayerPort>;
  const later = (): void => void vi.advanceTimersByTime(1000); // drafts are looked for once a second
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="movie_player"><video></video></div>';
    window.history.replaceState(null, '', `/watch?v=${ID}&list=PL123`);
    port = createDomPlayerPort(window);
  });
  afterEach(() => { window.history.replaceState(null, '', `/watch?v=${ID}`); vi.useRealTimers(); });

  /** The menu as it is on the real page (read 2026-12-24). The loop button never says it is pressed. */
  const panel = (shuffle: string, buttons = ''): void => {
    document.body.insertAdjacentHTML('beforeend', `<ytd-playlist-panel-renderer><div id="playlist-action-menu"><ytd-menu-renderer>
      <ytd-playlist-loop-button-renderer><button aria-label="Turn off loop"></button></ytd-playlist-loop-button-renderer>${shuffle}${buttons}</ytd-menu-renderer></div></ytd-playlist-panel-renderer>`);
    wide(document.querySelector('ytd-playlist-panel-renderer'));
  };
  const toggle = (label: string, on: boolean): string => `<ytd-toggle-button-renderer><button aria-label="${label}" aria-pressed="${on}"></button></ytd-toggle-button-renderer>`;

  it('a shuffled playlist', () => { panel(toggle('Shuffle playlist', true)); expect(port.wouldLose()).toBe('shuffled'); });
  it('not a playlist with something else switched on', () => { panel(toggle('Shuffle playlist', false), toggle('Save playlist', true)); expect(port.wouldLose()).toBeNull(); });
  it('in another language the button has another name: then any pressed one still counts', () => { panel(toggle('Zufallsmix', true)); expect(port.wouldLose()).toBe('shuffled'); });

  const box = (html: string): HTMLElement => {
    document.body.insertAdjacentHTML('beforeend', html);
    const el = document.body.lastElementChild as HTMLElement;
    const field = el.matches('textarea,[contenteditable]') ? el : (el.querySelector('textarea,[contenteditable]') as HTMLElement);
    wide(field);
    return field;
  };
  it('a comment that has been started', () => {
    (box('<textarea></textarea>') as HTMLTextAreaElement).value = 'nice';
    expect(port.wouldLose()).toBe('draft');
  });
  it('not text in a box nobody can see or write in', () => {
    for (const html of ['<textarea style="visibility:hidden"></textarea>', '<div style="opacity:0"><textarea></textarea></div>', '<textarea readonly></textarea>', '<textarea disabled></textarea>']) {
      (box(html) as HTMLTextAreaElement).value = 'nice';
      later();
      expect(port.wouldLose(), html).toBeNull();
    }
  });
});

describe('the log says why an ad was covered', () => {
  const row = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ at: 1_800_000_000_000, kind: 'pre', outcome: 'covered', reloads: 0, durationMs: 15_000, adSeconds: 15, resumeDeltaSec: null, ...over });

  it('keeps a known reason and drops anything else', () => {
    expect(parseHistory([row({ why: 'scrolled' })])[0]?.why).toBe('scrolled');
    for (const why of ['a video title', 'toString', 7, null, {}]) expect(parseHistory([row({ why })])[0]).not.toHaveProperty('why');
  });
  it('shows it in the table and in a problem report', () => {
    const [e] = parseHistory([row({ why: 'scrolled' })]) as [EpisodeRecord];
    expect(outcomeText(e)).toBe('muted and covered because the page was scrolled down');
    expect(outcomeText({ ...e, why: 'mode' })).toBe('muted and covered');
    const report = (history: EpisodeRecord[]): string => problemReport({ version: '1', browser: 'b', settings: DEFAULT_SETTINGS, history });
    expect(report([e])).toContain('muted and covered because the page was scrolled down.');
    const { why: _why, ...old } = e;
    expect(outcomeText(old)).toBe('muted and covered');
    expect(report([old])).toContain('Before the video, muted and covered. That took');
    expect(report([{ ...e, why: 'mode' }])).toContain('muted and covered, as you chose in Settings.');
  });
});

describe('the popup, in a tab where the page script does not answer', () => {
  const NOBODY = "It's on, but not in this tab. If this is YouTube, refresh the page.";
  const stops: (() => void)[] = [];
  beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = '<main id="app"></main>'; });
  afterEach(() => { while (stops.length > 0) stops.pop()?.(); vi.useRealTimers(); });
  const status = (): string => document.getElementById('status')?.textContent ?? '';
  const open = async (store = memoryStore()): Promise<typeof store> => {
    stops.push(await mountPopup(document, { store, version: '1', openOptions: () => {}, openWelcome: () => {} }));
    return store;
  };

  it('says so, instead of that it is waiting for an ad', async () => {
    await open();
    expect(status()).toBe("It's on, with nothing to dodge.");
    await vi.advanceTimersByTimeAsync(1000);
    expect(status()).toBe(NOBODY);
  });
  it('says nothing of the kind when it does answer, also late', async () => {
    const store = memoryStore();
    let slow = true;
    store.subscribe((key, value) => { if (key === KEYS.ping && value !== 0 && !slow) void store.set({ [KEYS.ping]: 0 }); });
    await open(store);
    await vi.advanceTimersByTimeAsync(1000);
    expect(status()).toBe(NOBODY);
    slow = false; // the tab was still loading
    await vi.advanceTimersByTimeAsync(2500);
    expect(status()).toBe("It's on, with nothing to dodge.");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(status()).toBe("It's on, with nothing to dodge.");
  });
  it('is not said over an ad being dealt with, nor when it is switched off', () => {
    const view = (over: object, live: Parameters<typeof popupView>[2]) => popupView({ ...DEFAULT_SETTINGS, ...over }, EMPTY_STATS, live, false, 1000, false).statusText;
    expect(view({}, { phase: 'covering', reloads: 0, at: 900 })).toBe("There's an ad, muted and covered.");
    expect(view({ enabled: false }, null)).toBe("It's off. Ads play as normal.");
    expect(view({}, null)).toBe(NOBODY);
  });
  // the next three: found by the independent review, 2026-12-24
  it('is not said when the page has just reported on an ad: it was only reloading', async () => {
    const store = memoryStore({ [KEYS.live]: { phase: 'awaiting', reloads: 1, at: Date.now() } });
    await open(store);
    await vi.advanceTimersByTimeAsync(1000); // nobody there: the refresh is under way
    await store.set({ [KEYS.live]: null });
    expect(status()).toBe("It's on, with nothing to dodge.");
    await vi.advanceTimersByTimeAsync(5000);
    expect(status()).toBe("It's on, with nothing to dodge.");
  });
  it('is known as soon as the extension is switched on, when it was off as the popup opened', async () => {
    const store = memoryStore({ [KEYS.settings]: { ...DEFAULT_SETTINGS, enabled: false } });
    await open(store);
    await vi.advanceTimersByTimeAsync(1000);
    await store.set({ [KEYS.settings]: DEFAULT_SETTINGS });
    expect(status()).toBe(NOBODY);
  });
  it('stops asking once it has been answered', async () => {
    const store = memoryStore();
    let asked = 0;
    store.subscribe((key, value) => { if (key === KEYS.ping && value !== 0) { asked += 1; void store.set({ [KEYS.ping]: 0 }); } });
    await open(store);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(asked).toBe(1);
  });
  it('cannot ask when nothing can be saved, and then claims nothing', async () => {
    const store = memoryStore();
    store.set = () => Promise.reject(new Error('full'));
    await open(store);
    await vi.advanceTimersByTimeAsync(3000);
    expect(status()).toBe("It's on, with nothing to dodge.");
  });
});
