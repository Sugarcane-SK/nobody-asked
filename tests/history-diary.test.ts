// @vitest-environment jsdom
// The dodge history as a diary (owner, 2026-12-25): a sentence for
// each ad, under its day. Every fact of the old table is still there; what was not measured is left out, not shown as a dash.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COVER_WORDS, type CoverReason } from '../src/core/cover-reason';
import { OUTCOME_LABELS, parseHistory, type EpisodeRecord } from '../src/core/history';
import { memoryStore, KEYS } from '../src/core/storage';
import { adWords, dayWords, timeWords } from '../src/options/history-words';
import { mountOptions, type PageDeps } from '../src/options/page';

const ad = (over: Partial<EpisodeRecord> = {}): EpisodeRecord => ({ at: 0, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 20_000, adSeconds: 15, resumeDeltaSec: null, ...over });

describe('what is said about one ad', () => {
  it.each<[string, Partial<EpisodeRecord>, string, string]>([
    ['dodged', {}, 'Gone after one refresh.', 'A 15-second ad before the video. It took 20 seconds.'],
    ['more refreshes, at the end', { reloads: 6, kind: 'post', adSeconds: 25, durationMs: 78_000 }, 'Gone after six refreshes.', 'A 25-second ad at the end. It took a minute and 18 seconds.'],
    ['the same ad again', { again: true, reloads: 5, kind: 'mid' }, 'The same ad came back. Gone after five refreshes.', 'A 15-second ad during the video. It took 20 seconds.'],
    ['covered, with a reason', { outcome: 'covered', reloads: 0, why: 'full-screen' }, 'Covered, because you were in full screen.', 'A 15-second ad before the video. It was hidden for 20 seconds.'],
    ['covered by choice', { outcome: 'covered', reloads: 0, why: 'mode' }, 'Muted and covered until it was over.', 'A 15-second ad before the video. It was hidden for 20 seconds.'],
    ['covered, from before reasons were kept', { outcome: 'covered', reloads: 0 }, 'Muted and covered until it was over.', 'A 15-second ad before the video. It was hidden for 20 seconds.'],
    ['covered after refreshes', { outcome: 'covered', reloads: 2, why: 'scrolled' }, 'Covered after two refreshes, because the page was scrolled down.', 'A 15-second ad before the video. It took 20 seconds.'],
    ['covered, then played', { outcome: 'uncovered', reloads: 0, why: 'full-screen', durationMs: null }, 'Covered because you were in full screen, then you let it play.', 'A 15-second ad before the video.'],
    ['let play', { outcome: 'let-it-play', reloads: 2, durationMs: null }, 'You let this one play after two refreshes.', 'A 15-second ad before the video.'],
    ['let play at once', { outcome: 'let-it-play', reloads: 0, durationMs: null }, 'You let this one play.', 'A 15-second ad before the video.'],
    ['let play in advance', { outcome: 'skipped', reloads: 0, durationMs: null, adSeconds: null }, "You'd already said to let this one play.", 'An ad before the video.'],
    ['no video after it', { outcome: 'timed-out', durationMs: 31_000 }, "The video didn't come back after one refresh.", 'A 15-second ad before the video. It tried for 31 seconds.'],
    ['gave up', { outcome: 'gave-up', reloads: 40 }, 'Gave up after 40 refreshes.', 'A 15-second ad before the video. It tried for 20 seconds.'],
    ['over by itself, or skipped', { outcome: 'ad-ended', reloads: 0, durationMs: 2000 }, 'It was over before the first refresh.', 'A 15-second ad before the video. That was 2 seconds after it turned up.'],
    ['over between refreshes', { outcome: 'ad-ended', reloads: 2 }, 'It was over before the third refresh.', 'A 15-second ad before the video. That was 20 seconds after it turned up.'],
    ['another video, a reload, or switched off', { outcome: 'left', reloads: 1, durationMs: 549_550 }, 'Cut short after one refresh.', 'A 15-second ad before the video.'],
    ['an old one at the end', { outcome: 'post-roll', kind: 'mid', reloads: 0, durationMs: null, adSeconds: null }, 'Left alone.', 'An ad at the end.'], // logged as "mid" until 0.14.1; the result knew better
    ['the time until the video was back, as the cover and the summary say it', { durationMs: 38_200, backMs: 8200 }, 'Gone after one refresh.', 'A 15-second ad before the video. It took 8 seconds.'],
    ['switched on during an ad: where it played is not known', { outcome: 'covered', reloads: 0, why: 'switched-on' }, 'Covered, because the ad was already playing.', 'A 15-second ad. It was hidden for 20 seconds.'],
  ])('%s', (_name, over, what, about) => expect(adWords(ad(over))).toEqual({ what, about }));

  it('lengths read well: "An 8-second", "An 11-second", over a minute, and nothing where it was not measured', () => {
    const about = (adSeconds: number | null): string => adWords(ad({ adSeconds, durationMs: null })).about;
    expect(about(8)).toBe('An 8-second ad before the video.');
    expect(about(11)).toBe('An 11-second ad before the video.');
    expect(about(18.2)).toBe('An 18-second ad before the video.');
    expect(about(6)).toBe('A 6-second ad before the video.');
    expect(about(65)).toBe('An ad before the video, a minute and 5 seconds long.');
    for (const none of [null, 0, 0.3]) expect(about(none)).toBe('An ad before the video.');
    expect(adWords(ad({ durationMs: 0 })).about).toBe('A 15-second ad before the video.'); // giving up at once is logged as 0
  });

  it('has words for every result and every reason, none of them log words', () => {
    for (const outcome of Object.keys(OUTCOME_LABELS) as EpisodeRecord['outcome'][])
      for (const why of [undefined, ...(Object.keys(COVER_WORDS) as CoverReason[])])
        for (const reloads of [0, 1, 7]) {
          const { what, about } = adWords(ad({ outcome, reloads, ...(why === undefined ? {} : { why }) }));
          for (const text of [what, about]) {
            expect(text).toMatch(/^[A-Z].*\.$/);
            expect(text).not.toMatch(/undefined|null|NaN|[·=()]| {2}|: /);
          }
          if (reloads > 0 && outcome !== 'skipped' && outcome !== 'post-roll') expect(what).toMatch(/one refresh|seven refreshes|(second|eighth) refresh/);
        }
  });
});

describe('days and times', () => {
  const now = new Date(2026, 11, 25, 0, 30).getTime(); // half past midnight: "yesterday" is an hour ago
  it('today, yesterday, then the date; the year only when it is another one', () => {
    expect(dayWords(new Date(2026, 11, 25, 0, 5).getTime(), now)).toBe('Today');
    expect(dayWords(new Date(2026, 11, 24, 23, 40).getTime(), now)).toBe('Yesterday');
    const older = dayWords(new Date(2026, 11, 20, 9).getTime(), now);
    expect(older).toMatch(/20/);
    expect(older).not.toMatch(/2026/);
    expect(dayWords(new Date(2025, 11, 25, 9).getTime(), now)).toMatch(/2025/);
  });
  it('a time ahead of the clock gets its date, and one no calendar has is not "Invalid Date"', () => {
    expect(dayWords(new Date(2026, 11, 26, 9).getTime(), now)).toMatch(/26/);
    for (const at of [9e15, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(dayWords(at, now)).toBe('Some other day');
      expect(timeWords(at)).toBe('');
    }
    expect(timeWords(now)).toMatch(/30/);
  });
});

describe('on the page', () => {
  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
  const items = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#history-list li')];
  const mount = async (history: unknown[]): Promise<ReturnType<typeof memoryStore>> => {
    const store = memoryStore({ [KEYS.history]: history });
    await mountOptions(document, {
      store, version: '1', browser: 'b', download: () => {}, copyImage: async () => {}, copyText: async () => {}, openUrl: () => {}, readFile: async () => '', confirm: () => true,
      makeCanvas: () => Object.assign(document.createElement('canvas'), { getContext: () => null }),
    } as unknown as PageDeps);
    return store;
  };
  const many = (n: number) => Array.from({ length: n }, (_, i) => ad({ at: new Date(2026, 0, 5, 9, 0, i).getTime(), reloads: i + 1 }));
  beforeEach(() => { document.body.innerHTML = '<div id="app"></div>'; });

  it('puts each ad under its day, newest first, with no table left', async () => {
    const today = Date.now();
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1); yesterday.setHours(12, 0, 0, 0);
    await mount([ad({ at: yesterday.getTime(), reloads: 3 }), ad({ at: today - 2, reloads: 1 }), ad({ at: today - 1, reloads: 2 })]);
    expect([...document.querySelectorAll('#history-list h4')].map((h) => h.textContent)).toEqual(['Today', 'Yesterday']);
    expect(items().map((li) => li.querySelector('.what')?.textContent)).toEqual(['Gone after two refreshes.', 'Gone after one refresh.', 'Gone after three refreshes.']);
    expect(document.querySelector('#history table')).toBeNull();
  });

  it.each([[10, true], [11, false], [100, false]])('%i ads: the newest 10 first, and "Show more" only when there are more', async (n, hidden) => {
    await mount(many(n));
    expect(items()).toHaveLength(10);
    expect($('history-more').hidden).toBe(hidden);
    if (!hidden) expect($('history-shown').textContent).toBe('These are the newest 10. Export history has them all.');
  });

  it('"Show more" adds 20 at a time, moves the keyboard to the first new one, and goes when all are shown', async () => {
    const store = await mount(many(35));
    $('show-more').click();
    expect(items()).toHaveLength(30);
    expect(document.activeElement).toBe(items()[10]);
    await store.set({ [KEYS.history]: many(36) }); // an ad turns up in another tab: the list stays as long
    await vi.waitFor(() => expect($('history-shown').textContent).toBe('These are the newest 30. Export history has them all.'));
    await vi.waitFor(() => expect(items()[0]?.textContent).toContain('Gone after 36 refreshes.'));
    expect(items()).toHaveLength(30);
    expect(document.activeElement).toBe(items()[11]); // the same ad, one further down
    expect(document.activeElement?.textContent).toContain('Gone after 25 refreshes.');
    $('show-more').click();
    expect(items()).toHaveLength(36);
    expect($('history-more').hidden).toBe(true);
  });

  it('huge stored numbers stay plain digits', async () => {
    const kept = parseHistory([ad({ at: 1e12, reloads: 1000, durationMs: 1e40, adSeconds: 1e22 })]);
    expect(kept).toHaveLength(1);
    await mount(kept);
    expect(items()[0]?.textContent).toContain('Gone after 1000 refreshes.');
    expect($('history-list').textContent).not.toMatch(/\de\+/);
    expect(adWords(ad({ reloads: 1e21, durationMs: 1e40, adSeconds: 1e22 })).what).not.toMatch(/\de\+/);
  });

  it('shows the time of day beside each ad', async () => {
    await mount(many(2));
    expect(items().map((li) => li.querySelector('.time')?.textContent)).toEqual([timeWords(many(2)[1]?.at ?? 0), timeWords(many(2)[0]?.at ?? 0)]);
    expect(items()[0]?.querySelector('.time')?.textContent).toMatch(/9.00/);
  });

  it('left open overnight, "Today" becomes "Yesterday" when the page is looked at again', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 23, 50) });
    try {
      await mount([ad({ at: Date.now() - 1000 })]);
      expect(document.querySelector('#history-list h4')?.textContent).toBe('Today');
      vi.setSystemTime(new Date(2026, 11, 25, 9));
      document.dispatchEvent(new Event('visibilitychange'));
      expect(document.querySelector('#history-list h4')?.textContent).toBe('Yesterday');
    } finally { vi.useRealTimers(); }
  });

  it('starts at 10 again after the history is cleared', async () => {
    const store = await mount(many(35));
    $('show-more').click();
    $('clear-history').click();
    await vi.waitFor(() => expect(document.body.textContent).toContain("The history's gone."));
    expect(items()).toHaveLength(0);
    // new ads: old ones would stay cleared (tests/cleared.test.ts)
    const later = Date.now() + 1000;
    await store.set({ [KEYS.history]: many(35).map((e, i) => ({ ...e, at: later + i })) });
    await vi.waitFor(() => expect(items().length).toBeGreaterThan(0));
    expect(items()).toHaveLength(10);
  });
});
