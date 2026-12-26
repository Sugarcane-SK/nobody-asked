// @vitest-environment jsdom
// Nothing in the extension sounds like a bot (0.15.8). The approved words, and a guard that
// stops the old habits coming back: dots between fragments, "label: value", brackets, and typewriter lettering.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import type { CoverReason } from '../src/core/cover-reason';
import { outcomeText, parseHistory, summarize, summaryText, type EpisodeRecord } from '../src/core/history';
import { popupView } from '../src/core/popup-model';
import { problemReport } from '../src/core/report';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { EMPTY_STATS, spokenTime } from '../src/core/stats';
import { KEYS, memoryStore } from '../src/core/storage';
import { historyWords } from '../src/options/history-words';
import { mountOptions, type PageDeps } from '../src/options/page';

const AT = Date.UTC(2026, 11, 25, 8, 12, 44);
const ep = (over: Partial<EpisodeRecord> = {}): EpisodeRecord => ({
  at: AT, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 12_000, adSeconds: 15, resumeDeltaSec: null, ...over,
});
const many = (n: number, over: Partial<EpisodeRecord> = {}): EpisodeRecord[] => Array.from({ length: n }, () => ep(over));

describe('a length of time, in words', () => {
  it.each([
    [0, 'under a second'], [0.3, 'under a second'], [1, 'a second'], [12, '12 seconds'], [59.6, 'a minute'], [60, 'a minute'],
    [61, 'a minute and a second'], [125, '2 minutes and 5 seconds'], [3600, 'an hour'], [5400, 'an hour and 30 minutes'], [Number.NaN, 'under a second'], [-5, 'under a second'],
  ])('%d is "%s"', (seconds, words) => expect(spokenTime(seconds)).toBe(words));
  it('never prints an exponent', () => expect(spokenTime(1e30)).not.toMatch(/e\+/));
});

describe('the history panel, in sentences', () => {
  const say = (log: EpisodeRecord[]) => {
    const { count, headline, main, detail } = historyWords(summarize(log), log);
    return [`${count} ${headline}`, main, detail];
  };
  it('one was refreshed, came back and was covered: not every one is gone', () => {
    const said = say([...many(67, { reloads: 2 }), ep({ outcome: 'covered', reloads: 1 }), ...many(3, { outcome: 'covered', reloads: 0 })]);
    expect(said[0]).toBe('71 ads turned up. Nobody asked.');
    expect(said[1]).toBe('It tried to dodge 68 and got rid of 67. A dodge usually takes 12 seconds.');
    expect(said[2]).not.toMatch(/^Every one took/);
  });
  it('one was cut short after a refresh: never "every one is gone"', () => {
    const cut = ep({ outcome: 'left', reloads: 1 });
    expect(say([...many(3, { reloads: 1 }), cut]).slice(1)).toEqual(['It tried to dodge four. It got rid of three, and one was cut short. A dodge usually takes 12 seconds.', 'Every one that left took the hint after one refresh.']);
    expect(say([ep({ reloads: 2 }), cut])[1]).toBe('It tried to dodge two. It got rid of one, and one was cut short. The dodge took 12 seconds.');
    expect(say([ep({ outcome: 'timed-out' }), cut, cut])[1]).toBe('It tried to dodge three. It got rid of none, and two were cut short.');
    expect(say([cut, cut])[1]).toBe("It hasn't dodged any of them.");
    // left before any refresh: it was never tried
    expect(say([...many(3), ep({ outcome: 'left', reloads: 0 })])[1]).toMatch(/^Every one it tried to dodge is gone\./);
  });
  it('everything it tried to dodge is gone', () => {
    // 2 of 7 at the first refresh; 7, 7, 3, 3, 1.. refreshes average 3.3
    const log = [...many(2), ...many(2, { reloads: 7 }), ...many(1, { reloads: 3 }), ...many(2, { reloads: 2 }), ...many(3, { outcome: 'covered', reloads: 0 })];
    expect(say(log)).toEqual([
      '10 ads turned up. Nobody asked.',
      'Every one it tried to dodge is gone. That usually takes 12 seconds.',
      "29% left after one refresh. The average is 3.3, because some ads can't take a hint.",
    ]);
  });
  it('some got away', () => {
    expect(say([...many(20, { reloads: 2 }), ...many(10, { outcome: 'timed-out' })])[1]).toBe('It tried to dodge 30 and got rid of 20. A dodge usually takes 12 seconds.');
    expect(say([ep({ reloads: 2 }), ...many(2, { outcome: 'gave-up' })])[1]).toBe('It tried to dodge three and got rid of one. That one took 12 seconds.');
  });
  it('none gone, and never tried: no second line', () => {
    expect(say(many(3, { outcome: 'timed-out' })).slice(1)).toEqual(['It tried to dodge three and got rid of none.', '']);
    expect(say(many(3, { outcome: 'covered', reloads: 0 })).slice(1)).toEqual(["It hasn't tried to dodge any of them.", '']);
  });
  it('all, or none, at the first refresh', () => {
    expect(say(many(4))[2]).toBe('Every one took the hint after one refresh.');
    expect(say(many(4, { reloads: 4 }))[2]).toBe("None left after one refresh. The average is 4, because some ads can't take a hint.");
  });
  it('a single ad is not "every one"', () => {
    expect(say([ep({ reloads: 4 })])).toEqual(['1 ad turned up. Nobody asked.', "It tried to dodge it, and it's gone. That took 12 seconds.", 'It took four refreshes.']);
    expect(say([ep()])[2]).toBe('It took one refresh.');
    expect(say([ep({ outcome: 'timed-out' })])[1]).toBe("It tried to dodge it, and it didn't work.");
    expect(say([ep({ outcome: 'covered', reloads: 0 })])[1]).toBe("It hasn't tried to dodge it.");
  });
  it('one dodge among covered ads is one, not "every one"', () => {
    expect(say([ep(), ...many(2, { outcome: 'covered', reloads: 0 })])[1]).toBe("It tried to dodge one of them, and that one's gone. That took 12 seconds.");
  });
  it('a full log says recent, because older ads have dropped off it', () => {
    expect(say(many(100))[0]).toBe('100 recent ads. Nobody asked.');
    expect(say(many(99))[0]).toBe('99 ads turned up. Nobody asked.');
  });
  // found by the independent review of 0.15.8: sentences that were whole, and not true
  it('never says "hasn\'t tried" about an ad that was refreshed', () => {
    // it is not known whether the refresh had worked
    expect(say([ep({ outcome: 'left', reloads: 2 })])[1]).toBe("It hasn't dodged it.");
    expect(say(many(3, { outcome: 'left', reloads: 2 }))[1]).toBe("It hasn't dodged any of them.");
    expect(summaryText(summarize([ep({ outcome: 'left', reloads: 2 })]), '1')).toContain("It hasn't dodged any.");
    // it had not: the ad was still there (counted as a try since 2026-12-26)
    for (const outcome of ['covered', 'uncovered', 'ad-ended'] as const) {
      expect(say([ep({ outcome, reloads: 2 })])[1]).toBe("It tried to dodge it, and it didn't work.");
      expect(say(many(3, { outcome, reloads: 2 }))[1]).toBe('It tried to dodge three and got rid of none.');
      expect(summaryText(summarize([ep({ outcome, reloads: 2 })]), '1')).toContain("It tried to dodge one, and it didn't work.");
    }
  });
  it('a share of the ones that left is not a share of the ones it tried', () => {
    const log = [...many(2), ep({ reloads: 3 }), ...many(2, { outcome: 'gave-up' })];
    expect(say(log)[2]).toBe("67% of the ones that left took one refresh. The average is 1.7, because some ads can't take a hint.");
    expect(summaryText(summarize(log), '1')).toContain('got rid of three, which is 60%. 67% of the ones that left took one refresh.');
  });
  it('an average that rounds to 1 is not blamed on stubborn ads', () => {
    expect(say([...many(29), ep({ reloads: 2 })])[2]).toBe('97% left after one refresh.');
  });
  it('a history that holds nothing but an ad coming back still has that ad in it', () => {
    expect(say([ep({ again: true, reloads: 2 })])[0]).toBe('1 ad turned up. Nobody asked.');
  });
  it('says nothing about a time it does not have', () => {
    expect(say(many(3, { durationMs: null }))[1]).toBe('Every one it tried to dodge is gone.');
  });
  it('whatever is in the log, the words are whole', () => {
    const outcomes = ['cleared', 'timed-out', 'gave-up', 'let-it-play', 'skipped', 'post-roll', 'ad-ended', 'covered', 'uncovered', 'left'] as const;
    for (let i = 0; i < 400; i += 1) {
      const log = Array.from({ length: 1 + (i % 9) }, (_, j) => ep({
        outcome: outcomes[(i * 7 + j * 3) % outcomes.length] as EpisodeRecord['outcome'], reloads: (i + j) % 5, durationMs: (i + j) % 4 === 0 ? null : (i * 997 + j) % 200_000,
        ...(j > 0 && (i + j) % 6 === 0 ? { again: true } : {}), resumeDeltaSec: [null, 0, 1, -1, 0.3][(i + j) % 5] as number | null,
        ...((i + j) % 3 === 0 ? { why: (['mode', 'scrolled', 'limit'] as const)[i % 3] as CoverReason } : {}),
      }));
      for (const text of [...say(log), ...problemReport({ version: '1', browser: 'b', settings: DEFAULT_SETTINGS, history: log }).split('\n')]) expect(text).not.toMatch(/undefined|null|NaN|n\/a|\s{2}|\.\.|\b1 (ads|refreshes|seconds)\b/);
    }
  });
});

describe('the history panel on the page', () => {
  const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
  const open = async (stored: Record<string, unknown>, over: Partial<PageDeps> = {}) => {
    document.body.innerHTML = '<main id="app"></main>';
    const store = memoryStore(stored);
    const asked: string[] = [];
    await mountOptions(document, {
      store, version: '9', browser: 'test', download: () => {}, copyImage: async () => {}, copyText: async () => {}, openUrl: () => {}, readFile: async () => '',
      confirm: (m: string) => (asked.push(m), true),
      makeCanvas: () => Object.assign(document.createElement('canvas'), { getContext: () => null, toBlob: (done: (b: Blob) => void) => done(new Blob(['png'])) }),
      ...over,
    } as unknown as PageDeps);
    return { store, asked };
  };
  it('reads as one sentence, number included, and has no dotted rows', async () => {
    await open({ [KEYS.history]: many(4) });
    expect($('hist-headline').textContent).toBe('4 ads turned up. Nobody asked.');
    expect($('hist-main').textContent).toBe('Every one it tried to dodge is gone. That usually takes 12 seconds.');
    expect($('hist-detail').textContent).toBe('Every one took the hint after one refresh.');
    expect($('history').querySelector('.leader')).toBeNull();
  });
  it('hides the second line when there is nothing to say, and brings it back live', async () => {
    const { store } = await open({ [KEYS.history]: many(2, { outcome: 'covered', reloads: 0 }) });
    expect($('hist-detail').hidden).toBe(true);
    await store.set({ [KEYS.history]: many(4) });
    expect($('hist-detail').hidden).toBe(false);
  });
  it('asks before clearing in words that say what stays', async () => {
    const { asked } = await open({ [KEYS.history]: many(2), [KEYS.stats]: { ...EMPTY_STATS, dodged: 2, refreshes: 2 } });
    $('clear-history').click();
    $('reset-stats').click();
    await vi.waitFor(() => expect(asked).toEqual(["Clear the whole history? You can't get it back. Your stats stay as they are.", "Set all your numbers back to zero? You can't get them back."]));
  });
  it('the numbers carry their own unit', async () => {
    await open({ [KEYS.stats]: { ...EMPTY_STATS, dodged: 2, refreshes: 8, longestFight: 7 } });
    expect($('stat-longest').textContent).toBe('7 refreshes');
    expect($('stats').querySelector('.ledger')?.textContent).toContain('Longest argument7 refreshes');
  });

  // the editor finds the box an error is about by the error's words, so new words must still find it
  describe('an error still marks the right box', () => {
    const type = (node: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
      node.value = value;
      node.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const box = (sel: string): HTMLInputElement => document.querySelector(sel) as HTMLInputElement;
    it.each([
      ['#pack-name', '', /^Give the pack a name/],
      ['.tier input.from', '1.5', /^The first group is for a new ad, so it has to start at 0\./],
      ['.tier textarea', '', /^Group 1 is empty\. Give it at least one line\./],
      ['.tier textarea', 'bell\u0007', /^One of the lines in group 1 has hidden characters in it\. Type that line again\./],
      ['#checking', '', /^"Right after a refresh" is empty/],
      ['#cleared', '', /^"When the ad is gone" is empty/],
      ['#gaveUp', '', /^"When we give up" is empty/],
    ])('%s set to %j', async (sel, value, words) => {
      await open({});
      type(box(sel), value);
      $('save-pack').click();
      await vi.waitFor(() => expect($('status').textContent).toMatch(words));
      expect(box(sel).getAttribute('aria-invalid')).toBe('true');
      expect(document.querySelectorAll('[aria-invalid]')).toHaveLength(1);
    });
    it('and says so before an export too', async () => {
      await open({});
      type(box('#cleared'), '');
      $('export-pack').click();
      await vi.waitFor(() => expect($('status').textContent).toBe('One thing to fix before you export it. "When the ad is gone" is empty. Give it at least one line.'));
      expect(box('#cleared').getAttribute('aria-invalid')).toBe('true');
    });
  });
  it.each([['nonsense', "That didn't import. That file isn't a roast pack."], ['{"episodes":[]}', "That didn't import. That file is a history export, not a roast pack."]])('importing %s', async (text, words) => {
    await open({}, { readFile: async () => text });
    const input = document.getElementById('import-file') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'x.json')], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect($('status').textContent).toBe(words));
  });
});

describe('the small line on the cover', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="movie_player" tabindex="-1"><video></video></div>';
  });
  afterEach(() => vi.useRealTimers());
  const pack = { name: 't', spotted: [{ from: 0, lines: ['one'] }], checking: ['hm'], cleared: ['Gone.'], gaveUp: ['fine'] };
  const make = () => createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
  const meta = (): string => document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.meta')?.textContent ?? '';
  it('on the way to a refresh, checking, gone and given up', () => {
    const o = make();
    const seen = [
      () => o.spotted(0, 'pre'), () => o.spotted(2, 'pre'), () => o.held(), () => o.held(true),
      () => o.checking(1), () => o.checking(2), () => o.cleared(1, 1000), () => o.cleared(2, 12_000), () => o.gaveUp(40), () => o.gaveUp(1),
    ].map((step) => (step(), meta()));
    expect(seen).toEqual([
      "It'll refresh in a moment.", "Third go. It'll refresh in a moment.",
      "It won't refresh until you move off the button.", "It's paused, so it waits. Press K to start it.",
      "That's one refresh. Let's see if it worked.", "That's two refreshes. Let's see if it worked.",
      'Gone in a second, after one refresh.', 'Gone in 12 seconds, after two refreshes.',
      'Still here after 40 refreshes, so it stays hidden until it ends.', 'Still here after one refresh, so it stays hidden until it ends.',
    ]);
  });
  const REASONS: Record<CoverReason, string> = {
    mode: "It's muted and hidden until it's over.",
    'full-screen': "It won't refresh in full screen. The ad stays hidden until it ends.",
    scrolled: 'It refreshes when you scroll back up.',
    queue: "It won't refresh with a queue open. The ad stays hidden until it ends.",
    shuffled: "It won't refresh in a shuffled playlist. The ad stays hidden until it ends.",
    draft: "It won't refresh while something's half written. The ad stays hidden until it ends.",
    'small-window': "It won't refresh with picture in picture on. The ad stays hidden until it ends.",
    'other-player': "It won't refresh outside a video page. The ad stays hidden until it ends.",
    live: "It won't refresh while you catch up on a live stream. The ad stays hidden until it ends.",
    'no-storage': "It won't refresh while it can't keep its place. The ad stays hidden until it ends.",
    'switched-on': "It won't refresh for an ad that was already playing. The ad stays hidden until it ends.",
    limit: "It won't refresh any more for this one. The ad stays hidden until it ends.",
  };
  it.each(Object.entries(REASONS) as [CoverReason, string][])('covered because of %s', (why, words) => {
    make().spotted(0, 'pre', true, why);
    expect(meta()).toBe(words);
  });
  it('and the log gives the same reason', () => {
    expect(outcomeText(ep({ outcome: 'covered', reloads: 0, why: 'full-screen' }))).toBe('muted and covered because you were in full screen');
    expect(outcomeText(ep({ outcome: 'covered', reloads: 0, why: 'scrolled' }))).toBe('muted and covered because the page was scrolled down');
    expect(outcomeText(ep({ outcome: 'covered', why: 'mode' }))).toBe('muted and covered');
  });
  it('spoken, it is whole sentences', () => {
    const o = make();
    o.spotted(0, 'pre', true, 'full-screen');
    o.setOpening({ left: 1, top: 1, width: 9, height: 9, radius: 2, frameWidth: 99, frameHeight: 99 });
    vi.advanceTimersByTime(200);
    expect(document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.voice')?.textContent).toBe(
      'The ad\'s muted. one. It won\'t refresh in full screen. The ad stays hidden until it ends. There\'s a "Let this one play" button if you want it. The Skip button\'s there now, if you want it.',
    );
  });
});

describe('the popup line', () => {
  const stats = { ...EMPTY_STATS, dodged: 3, refreshes: 4 };
  const line = (live: Parameters<typeof popupView>[2], here = true): string => popupView(DEFAULT_SETTINGS, stats, live, false, 1000, here).statusText;
  it('in every state', () => {
    expect(line(null)).toBe("It's on, with nothing to dodge.");
    expect(line(null, false)).toBe("It's on, but not in this tab. If this is YouTube, refresh the page.");
    expect(line({ phase: 'dodging', reloads: 1, at: 900 })).toBe("It's dodging an ad. Second go.");
    expect(line({ phase: 'awaiting', reloads: 1, at: 900 })).toBe("That's one refresh. Is it gone?");
    expect(line({ phase: 'covering', reloads: 0, at: 900 })).toBe("There's an ad, muted and covered.");
    expect(popupView(DEFAULT_SETTINGS, stats, null, true, 1000, true, '14:30').skipNext.label).toBe('The next ad will play if it turns up before 14:30. Undo');
  });
});

describe('texts that are copied out', () => {
  const log = parseHistory([
    ep({ v: '0.15.7' }), ep({ kind: 'mid', reloads: 2, resumeDeltaSec: 0.3, v: '0.15.8' }), ep({ outcome: 'covered', reloads: 0, why: 'full-screen', durationMs: null, adSeconds: null }),
    ep({ outcome: 'timed-out', durationMs: 31_000 }), ep({ outcome: 'let-it-play', reloads: 0 }),
  ]);
  it('the summary, with every number it had', () => {
    expect(summaryText(summarize(log), '0.15.8')).toBe(
      'Nobody Asked 0.15.8 met five ads on 25 December 2026, on older versions, 0.15.7 and 0.15.8. It tried to dodge three and got rid of two, which is 67%. ' +
        '50% of the ones that left took one refresh. On average it took 1.5 refreshes, and usually 12 seconds. Before the video it got rid of one out of two, and during it one out of one. ' +
        "You let one play, one was covered and the video didn't come back after one of them.",
    );
    expect(summaryText(summarize([]), '1')).toBe("There's nothing in the history of Nobody Asked 1.");
  });
  it('the report, a sentence for each ad', () => {
    const report = problemReport({ version: '0.15.8', browser: 'TestBrowser/1.0', settings: DEFAULT_SETTINGS, history: log });
    expect(report).toContain('25 December 2026, 08:12:44 UTC. During the video, dodged after two refreshes. That took 12 seconds. The ad was 15 seconds long. The video came back 0.3 seconds ahead.');
    expect(report).toContain('25 December 2026, 08:12:44 UTC. Before the video, muted and covered because you were in full screen.');
    expect(report).toContain("Before the video, the video didn't come back, after one refresh.");
    expect(report).toContain('This is Nobody Asked 0.15.8 in TestBrowser/1.0.');
    expect(report).not.toMatch(/\w=\w/);
  });
  it('the report tells an ad covered by choice, one covered after refreshes, and an old one left alone', () => {
    const said = (over: Partial<EpisodeRecord>): string => problemReport({ version: '1', browser: 'b', settings: DEFAULT_SETTINGS, history: [ep({ durationMs: null, adSeconds: null, ...over })] });
    expect(said({ outcome: 'uncovered', reloads: 0, why: 'mode' })).toContain('Before the video, covered, as you chose in Settings, and then you let it play.');
    expect(said({ outcome: 'covered', reloads: 3, why: 'full-screen' })).toContain('muted and covered because you were in full screen, after three refreshes.');
    for (const kind of ['mid', 'post'] as const) expect(said({ outcome: 'post-roll', kind, reloads: 0 })).toContain('UTC. At the end, left alone.');
    expect(said({ outcome: 'covered', reloads: 0, why: 'switched-on' })).toMatch(/UTC\. Muted and covered/); // where it played is not known
    expect(said({ outcome: 'ad-ended', reloads: 2 })).toContain('Before the video, the ad was over first, after two refreshes.');
    expect(said({ outcome: 'left', reloads: 2 })).toContain('Before the video, cut short, after two refreshes.');
    expect(said({ durationMs: 12_000, backMs: 8000 })).toContain('That took 8 seconds, or 12 seconds with the check.');
    expect(summaryText(summarize([ep({ outcome: 'ad-ended', reloads: 0 }), ep({ outcome: 'left' }), ep({ outcome: 'left' })]), '1')).toMatch(/two were cut short and one was over before the next refresh\./i);
    expect(said({ resumeDeltaSec: 1 })).toContain('The video came back a second ahead.');
    expect(said({ resumeDeltaSec: -1 })).toContain('The video came back a second behind.');
  });
  it('the report says what the settings do, by the names on the screen', () => {
    const at = (over: object): string => problemReport({ version: '1', browser: 'b', settings: { ...DEFAULT_SETTINGS, ...over }, history: [] });
    expect(at({ packChoice: 'custom' })).toContain('the roast pack is "My own".');
    expect(at({})).toContain('the roast pack is "Mildly Unimpressed".');
    expect(at({ mode: 'cover' })).toContain('If it did refresh, it would wait long enough to read the roast first and give up after 40 refreshes.');
    expect(at({ mode: 'cover', refreshWait: 0 })).toContain('it would not wait first and give up after 40 refreshes.');
    expect(at({ refreshWait: 0 })).toContain("It doesn't wait before a refresh and gives up after 40 refreshes.");
  });
  it('the report names every setting that can matter to a bug', () => {
    const at = (over: object): string => problemReport({ version: '1', browser: 'b', settings: { ...DEFAULT_SETTINGS, ...over }, history: [] });
    const base = at({});
    for (const over of [{ enabled: false }, { mode: 'cover' }, { inFullScreen: 'refresh' }, { countPrivate: true }, { refreshWait: 0 }, { refreshWait: 500 }, { packChoice: 'edgy' }, { packChoice: 'custom' }, { sound: true }, { maxReloads: 5 }]) {
      expect(at(over), JSON.stringify(over)).not.toBe(base);
    }
  });
});

describe('the old habits stay out', () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
  const lines = files('src').flatMap((f) => readFileSync(f, 'utf8').split('\n').map((line) => ({ f: f.replaceAll('\\', '/'), line })));
  const code = lines.filter(({ line }) => !/^\s*(\/\/|\/?\*)/.test(line) && !/console\./.test(line));
  const found = (p: RegExp, skip = /^$/): string[] => code.filter(({ f, line }) => p.test(line) && !skip.test(f)).map(({ f, line }) => `${f}: ${line.trim().slice(0, 90)}`);
  it('no dots between fragments', () => expect(found(/·/)).toEqual([]));
  it('no "Could not ...", "cannot be undone" or "clipboard"', () => expect(found(/['"`][^'"`]*(Could not|cannot be undone|to the clipboard)/)).toEqual([]));
  it('no code-style facts such as "refreshes=2"', () => expect(found(/`[^`]*\b[a-z-]+=\$\{/, /overlay\.ts$|page\.ts$/)).toEqual([]));
  it('typewriter lettering on the receipt picture only', () => expect(found(/monospace|Consolas/, /stats-card\.ts$/)).toEqual([]));
  it('figures still line up', () => {
    for (const f of ['src/popup/popup.css', 'src/options/options.css']) expect(readFileSync(f, 'utf8')).toMatch(/\.row (b|strong) \{[^}]*tabular-nums/);
    expect(readFileSync('src/options/options.css', 'utf8')).toMatch(/#history-list .time \{[^}]*tabular-nums/);
  });
});
