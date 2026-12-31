// @vitest-environment jsdom
// The visual review of 28 December 2026
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MILESTONE_LINES, milestoneLine } from '../src/core/milestones';
import { DEFAULT_PACK } from '../src/core/roasts';
import { popupView } from '../src/core/popup-model';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { EMPTY_STATS } from '../src/core/stats';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountOptions } from '../src/options/page';
import { mountPopup } from '../src/popup/page';
import { mountWelcome } from '../src/welcome/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const stats = { dodged: 14, refreshes: 22, secondsDodged: 200, longestFight: 7, gaveUp: 1, since: 5 };
const before = (a: Element, b: Element): boolean => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
/** Nothing it lies in is hidden. */
const seen = (e: Element | null): boolean => e !== null && e.closest('[hidden]:not(section)') === null;
const choose = (id: string): void => {
  $<HTMLInputElement>(id).checked = true;
  $(id).dispatchEvent(new Event('change', { bubbles: true }));
};

let drawn: string[] = [];
async function options(initial: Record<string, unknown> = {}, over = {}) {
  document.body.innerHTML = '<main id="app"></main>';
  drawn = [];
  const canvas = document.createElement('canvas');
  const nothing = (): void => {};
  canvas.getContext = (() => ({
    fillRect: nothing, beginPath: nothing, moveTo: nothing, lineTo: nothing, bezierCurveTo: nothing, arc: nothing, arcTo: nothing, closePath: nothing, fill: nothing, stroke: nothing,
    fillText: (t: string) => void drawn.push(t), measureText: () => ({ width: 0 }),
  })) as unknown as HTMLCanvasElement['getContext'];
  const store = memoryStore(initial);
  await mountOptions(document, {
    store, version: '9.9.9', browser: 'T', download: vi.fn(), copyImage: () => Promise.resolve(), copyText: () => Promise.resolve(),
    shareImage: () => Promise.resolve(), openUrl: vi.fn(), readFile: () => Promise.resolve('{}'), confirm: () => true, makeCanvas: () => canvas, ...over,
  });
  return store;
}
beforeEach(() => { document.body.innerHTML = ''; });

describe('Stats & Sharing: the receipt first', () => {
  it('the picture, then taking it with you, then what is on it, then the figures and Reset', async () => {
    await options({ [KEYS.stats]: stats });
    const order = [document.querySelector('.card-preview') as Element, ...['copy-card', 'share-image', 'download-card', 'card-date', 'post-x', 'stat-dodged', 'reset-stats'].map($)];
    order.reduce((a, b) => { expect(before(a, b), `${a.id} before ${b.id}`).toBe(true); return b; });
    expect(order.every(seen)).toBe(true);
    // the words stay with the button that copies them
    expect($('copy-share-text').closest('.panel')?.contains($('post-text'))).toBe(true);
  });
});

describe('before the first dodge', () => {
  it('a sample receipt that says so, with nothing to copy, share or reset', async () => {
    const store = await options();
    expect($('stats-empty').textContent).toBe('No dodges yet. Your first one goes here, no purchase necessary.');
    expect(seen(document.querySelector('.card-preview'))).toBe(true);
    expect($('card-title').textContent).toBe('Sample Receipt');
    expect(document.querySelector('.card-preview')?.getAttribute('aria-label')).toBe('A sample receipt with example numbers');
    expect(drawn).toContain('SAMPLE RECEIPT');
    expect(drawn).toContain('SAMPLE. YOURS IS STILL BLANK.');
    expect(drawn).toContain('$0.00');
    for (const id of ['copy-card', 'share-image', 'download-card', 'copy-share-text', 'post-x', 'reset-stats', 'card-receipt']) expect(seen($(id)), id).toBe(false);
    // the real one takes its place
    drawn = [];
    await store.set({ [KEYS.stats]: stats });
    expect($('stats-empty').hidden).toBe(true);
    expect($('card-title').textContent).toBe('Your Card');
    expect(document.querySelector('.card-preview')?.getAttribute('aria-label')).toBe('Your stats card');
    expect(drawn.join()).not.toContain('SAMPLE');
    expect(drawn).toContain('14');
    for (const id of ['copy-card', 'share-image', 'reset-stats', 'card-receipt']) expect(seen($(id)), id).toBe(true);
  });
  it('the sample is always the receipt, whatever card was chosen, and none of its figures come from storage', async () => {
    await options({ [KEYS.settings]: { cardStyle: 'minimal', cardDate: true, cardRefreshes: false } });
    expect(drawn).toContain('SAMPLE RECEIPT');
    expect(drawn).toContain('Refreshes spent');
  });
  it('after Reset the sample is back', async () => {
    await options({ [KEYS.stats]: stats });
    drawn = [];
    $('reset-stats').click();
    await vi.waitFor(() => expect(drawn).toContain('SAMPLE RECEIPT'));
    expect(seen($('copy-card'))).toBe(false);
  });
  it('no sample in "Mute and cover", where nothing is ever dodged', async () => {
    await options();
    choose('mode-cover');
    expect(seen(document.querySelector('.card-preview'))).toBe(false);
    expect($('stats-empty').textContent).toBe('Nothing yet. The ads it covers are counted here.');
    choose('mode-refresh');
    expect(seen(document.querySelector('.card-preview'))).toBe(true);
  });
});

describe('settings that do nothing are out of the way', () => {
  const rows = ['fs-cover', 'refresh-wait', 'max-reloads'];
  it('"Mute and cover" puts the three away and says that they are kept', async () => {
    const store = await options();
    expect(rows.every((id) => seen($(id)))).toBe(true);
    expect(seen($('refresh-note'))).toBe(false);
    choose('mode-cover');
    expect(rows.some((id) => seen($(id)))).toBe(false);
    expect($('refresh-note').textContent).toBe('Your refresh settings are saved. Choose Refresh to see them.');
    expect(seen($('refresh-note'))).toBe(true);
    // and from another page
    await vi.waitFor(() => expect(store.data[KEYS.settings]).toMatchObject({ mode: 'cover' }));
    await store.set({ [KEYS.settings]: { mode: 'refresh' } });
    expect(rows.every((id) => seen($(id)))).toBe(true);
    expect(seen($('refresh-note'))).toBe(false);
  });
  it('both ways are described whichever is chosen: people read before they choose', async () => {
    for (const mode of ['refresh', 'cover']) {
      await options({ [KEYS.settings]: { mode } });
      const row = $('mode-cover').closest('.setting')?.textContent ?? '';
      expect(row).toContain("Refresh mutes the ad, refreshes the page and puts you back where you were. If the ad is still there, it tries again."); // (since 0.17.3: one ad in 47 didn't go)
      expect(row).toContain('Mute and cover silences the ad and hides it until it ends. The page never refreshes, and the ad counts as covered, not dodged.');
    }
  });
});

describe('Roasts: six tiles and one way in', () => {
  it('no empty tile, and one row that opens the editor', async () => {
    await options();
    expect([...document.querySelectorAll('.pack-card')].filter(seen)).toHaveLength(6);
    expect(document.querySelector('#editor > summary')?.textContent).toBe('Write or import my own roast pack');
    expect(seen($('custom-note'))).toBe(false);
  });
  it('a saved pack gets its tile, with its name and first line', async () => {
    const store = await options();
    await store.set({ [KEYS.customPack]: { ...DEFAULT_PACK, name: 'Dad jokes' } });
    const tile = $('pack-custom').closest('.pack-card') as HTMLElement;
    expect(seen(tile)).toBe(true);
    expect(tile.querySelector('.help')?.textContent).toBe('Dad jokes');
    expect($('custom-sample').textContent).toBe(DEFAULT_PACK.spotted[0]?.lines[0]);
    expect(document.querySelector('#editor > summary')?.textContent).toBe('Change my own roast pack');
    // and goes again with the pack
    await store.set({ [KEYS.customPack]: null });
    expect(seen(tile)).toBe(false);
  });
  it('a pack that cannot be read has no tile, and the page says why', async () => {
    await options({ [KEYS.customPack]: { name: 'old', spotted: 'x' } });
    expect(seen($('pack-custom'))).toBe(false);
    expect(seen($('custom-note'))).toBe(true);
    expect($('custom-note').textContent).toContain("can't read");
  });
  it('"In use" lies on the picture, so it takes no room from a name', () => {
    const css = readFileSync('src/options/options.css', 'utf8');
    expect(css).toMatch(/\.pack-card \.in-use \{[^}]*position: absolute;/);
    expect(css).toMatch(/\.pack-card b \{[^}]*grid-column: 1 \/ -1;/);
  });
});

describe('popup: red is for the thing you came for', () => {
  let stop: (() => void) | undefined;
  afterEach(() => stop?.());
  const popup = async (initial: Record<string, unknown>) => {
    document.body.innerHTML = '<main id="app"></main>';
    stop = await mountPopup(document, { store: memoryStore(initial), version: '1', openOptions: vi.fn(), openWelcome: vi.fn() });
  };
  const red = (): string[] => [...document.querySelectorAll('.btn.primary')].map((b) => b.id);
  it('the demo on a first run', async () => {
    await popup({});
    expect(red()).toEqual(['demo-link']);
  });
  it('nothing during an ad: letting it play is a plain button of the same size', async () => {
    await popup({ [KEYS.stats]: stats, [KEYS.live]: { phase: 'dodging', reloads: 0, at: Date.now() } });
    expect($('let-this-play').className).toBe('btn block');
    expect(red()).toEqual([]);
  });
  it('"Turn back on" when it is off, and never two at once', async () => {
    await popup({ [KEYS.settings]: { enabled: false } });
    expect(red()).toEqual(['turn-on']);
    await popup({ [KEYS.stats]: stats, [KEYS.settings]: { enabled: false } });
    expect(red()).toEqual(['turn-on']);
  });
});

// Found by ourselves the same day: Chrome cuts a popup off at 600 px, and nine of its states were taller. The heights are
// measured in a real browser by combinations/look.mjs; this keeps what made them fit.
describe('the popup fits in the 600 px that Chrome gives it', () => {
  it('an armed button says it in one line, with the longest time of day too', () => {
    const label = popupView(DEFAULT_SETTINGS, { ...EMPTY_STATS, dodged: 3 }, null, true, 1000, true, '12:22 AM').skipNext.label;
    expect(label).toBe('One ad gets in, until 12:22 AM. Undo');
    expect(label.length).toBeLessThanOrEqual(37);
  });
  it('a round number is said on one line, also past a thousand', () => {
    for (let i = 0; i < MILESTONE_LINES.length; i++) expect(milestoneLine(1234, () => i / MILESTONE_LINES.length).length).toBeLessThanOrEqual(45);
  });
  it('over a private window: a shorter message, and the round number waits for another time', async () => {
    const store = memoryStore({ [KEYS.stats]: { ...stats, dodged: 77 } });
    document.body.innerHTML = '<main id="app"></main>';
    const deps = { store, version: '1', openOptions: vi.fn(), openWelcome: vi.fn() };
    (await mountPopup(document, { ...deps, isPrivate: () => Promise.resolve(true) }))();
    expect($('status').textContent).toBe("It's on. What happens in a private window stays there. The button on the cover still works.");
    expect(document.getElementById('milestone')).toBeNull();
    (await mountPopup(document, { ...deps, isPrivate: () => Promise.resolve(false) }))();
    expect($('milestone').textContent).toContain("That's 77 gone.");
  });
});

// Found by two reviewers of 0.17.0 before it went out
describe('what the reviewers of this version found', () => {
  let stop: (() => void) | undefined;
  afterEach(() => { stop?.(); stop = undefined; vi.useRealTimers(); });
  const popup = async (initial: Record<string, unknown>, over = {}) => {
    document.body.innerHTML = '<main id="app"></main>';
    const store = memoryStore(initial);
    stop = await mountPopup(document, { store, version: '1', openOptions: vi.fn(), openWelcome: vi.fn(), ...over });
    return store;
  };
  it('a change of mode that did not save leaves nothing of itself on Stats & Sharing', async () => {
    const store = await options();
    store.set = () => Promise.reject(new Error('full'));
    choose('mode-cover');
    await vi.waitFor(() => expect($<HTMLInputElement>('mode-refresh').checked).toBe(true));
    expect(seen(document.querySelector('.card-preview'))).toBe(true);
    expect($('stats-empty').textContent).toContain('No dodges yet.');
  });
  it('a browser slow to say whether the window is private does not use up the round number', async () => {
    let say = (_: boolean): void => {};
    const slow = { isPrivate: () => new Promise<boolean>((r) => { say = r; }) };
    const store = await popup({ [KEYS.stats]: { ...stats, dodged: 77 } }, slow);
    expect(document.getElementById('milestone')).toBeNull();
    say(true);
    await vi.waitFor(() => expect($('status').textContent).toContain('private window'));
    expect(document.getElementById('milestone')).toBeNull();
    expect(store.data['milestone']).toBeUndefined();
    stop?.();
    const again = await popup({ [KEYS.stats]: { ...stats, dodged: 77 } }, slow);
    say(false);
    await vi.waitFor(() => expect($('milestone').textContent).toContain("That's 77 gone."));
    expect(again.data['milestone']).toBe(50);
  });
  it('an editor nobody has used holds the pack that another tab saved; one in use is left alone', async () => {
    const theirs = { ...DEFAULT_PACK, name: 'Dad jokes', cleared: ['Bye, Ad.'] };
    const store = await options();
    await store.set({ [KEYS.customPack]: theirs });
    expect($<HTMLInputElement>('pack-name').value).toBe('Dad jokes');
    expect($<HTMLTextAreaElement>('cleared').value).toBe('Bye, Ad.');
    $<HTMLInputElement>('pack-name').value = 'Mine';
    $('pack-name').dispatchEvent(new Event('input', { bubbles: true }));
    await store.set({ [KEYS.customPack]: { ...theirs, name: 'Theirs again' } });
    expect($<HTMLInputElement>('pack-name').value).toBe('Mine');
  });
  it('somebody who only covers ads sees that number, not a zero, and no card that says zero', async () => {
    const covered = { covered: 3 };
    await options({ [KEYS.settings]: { mode: 'cover' }, [KEYS.stats]: covered });
    expect($('stats-headline').textContent).toBe('3 ads covered');
    expect(seen($('stats-empty'))).toBe(false);
    for (const id of ['copy-card', 'post-x', 'stat-refreshes', 'stat-covered', 'card-date']) expect(seen($(id)), id).toBe(false);
    expect(seen(document.querySelector('.card-preview'))).toBe(false);
    expect(seen($('reset-stats'))).toBe(true);
    await popup({ [KEYS.settings]: { mode: 'cover' }, [KEYS.stats]: covered });
    expect(document.querySelector('.ledger')?.textContent).toBe('Ads covered3');
    stop?.();
    await popup({ [KEYS.settings]: { mode: 'cover' } });
    expect(document.querySelector('.empty-tip .row')?.textContent).toBe('Ads covered0');
    expect(document.querySelectorAll('.empty-tip .row')).toHaveLength(1);
    stop?.();
    // with dodges from before, those stay the big number
    await popup({ [KEYS.settings]: { mode: 'cover' }, [KEYS.stats]: { ...stats, covered: 3 } });
    expect(document.querySelector('.ledger .row')?.textContent).toBe('Ads dodged14');
  });
  it('covered in full screen before the first dodge: the figures, and still the sample instead of a card of zero', async () => {
    await options({ [KEYS.stats]: { covered: 1 } });
    expect($('card-title').textContent).toBe('Sample Receipt');
    expect($('stats-headline').textContent).toBe('0 ads dodged');
    expect(seen($('stat-covered'))).toBe(true);
    for (const id of ['copy-card', 'post-x', 'card-date']) expect(seen($(id)), id).toBe(false);
  });
  it('the first group is the first try, with no number to get wrong', async () => {
    await options({ [KEYS.customPack]: { ...DEFAULT_PACK, spotted: [{ from: 0, lines: ['a'] }, { from: 3, lines: ['b'] }] } });
    expect([...document.querySelectorAll('.tier')].map((t) => t.querySelectorAll('input').length)).toEqual([0, 1]);
    expect(document.querySelector('.tier')?.textContent).toContain('On the first try');
  });
  it('the chart says what its last row is, only when there is one', async () => {
    const ad = { at: Date.UTC(2026, 11, 25, 8), kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 9000, adSeconds: 15, resumeDeltaSec: null };
    await options({ [KEYS.history]: [ad, { ...ad, at: ad.at + 9e6, outcome: 'gave-up', reloads: 40 }] });
    expect($('chart-aside').textContent).toContain('"It\'s complicated" is for the ones that were cut short, ended by themselves or wouldn\'t leave.');
    await options({ [KEYS.history]: [ad] });
    expect($('chart-aside').textContent).not.toContain('complicated');
  });
  it('after "Let this one play" the popup says what happens next', async () => {
    await popup({ [KEYS.stats]: stats, [KEYS.live]: { phase: 'letting-play', reloads: 0, at: Date.now() } });
    expect(document.querySelector('.actions')?.textContent).toBe("It's back to work on the next one.");
  });
  it('reporting a problem leads to the page for it, in a tab of its own', async () => {
    await options();
    const link = $<HTMLAnchorElement>('open-github');
    expect(link.href).toBe('https://github.com/Sugarcane-SK/nobody-asked/issues/new/choose');
    expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer']);
  });
  it('the welcome page says that full screen is different, and only while it is', async () => {
    const small = async (settings: object): Promise<string> => {
      document.body.innerHTML = '<main id="app"></main>';
      await mountWelcome(document, { store: memoryStore({ [KEYS.settings]: settings }), openOptions: vi.fn(), closeTab: vi.fn() });
      return $('good-to-know').textContent ?? '';
    };
    expect(await small({})).toContain("In full screen it doesn't refresh");
    expect(await small({ inFullScreen: 'refresh' })).not.toContain('In full screen');
    expect(await small({ mode: 'cover' })).not.toContain('In full screen');
  });
});

// The same reviewer on 0.17.0, 28 December 2026: 601 px on a computer with a wider typeface, and Save 2,000 px below the first joke
describe('0.17.1: Save stays in view', () => {
  const css = readFileSync('src/options/options.css', 'utf8');
  /** jsdom has no layout: this bar is 72 px tall, or 120 with a joke in it. */
  const measured = (): void => {
    $('save-bar').style.position = 'sticky'; // (nor does it read the stylesheet)
    Object.defineProperty($('save-bar'), 'offsetHeight', { configurable: true, get: () => ($('preview').textContent === '' ? 72 : 120) });
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 600 });
    $('save-bar').getBoundingClientRect = () => ({ top: bottomAt - $('save-bar').offsetHeight, bottom: bottomAt }) as DOMRect;
  };
  let bottomAt = 600; // at the bottom of the window
  const lift = (): string => document.documentElement.style.getPropertyValue('--lift');
  const room = (): string => document.documentElement.style.getPropertyValue('--bar');
  const open = async (): Promise<void> => {
    await options();
    measured();
    document.querySelector<HTMLElement>('.side a[href="#roasts"]')?.click();
    $<HTMLDetailsElement>('editor').open = true;
    $('editor').dispatchEvent(new Event('toggle'));
  };
  it('Save and Preview are in a bar at the end of the editor, and Export is up beside Import', async () => {
    await open();
    expect($('editor').lastElementChild).toBe($('save-bar'));
    expect([...$('save-bar').querySelectorAll('button')].map((b) => b.id)).toEqual(['save-pack', 'preview-line']);
    // (just above the bar, as it was until 0.17.4, a message could lie on it)
    expect($('import-btn').nextElementSibling).toBe($('export-pack'));
    expect(before($('export-pack'), $('pack-name'))).toBe(true);
    expect(css).toMatch(/\.save-bar \{[^}]*position: sticky;[^}]*bottom: 0;/);
    // in a very low window (or zoomed a long way in) it would take the room to write in
    expect(css).toMatch(/@media \(max-height: 480px\) \{ \.save-bar \{ position: static; \} \}/);
  });
  it('a previewed joke shows in the bar, wherever it was pressed, and goes when something is changed', async () => {
    await open();
    expect($('preview').textContent).toBe('');
    $('preview-line').click();
    expect($('save-bar').contains($('preview'))).toBe(true);
    expect($('preview').textContent).not.toBe('');
    $('cleared').dispatchEvent(new Event('input', { bubbles: true }));
    expect($('preview').textContent).toBe('');
    $('preview-line').click();
    $('start-edgy').click();
    expect($('preview').textContent).toBe('');
  });
  it('the page keeps as much room as the bar takes, for messages and for the box in use, and only while it is there', async () => {
    await open();
    expect(room()).toBe('72px');
    $('preview-line').click();
    expect(room()).toBe('120px');
    document.querySelector<HTMLElement>('.side a[href="#history"]')?.click();
    expect(room()).toBe('0px');
    document.querySelector<HTMLElement>('.side a[href="#roasts"]')?.click();
    expect(room()).toBe('120px');
    $<HTMLDetailsElement>('editor').open = false;
    $('editor').dispatchEvent(new Event('toggle'));
    expect(room()).toBe('0px');
    expect(css).toMatch(/html \{ scroll-padding-bottom: calc\(24px \+ var\(--bar, 0px\) \+ var\(--msg, 0px\)\); \}/);
  });
  it('and for a message, which could lie on the very row it is about', async () => {
    await open();
    const msg = (): string => document.documentElement.style.getPropertyValue('--msg');
    Object.defineProperty($('status'), 'offsetHeight', { configurable: true, value: 44 });
    const box = $<HTMLTextAreaElement>('cleared');
    box.value = '';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    let when = '';
    box.focus = () => { when = msg(); }; // the room has to be there before the page scrolls to the box
    $('save-pack').click();
    await vi.waitFor(() => expect(when).toBe('60px'));
    document.querySelector<HTMLElement>('.status-close')?.click();
    expect(msg()).toBe('0px');
  });
  it('the button stays under the pointer when the joke comes in above it', async () => {
    await open();
    const moved = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    $('preview-line').getBoundingClientRect = () => ({ top: $('preview').textContent === '' ? 300 : 372 }) as DOMRect;
    $('preview-line').click();
    expect(moved).toHaveBeenCalledWith(0, 72);
    $('preview-line').click(); // another joke, as tall: nothing moves
    expect(moved).toHaveBeenCalledTimes(1);
    moved.mockRestore();
  });
  it('a joke goes from the bar with the group it was in', async () => {
    await open();
    $('preview-line').click();
    $('remove-tier-1').click();
    expect($('preview').textContent).toBe('');
  });
  it('in a very low window the joke is shown whole', () => {
    expect(css.indexOf('@media (max-height: 480px) { .preview { max-height: none; } }')).toBeGreaterThan(css.indexOf('\n.preview {'));
  });
  it('a message goes over the bar only while the two would meet', async () => {
    bottomAt = 600;
    await open();
    expect(lift()).toBe('72px');
    const scrolledTo = (y: number): string => { bottomAt = y; window.dispatchEvent(new Event('scroll')); return lift(); };
    expect(scrolledTo(560)).toBe('112px'); // coming loose, near the end of the page
    expect(scrolledTo(400)).toBe('0px'); // well above it
    expect(scrolledTo(900)).toBe('0px'); // not in sight yet
    bottomAt = 600;
    expect(css).toMatch(/\.status \{[^}]*bottom: calc\(16px \+ var\(--lift, 0px\)\);/);
  });
});

describe('numbers past a thousand', () => {
  it('have a comma, on the page, on the receipt, in the post and in the popup', async () => {
    const many = { ...stats, dodged: 1234, refreshes: 12345, covered: 1000 };
    await options({ [KEYS.stats]: many });
    expect(['stat-dodged', 'stat-refreshes', 'stat-covered'].map((id) => $(id).textContent)).toEqual(['1,234', '12,345', '1,000']);
    expect(drawn).toEqual(expect.arrayContaining(['1,234', '12,345']));
    expect($('post-text').textContent).toBe("I've dodged 1,234 YouTube ads. Nobody asked.");
    document.body.innerHTML = '<main id="app"></main>';
    (await mountPopup(document, { store: memoryStore({ [KEYS.stats]: many }), version: '1', openOptions: vi.fn(), openWelcome: vi.fn() }))();
    expect(['count', 'refreshes', 'covered'].map((id) => $(id).textContent)).toEqual(['1,234', '12,345', '1,000']);
    expect($('milestone').textContent).toContain("That's 1,234 gone.");
  });
});

describe('found while looking at every page', () => {
  it('a figure by itself has no rule of its own, right on top of the next one', () => {
    expect(readFileSync('src/popup/popup.css', 'utf8')).toMatch(/\.row:first-child:last-child \{[^}]*border-bottom: 0;/);
    expect(readFileSync('src/options/options.css', 'utf8')).toMatch(/\.total:not\(:has\(~ \.row:not\(\[hidden\]\)\)\) \{[^}]*border-bottom: 0;/);
  });
  it('one very long word of your own is broken on the cover, not cut off at its edge', () => {
    expect(readFileSync('src/content/overlay.ts', 'utf8')).toMatch(/\.line \{[^}]*overflow-wrap: anywhere;/);
  });
  it('the demo button can still be read while the demo plays: greyed by its colours, not by fading it', () => {
    const rule = /\.demo-frame > \.btn\[aria-disabled\][^{]*\{([^}]*)\}/.exec(readFileSync('src/welcome/welcome.css', 'utf8'))?.[1] ?? '';
    expect(rule).toContain('color: var(--muted)');
    expect(rule).not.toContain('opacity');
  });
});
