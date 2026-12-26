// @vitest-environment jsdom
// The faults the twenty reviews found and the stable version fixes.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHistory, summarize, type EpisodeRecord } from '../src/core/history';
import { BRITISH_PACK, EDGY_PACK } from '../src/core/roasts';
import { createRunner, GRACE_NO_AD_MS, type PlayerPort } from '../src/core/runner';
import { DEFAULT_CONFIG, type Effect } from '../src/core/state-machine';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountOptions, type PageDeps } from '../src/options/page';
import { mountPopup } from '../src/popup/page';
import { mountWelcome } from '../src/welcome/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`#${id} missing`);
  return node as T;
};
beforeEach(() => void (document.body.innerHTML = '<main id="app"></main>'));

describe('an ad that comes back after a dodge', () => {
  const row = (over: Partial<EpisodeRecord>): EpisodeRecord => ({ at: 1_700_000_000_000, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 12_000, adSeconds: 15, resumeDeltaSec: null, ...over });
  it('is one ad in the summary too, although it returned a moment into the video', () => {
    const s = summarize([row({}), row({ at: 1_700_000_020_000, kind: 'mid', outcome: 'gave-up', reloads: 4, again: true })]);
    expect({ cleared: s.cleared, gaveUp: s.gaveUp, episodes: s.episodes }).toEqual({ cleared: 0, gaveUp: 1, episodes: 1 });
  });
  it('is not joined to an ad after the end of the video', () => {
    const s = summarize([row({ kind: 'post' }), row({ at: 1_700_000_020_000, kind: 'mid', outcome: 'gave-up', again: true })]);
    expect(s.cleared).toBe(1);
  });
});

it('an ad length is kept to a tenth of a second, so nothing can be hidden in its decimals', () => {
  const [row] = parseHistory([{ at: 1_700_000_000_000, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 12_000.123456, adSeconds: 27.182818284, resumeDeltaSec: -0.31415926, waitMs: 3000.123456, backMs: 9000.123456 }]);
  expect(row).toMatchObject({ durationMs: 12_000.1, adSeconds: 27.2, resumeDeltaSec: -0.3, waitMs: 3000.1, backMs: 9000.1 });
});

describe('a refresh whose page never arrives', () => {
  const run = (adEndsAt: number) => {
    const clock = { now: 1000 };
    const page = { ad: false, main: 100, inAd: 0 };
    const effects: Effect[] = [];
    let raw: string | null = null;
    const player: PlayerPort = {
      read: (now) => ({ now, videoId: 'dQw4w9WgXcQ', adShowing: page.ad, time: page.ad ? page.inAd : page.main, seeking: false, playing: true, adDuration: page.ad ? 20 : null, duration: page.ad ? null : 600 }),
      mute: () => {}, restoreAudio: () => {}, play: () => {}, pause: () => {}, seek: () => {}, refresh: () => {},
    };
    const runner = createRunner({ player, store: { load: () => raw, save: (r) => void (raw = r) }, config: { ...DEFAULT_CONFIG, waitChoicesMs: [900] }, rand: () => 0, now: () => clock.now, onEffect: (e) => effects.push(e) });
    for (let ms = 0; ms < 60_000; ms += 150) {
      clock.now += 150;
      page.ad = ms >= 600 && ms < adEndsAt;
      if (page.ad) page.inAd = (ms - 600) / 1000;
      else page.main += 0.15;
      runner.tick();
    }
    return { effects, runner };
  };
  it.each([6000, 25_000])('is never called a dodge: the ad ran out by itself (after %i ms)', (ends) => {
    const { effects, runner } = run(ends);
    const kinds = effects.map((e) => e.type as string);
    expect(kinds).toContain('refresh');
    expect(kinds).not.toContain('cleared');
    expect(kinds).toContain('ad-ended');
    expect(kinds).toContain('restore-audio');
    expect(runner.getState().phase).toBe('idle');
    expect(GRACE_NO_AD_MS).toBe(20_000);
  });
});

it('a second ad on a page that never left gets its own time to be read before the next refresh', () => {
  const clock = { now: 1000 };
  const refreshes: number[] = [];
  let ms = 0;
  let raw: string | null = null;
  // the first ad ends at 25 s, and the next one of the same break starts 0.3 s later
  const showing = (): boolean => ms >= 600 && !(ms >= 25_050 && ms < 25_350);
  const player: PlayerPort = {
    read: (now) => ({ now, videoId: 'dQw4w9WgXcQ', adShowing: showing(), time: showing() ? 2 + ms / 1000 : 100, seeking: false, playing: true, adDuration: showing() ? 90 : null, duration: showing() ? null : ms < 600 ? 600 : 90 }),
    mute: () => {}, restoreAudio: () => {}, play: () => {}, pause: () => {}, seek: () => {}, refresh: () => {},
  };
  const runner = createRunner({ player, store: { load: () => raw, save: (r) => void (raw = r) }, config: { ...DEFAULT_CONFIG, waitChoicesMs: [3000] }, rand: () => 0, now: () => clock.now, onEffect: (e) => { if (e.type === 'refresh') refreshes.push(ms); } });
  for (; ms < 32_000; ms += 150) {
    clock.now += 150;
    runner.tick();
  }
  expect(refreshes).toHaveLength(2);
  expect((refreshes[1] as number) - 25_350).toBeGreaterThanOrEqual(2600);
});

describe('the popup, while the page refreshes', () => {
  const live = (phase: string, reloads: number) => ({ [KEYS.live]: { phase, reloads, at: Date.now() } });
  const open = async () => {
    const store = memoryStore({ [KEYS.stats]: { dodged: 7, refreshes: 15, secondsDodged: 107, longestFight: 3, gaveUp: 0, since: 5 }, ...live('dodging', 0) });
    const stop = await mountPopup(document, { store, openOptions: vi.fn(), openWelcome: vi.fn(), version: '9.9.9', now: () => Date.now() });
    return { store, stop };
  };
  let stop = (): void => {};
  afterEach(() => stop());
  it('never puts the keyboard on the main switch when "Let this one play" goes by itself, and gives it back when the button returns', async () => {
    const o = await open();
    stop = o.stop;
    $('let-this-play').focus();
    await o.store.set(live('awaiting', 1));
    await vi.waitFor(() => expect(document.getElementById('let-this-play')).toBeNull());
    expect(document.activeElement?.id).toBe('status');
    await o.store.set(live('dodging', 1));
    await vi.waitFor(() => expect(document.getElementById('let-this-play')).not.toBeNull());
    expect(document.activeElement?.id).toBe('let-this-play');
  });
  it('does not take a keyboard the viewer has moved elsewhere', async () => {
    const o = await open();
    stop = o.stop;
    $('let-this-play').focus();
    await o.store.set(live('awaiting', 1));
    await vi.waitFor(() => expect(document.getElementById('let-this-play')).toBeNull());
    $('enabled').focus();
    await o.store.set(live('dodging', 1));
    await vi.waitFor(() => expect(document.getElementById('let-this-play')).not.toBeNull());
    expect(document.activeElement?.id).toBe('enabled');
  });
  it('shows "The next ad will play" as a choice, not in the colour of an error', () => {
    const css = readFileSync('src/popup/popup.css', 'utf8');
    const rule = /\.btn\.ghost\.on \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('border-color');
    expect(rule).not.toContain('--accent');
  });
});

describe('the welcome page', () => {
  it('has "Play the demo" under the pretend ad and still in view on a small laptop, and brings the ad into view when it starts', async () => {
    // under it since 2026-12-26 (owner); a low window makes the stage shorter, so the button still shows
    const look = readFileSync('src/welcome/welcome.css', 'utf8');
    expect(look).toMatch(/\.demo-frame > \.btn \{[^}]*order: 1/);
    expect(look).toMatch(/\.stage \{[^}]*height: clamp\(216px, calc\(100vh - 448px\), 400px\)/);
    const seen = vi.fn();
    HTMLElement.prototype.scrollIntoView = seen;
    await mountWelcome(document, { store: memoryStore(), openOptions: vi.fn(), closeTab: vi.fn(), version: '9.9.9' } as unknown as Parameters<typeof mountWelcome>[1]);
    $('demo').click();
    expect(seen.mock.instances).toContain($('movie_player'));
  });
});

describe('Settings', () => {
  const mount = async (initial: Record<string, unknown>, confirm: () => boolean) => {
    const store = memoryStore(initial);
    const canvas = document.createElement('canvas');
    canvas.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true })) as unknown as HTMLCanvasElement['getContext'];
    const deps: PageDeps = { store, download: vi.fn(), copyImage: () => Promise.resolve(), copyText: () => Promise.resolve(), version: '9.9.9', browser: 'T', openUrl: vi.fn(), readFile: () => Promise.resolve('{}'), confirm, makeCanvas: () => canvas };
    await mountOptions(document, deps);
    return store;
  };
  const mine = { ...BRITISH_PACK, name: 'Three evenings' };
  it('asks before another pack replaces your saved one, and "no" keeps it', async () => {
    const confirm = vi.fn(() => false);
    const store = await mount({ [KEYS.customPack]: mine }, confirm);
    $('start-edgy').click();
    $('save-pack').click();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(String((confirm.mock.calls as unknown[][])[0]?.[0])).toContain('"Three evenings"');
    expect(store.data[KEYS.customPack]).toMatchObject({ name: 'Three evenings' });
  });
  it('asks when another Settings tab saved a pack meanwhile', async () => {
    const confirm = vi.fn(() => false);
    const store = await mount({}, confirm);
    $('start-edgy').click();
    await store.set({ [KEYS.customPack]: mine });
    $('save-pack').click();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(store.data[KEYS.customPack]).toMatchObject({ name: 'Three evenings' });
  });
  it('does not ask when you are only changing your own pack, twice over', async () => {
    const confirm = vi.fn(() => false);
    const store = await mount({ [KEYS.customPack]: mine }, confirm);
    for (const name of ['One', 'Two']) {
      $<HTMLInputElement>('pack-name').value = name;
      $('pack-name').dispatchEvent(new Event('input', { bubbles: true }));
      $('save-pack').click();
      await vi.waitFor(() => expect(store.data[KEYS.customPack]).toMatchObject({ name }));
    }
    expect(confirm).not.toHaveBeenCalled();
    expect(EDGY_PACK.name).not.toBe('');
  });
  it('says what not waiting cost, beside the wait', async () => {
    await mount({}, () => true);
    expect(document.body.textContent).toContain('On the few ads we tried, not waiting at all took many more refreshes.');
  });
});

describe('the papers a friend or a stranger reads', () => {
  const chrome = readFileSync('docs/install-chrome.md', 'utf8');
  const firefox = readFileSync('docs/install-firefox.md', 'utf8');
  it('send somebody who already has it to the update steps before the install steps', () => {
    for (const g of [chrome, firefox]) {
      expect(g.indexOf('Already have it?')).toBeGreaterThan(-1);
      expect(g.indexOf('Already have it?')).toBeLessThan(g.indexOf('\nInstall (a few minutes)'));
    }
  });
  it.each([['Chrome', chrome], ['Firefox', firefox]])('%s: say what the report holds, what is left alone, and that a blocker leaves nothing to do', (_n, g) => {
    expect(g).toContain('operating system');
    expect(g).toContain('last ten ads');
    expect(g).toMatch(/sponsored tiles/i);
    expect(g).toMatch(/ad blocker, Brave or YouTube Premium/);
    expect(g).toContain('It refreshes when you scroll back up.');
    expect(g).not.toContain('page scrolled down');
  });
  it('the words quoted from the cover are words the cover shows', () => expect(readFileSync('src/content/overlay.ts', 'utf8') + readFileSync('src/core/cover-reason.ts', 'utf8')).toContain('It refreshes when you scroll back up.'));
});
