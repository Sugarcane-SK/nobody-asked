// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_PACKS, DEFAULT_PACK } from '../src/core/roasts';
import { MILESTONE_KEY } from '../src/core/milestones';
import { UNDONE } from '../src/core/skip-desk';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountPopup, type PopupDeps } from '../src/popup/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`#${id} not found`);
  return node as T;
};
const maybe = (id: string): HTMLElement | null => document.getElementById(id);
const text = (id: string): string => $(id).textContent ?? '';

const STATS = { dodged: 7, refreshes: 15, secondsDodged: 107, longestFight: 3, gaveUp: 0, since: 5 };

let clock = 1_000_000;
const stop: (() => void)[] = [];

async function mount(initial: Record<string, unknown> = {}, over: Partial<PopupDeps> = {}) {
  document.body.innerHTML = '<main id="app"></main>';
  const store = memoryStore(initial);
  // the page script in the tab under the popup answers (where it does not: tests/laptop-reports.test.ts)
  store.subscribe((key, value) => { if (key === KEYS.ping && value !== 0) void store.set({ [KEYS.ping]: 0 }); });
  const deps = {
    store,
    openOptions: vi.fn(),
    openWelcome: vi.fn(),
    version: '9.9.9',
    now: () => clock,
    ...over,
  };
  stop.push(await mountPopup(document, deps));
  return { store, deps };
}

beforeEach(() => {
  clock = 1_000_000;
  vi.useFakeTimers();
});
afterEach(() => {
  while (stop.length > 0) stop.pop()?.();
  vi.useRealTimers();
});

describe('popup: first run', () => {
  it('says nothing yet, shows a zero, and offers the demo', async () => {
    const { deps } = await mount();
    expect(maybe('first-run')).not.toBeNull();
    expect(text('count')).toBe('0');
    expect(text('status')).toContain("It's on, with nothing to dodge.");
    expect($('skip-next').textContent).toBe('Let the next ad play'); // the guides send new viewers to it
    $('demo-link').click();
    expect(deps.openWelcome).toHaveBeenCalledTimes(1);
  });
});

describe('popup: ready (has history)', () => {
  it('shows the lifetime numbers', async () => {
    await mount({ [KEYS.stats]: STATS });
    expect(maybe('first-run')).toBeNull();
    expect(text('count')).toBe('7');
    expect(text('refreshes')).toBe('15');
    expect(text('longest')).toBe('3 refreshes');
    expect(text('version')).toBe('v9.9.9');
  });

  it('arms and undoes the one-shot "let the next ad play"', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS });
    expect(text('skip-next')).toBe('Let the next ad play');
    $('skip-next').click();
    await vi.waitFor(() => expect(store.data[KEYS.skipNext]).toBeTypeOf('number'));
    expect(text('skip-next')).toMatch(/^The next ad will play if it turns up before .+\. Undo$/);
    // the words carry the state; "pressed" on top of them would be read as "Undo, pressed"
    expect($('skip-next').hasAttribute('aria-pressed')).toBe(false);
    expect($('skip-next').classList.contains('on')).toBe(true);
    $('skip-next').click();
    // not `false`: that is what a page leaves behind that has taken it, and may still give it back
    await vi.waitFor(() => expect(store.data[KEYS.skipNext]).toBe(UNDONE));
    expect(text('skip-next')).toBe('Let the next ad play');
  });

  it('shows an already-armed flag from storage', async () => {
    await mount({ [KEYS.stats]: STATS, [KEYS.skipNext]: 1_000_000 });
    expect(text('skip-next')).toMatch(/^The next ad will play if it turns up before .+\. Undo$/);
  });

  it('keeps keyboard focus on the control you just used', async () => {
    await mount({ [KEYS.stats]: STATS });
    $('skip-next').focus();
    $('skip-next').click();
    expect(document.activeElement?.id).toBe('skip-next');
  });
});

describe('popup: an episode in progress', () => {
  const live = (over: Record<string, unknown> = {}) => ({ phase: 'dodging', reloads: 1, at: clock - 500, ...over });

  it('shows which try this is and a way to stop it, with no progress bars', async () => {
    await mount({ [KEYS.stats]: STATS, [KEYS.live]: live() });
    expect(text('status')).toContain("It's dodging an ad. Second go.");
    expect(document.querySelector('.attempts')).toBeNull();
    expect(maybe('skip-next')).toBeNull();
    expect(text('let-this-play')).toBe('Let this one play');
  });

  it('"let this one play" sends a fresh command to the page', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.live]: live() });
    $('let-this-play').click();
    await vi.waitFor(() => expect(store.data[KEYS.command]).toEqual({ kind: 'let-it-play', at: clock }));
  });

  it('the command names the tab that is showing the ad', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.live]: live({ tab: 42 }) });
    $('let-this-play').click();
    await vi.waitFor(() => expect(store.data[KEYS.command]).toEqual({ kind: 'let-it-play', at: clock, tab: 42 }));
  });

  it('two windows, both with an ad: it goes by the one it was opened over, until that one is done', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS });
    await store.set({ [KEYS.live]: live({ tab: 1, front: 900, reloads: 2 }) });
    await store.set({ [KEYS.live]: live({ tab: 2, front: 500, reloads: 0 }) });
    expect(text('status')).toContain('Third go.');
    $('let-this-play').click();
    await vi.waitFor(() => expect(store.data[KEYS.command]).toMatchObject({ tab: 1 }));
    // that one is done. The other goes on, and the popup is still open over the first (until 0.16.2 it changed over)
    await store.set({ [KEYS.live]: { phase: 'idle', reloads: 0, at: clock, tab: 1, front: 900 } });
    await store.set({ [KEYS.live]: live({ tab: 2, front: 500, reloads: 0 }) });
    expect(text('status')).toBe("It's on, with nothing to dodge.");
    expect(maybe('let-this-play')).toBeNull();
  });

  it('opened over a video with no ad, it does not take on the ad of another window', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.live]: live({ tab: 2, front: 500 }) });
    expect(maybe('let-this-play')).toBeNull(); // not for a moment: nobody has answered yet
    await store.set({ [KEYS.live]: { phase: 'idle', reloads: 0, at: clock, tab: 1, front: 900 } });
    await store.set({ [KEYS.live]: live({ tab: 2, front: 500 }) });
    expect(text('status')).toBe("It's on, with nothing to dodge.");
    expect(maybe('let-this-play')).toBeNull();
    await store.set({ [KEYS.live]: live({ tab: 1, front: 900 }) }); // an ad turns up there after all
    $('let-this-play').click();
    await vi.waitFor(() => expect(store.data[KEYS.command]).toMatchObject({ tab: 1 }));
  });

  it('what a window with no ad said before the popup was opened keeps nobody quiet', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.live]: { phase: 'idle', reloads: 0, at: clock - 50, tab: 1, front: 900 } });
    await store.set({ [KEYS.live]: live({ tab: 2, front: 500 }) });
    expect(maybe('let-this-play')).not.toBeNull();
  });

  describe('says where the ad is when it was opened over something else', () => {
    const WHERE = "It's in one of your YouTube windows.";
    const AGO = 60_000;
    it.each([
      ['dodging', 'It\'s dodging an ad. Second go.'],
      ['covering', "There's an ad, muted and covered."],
      ['awaiting', "That's one refresh. Is it gone?"],
    ])('%s', async (phase, words) => {
      const { store } = await mount({ [KEYS.stats]: STATS });
      await store.set({ [KEYS.live]: live({ tab: 2, front: clock - AGO, at: clock, phase }) });
      expect(text('status')).toBe(`${words} ${WHERE}`);
    });
    it('not over the page itself, in front until the popup opened, and however long the popup stays open', async () => {
      const { store } = await mount({ [KEYS.stats]: STATS });
      const front = clock - 200;
      await store.set({ [KEYS.live]: live({ tab: 2, front, at: clock }) });
      expect(text('status')).not.toContain(WHERE);
      clock += AGO;
      await store.set({ [KEYS.live]: live({ tab: 2, front, at: clock }) });
      expect(text('status')).toContain("It's dodging an ad.");
      expect(text('status')).not.toContain(WHERE);
    });
    it('not either while the last word from that page is a few seconds old: no sentence that comes and goes', async () => {
      await mount({ [KEYS.stats]: STATS, [KEYS.live]: live({ tab: 2, at: clock - 4500, front: clock - 4700 }) });
      expect(text('status')).toContain("It's dodging an ad.");
      expect(text('status')).not.toContain(WHERE);
    });
    it('counts from when it was opened, not from when a slow computer got it going', async () => {
      const opened = clock - 6000;
      await mount({ [KEYS.stats]: STATS, [KEYS.live]: live({ tab: 2, at: clock - 100, front: opened - 200 }) }, { openedAt: opened });
      expect(text('status')).toBe("It's dodging an ad. Second go.");
      expect(maybe('let-this-play')).not.toBeNull();
    });
    it('left four seconds before is somewhere else', async () => {
      const { store } = await mount({ [KEYS.stats]: STATS });
      await store.set({ [KEYS.live]: live({ tab: 2, front: clock - 4000, at: clock }) });
      expect(text('status')).toContain(WHERE);
    });
  });

  it('a window that went without a word does not hold the popup for good', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS });
    await store.set({ [KEYS.live]: live({ tab: 1, front: clock - 100, at: clock }) });
    clock += 25_000;
    await store.set({ [KEYS.live]: live({ tab: 2, front: 500, at: clock }) });
    $('let-this-play').click();
    await vi.waitFor(() => expect(store.data[KEYS.command]).toMatchObject({ tab: 2 }));
  });

  it('goes on asking until the page under it answers: that one may still be loading', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS });
    const asked: unknown[] = [];
    store.subscribe((key, value) => { if (key === KEYS.ping && value !== 0) asked.push(value); });
    await store.set({ [KEYS.live]: { phase: 'idle', reloads: 0, at: clock, tab: 2, front: 500 } });
    await vi.advanceTimersByTimeAsync(6500);
    expect(asked.length).toBeGreaterThanOrEqual(3);
    await store.set({ [KEYS.live]: { phase: 'idle', reloads: 0, at: clock, tab: 1, front: clock - 100 } });
    asked.length = 0;
    await vi.advanceTimersByTimeAsync(6500);
    expect(asked).toEqual([]);
  });

  it('follows the page live, and fades back to ready when the page goes quiet', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS });
    expect(text('status')).toContain('with nothing to dodge');
    await store.set({ [KEYS.live]: live({ phase: 'awaiting', reloads: 2 }) });
    expect(text('status')).toContain("That's two refreshes. Is it gone?");

    clock += 25_000; // the tab was closed: nobody refreshed the status
    vi.advanceTimersByTime(2100);
    expect(text('status')).toContain('with nothing to dodge');
  });

  it('updates the numbers when a dodge finishes in another tab', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS });
    await store.set({ [KEYS.stats]: { ...STATS, dodged: 8 } });
    expect(text('count')).toBe('8');
  });
});

describe('popup: the switch and the off state', () => {
  it('the switch turns the extension off and shows the off state', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS });
    const sw = $<HTMLInputElement>('enabled');
    expect(sw.checked).toBe(true);
    sw.checked = false;
    sw.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect((store.data[KEYS.settings] as { enabled: boolean }).enabled).toBe(false));
    expect(text('status')).toContain("It's off. Ads play as normal.");
    expect(maybe('skip-next')).toBeNull();
    expect(maybe('pack')).toBeNull(); // nothing to choose while off
    expect(document.querySelector('.hero')?.classList.contains('dimmed')).toBe(true);
  });

  it('"Turn back on" switches it on again', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.settings]: { enabled: false, packChoice: 'mild', sound: false } });
    expect($<HTMLInputElement>('enabled').checked).toBe(false);
    $('turn-on').click();
    await vi.waitFor(() => expect((store.data[KEYS.settings] as { enabled: boolean }).enabled).toBe(true));
    expect($<HTMLInputElement>('enabled').checked).toBe(true);
    expect(text('status')).toContain('with nothing to dodge');
  });

  it('keeps the user\'s other settings when it flips the switch', async () => {
    const { store } = await mount({ [KEYS.settings]: { enabled: true, packChoice: 'edgy', sound: true } });
    const sw = $<HTMLInputElement>('enabled');
    sw.checked = false;
    sw.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(store.data[KEYS.settings]).toMatchObject({ enabled: false, packChoice: 'edgy', sound: true }));
  });
});

describe('popup: roast pack', () => {
  const pick = (value: string): void => {
    const select = $<HTMLSelectElement>('pack');
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const options = (): HTMLOptionElement[] => [...$<HTMLSelectElement>('pack').options];

  it('offers every built-in pack plus your own, and switches', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS });
    expect(options().map((o) => o.value)).toEqual(['mild', 'british', 'american', 'edgy', 'corporate', 'hinglish', 'custom']);
    expect($<HTMLSelectElement>('pack').value).toBe('mild');
    pick('corporate');
    await vi.waitFor(() => expect((store.data[KEYS.settings] as { packChoice: string }).packChoice).toBe('corporate'));
    expect($<HTMLSelectElement>('pack').value).toBe('corporate');
  });

  // a redraw replaces the <select>, which snaps its open list shut while the user is choosing
  it('leaves the list alone while nothing on screen has changed', async () => {
    const dodging = { phase: 'dodging', reloads: 1, at: clock };
    const { store } = await mount({ [KEYS.stats]: STATS });
    const select = $('pack');
    vi.advanceTimersByTime(10_000); // the popup re-checks on a timer
    expect($('pack')).toBe(select);

    await store.set({ [KEYS.live]: dodging });
    const during = $('pack');
    await store.set({ [KEYS.live]: { ...dodging, at: clock + 1 } }); // the page reports in again, same news
    vi.advanceTimersByTime(2100);
    expect($('pack')).toBe(during);
  });

  it('opens only from the box itself, not from the word or the space beside it', async () => {
    await mount({ [KEYS.stats]: STATS });
    const clicked = vi.fn();
    $('pack').addEventListener('click', clicked);
    document.querySelector<HTMLElement>('.pack')!.click();
    document.querySelector<HTMLElement>('.pack span')?.click();
    expect(clicked).not.toHaveBeenCalled();
  });

  it('names each pack the same way the settings page does', async () => {
    await mount({ [KEYS.stats]: STATS });
    expect(options().slice(0, -1).map((o) => o.textContent)).toEqual(BUILT_IN_PACKS.map(({ pack }) => pack.name));
  });

  it('"My own" is disabled until a custom pack has been saved', async () => {
    await mount({ [KEYS.stats]: STATS });
    expect(options().at(-1)?.disabled).toBe(true);
    await mount({ [KEYS.stats]: STATS, [KEYS.customPack]: { ...DEFAULT_PACK, name: 'Mine' } });
    expect(options().at(-1)?.disabled).toBe(false);
  });

  // Found in the bug hunt of 2026-12-15: the stored choice can be "custom" while no custom pack can be read. The mild
  // pack runs then, so that is the one to show, not a greyed-out "My own (not saved yet)".
  it('shows the pack that really runs when the choice is "custom" but no pack can be read', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.settings]: { packChoice: 'custom' }, [KEYS.customPack]: { name: 'old layout' } });
    expect($<HTMLSelectElement>('pack').value).toBe('mild');
    // looking is not choosing: the stored choice stays, so the pack is back the moment it can be read
    expect((store.data[KEYS.settings] as { packChoice: string }).packChoice).toBe('custom');
    await store.set({ [KEYS.customPack]: { ...DEFAULT_PACK, name: 'Mine' } });
    await vi.advanceTimersByTimeAsync(0);
    expect($<HTMLSelectElement>('pack').value).toBe('custom');
  });
});

describe('popup: footer, errors and safety', () => {
  it('links to the stats section and to settings, using the names the options page uses', async () => {
    const { deps } = await mount({ [KEYS.stats]: STATS });
    expect(text('link-stats')).toBe('Stats & Sharing');
    expect(text('link-settings')).toBe('Settings');
    $('link-stats').click();
    $('link-settings').click();
    expect(deps.openOptions).toHaveBeenNthCalledWith(1, 'stats');
    expect(deps.openOptions).toHaveBeenNthCalledWith(2);
  });

  it('says so when a save fails, and does not crash', async () => {
    const store = { ...memoryStore({ [KEYS.stats]: STATS }), set: () => Promise.reject(new Error('quota')) };
    await mount({}, { store });
    $('skip-next').click();
    await vi.waitFor(() => expect(maybe('problem')).not.toBeNull());
    expect(text('problem')).toContain("That didn't save");
    expect(text('skip-next')).toBe('Let the next ad play'); // shows what is really saved
  });

  it('puts the switch and the roast list back when a save fails', async () => {
    const store = { ...memoryStore({ [KEYS.stats]: STATS }), set: () => Promise.reject(new Error('quota')) };
    await mount({}, { store });
    const sw = $<HTMLInputElement>('enabled');
    sw.checked = false;
    sw.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect($<HTMLInputElement>('enabled').checked).toBe(true));
    expect(text('status')).toContain('with nothing to dodge');

    const select = $<HTMLSelectElement>('pack');
    select.value = 'corporate';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect($<HTMLSelectElement>('pack').value).toBe('mild'));
  });

  it('ignores corrupt stored values', async () => {
    await mount({ [KEYS.stats]: 'garbage', [KEYS.live]: { phase: 'exploded' }, [KEYS.settings]: 42, [KEYS.skipNext]: 'yes' });
    expect(text('count')).toBe('0');
    expect(text('status')).toContain('with nothing to dodge');
  });

  it('the status line is announced politely to screen readers', async () => {
    await mount({ [KEYS.stats]: STATS });
    expect($('status').getAttribute('role')).toBe('status');
    expect($('status').getAttribute('aria-live')).toBe('polite');
    // named by words everyone can see, and pressing the words works too
    const label = $('enabled').closest('label') as HTMLLabelElement;
    expect(label.textContent).toBe('Dodge ads');
    expect($('enabled').hasAttribute('aria-label')).toBe(false);
    label.click();
    expect($<HTMLInputElement>('enabled').checked).toBe(false);
  });
});

describe('popup: figures say what they count', () => {
  it('gives the longest argument its unit, as the settings page does', async () => {
    await mount({ [KEYS.stats]: STATS });
    expect($('longest').parentElement?.textContent).toContain('Longest argument3 refreshes');
  });
});

describe('popup: found by the audit', () => {
  it('moves focus to the switch when "Turn back on" has done its job and gone', async () => {
    await mount({ [KEYS.settings]: { enabled: false } });
    $('turn-on').focus();
    $('turn-on').click();
    expect(maybe('turn-on')).toBeNull();
    expect(document.activeElement?.id).toBe('enabled');
  });

  it('moves focus to the switch when "Let this one play" goes away', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.live]: { phase: 'dodging', reloads: 0, at: clock } });
    $('let-this-play').focus();
    $('let-this-play').click();
    await store.set({ [KEYS.live]: { phase: 'letting-play', reloads: 0, at: clock } });
    expect(maybe('let-this-play')).toBeNull();
    expect(document.activeElement?.id).toBe('enabled');
  });

  it('keeps the same status node and only changes its words', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS });
    const node = $('status');
    const seen: MutationRecord[] = [];
    const watch = new MutationObserver((records) => void seen.push(...records));
    watch.observe(document.getElementById('app') as HTMLElement, { childList: true });
    await store.set({ [KEYS.live]: { phase: 'dodging', reloads: 0, at: clock } });
    await store.set({ [KEYS.stats]: { ...STATS, dodged: 8 } });
    seen.push(...watch.takeRecords());
    watch.disconnect();
    expect($('status')).toBe(node);
    expect(node.isConnected).toBe(true);
    expect(text('status')).toContain("It's dodging an ad. First go.");
    expect(seen).toEqual([]); // the live region was never taken out and put back
  });
});

describe('popup: "mute and cover" mode', () => {
  it('says an ad is covered, offers "Let this one play", and counts nothing as dodged', async () => {
    const { store } = await mount({
      [KEYS.settings]: { mode: 'cover' },
      [KEYS.stats]: { ...STATS, covered: 4 },
      [KEYS.live]: { phase: 'covering', reloads: 0, at: clock },
    });
    expect(text('status')).toContain("There's an ad, muted and covered.");
    expect(text('count')).toBe('7');
    expect(text('covered')).toBe('4');
    $('let-this-play').click();
    expect(store.data[KEYS.command]).toMatchObject({ kind: 'let-it-play' });
  });

  it('has no covered line for someone who has never used the mode', async () => {
    await mount({ [KEYS.stats]: STATS });
    expect(maybe('covered')).toBeNull();
  });

  it('on a first run in that mode, does not promise a dodge', async () => {
    await mount({ [KEYS.settings]: { mode: 'cover' } });
    expect($('first-run').textContent).toContain('the first ad it covers');
    expect($('first-run').textContent).not.toContain('it dodges');
  });

  it('covered ads alone are not "nothing yet", and are not dodges', async () => {
    await mount({ [KEYS.settings]: { mode: 'cover' }, [KEYS.stats]: { covered: 2 } });
    expect(maybe('first-run')).toBeNull();
    // under their own name, as the big number: "0 ads dodged" says nothing here (0.17.0)
    expect($('count').closest('.row')?.textContent).toBe('Ads covered2');
  });
});

describe("popup: a dry line when the count passes a round number", () => {
  const dodged = (n: number) => ({ ...STATS, dodged: n });

  it("says nothing under 10, and stores nothing", async () => {
    const { store } = await mount({ [KEYS.stats]: dodged(9) });
    expect(maybe("milestone")).toBeNull();
    expect(store.data[MILESTONE_KEY]).toBeUndefined();
  });

  it("shows one line the first time the popup opens after 50, and not again", async () => {
    const first = await mount({ [KEYS.stats]: dodged(50) }, { rand: () => 0 });
    expect(text("milestone")).toBe("That's 50 gone. Nobody asked for them.");
    await vi.waitFor(() => expect(first.store.data[MILESTONE_KEY]).toBe(50));
    const again = await mount({ [KEYS.stats]: dodged(50), [MILESTONE_KEY]: 50 }, { rand: () => 0 });
    expect(maybe("milestone")).toBeNull();
    expect(again.store.data[MILESTONE_KEY]).toBe(50);
  });

  it("shows the higher of two passed since the last time", async () => {
    await mount({ [KEYS.stats]: dodged(60), [MILESTONE_KEY]: 10 }, { rand: () => 0 });
    expect(text("milestone")).toContain("That's 60 gone."); // the real count
  });

  it("shows nothing and keeps the memory when the count is below it (the Reset button clears the memory itself)", async () => {
    const { store } = await mount({ [KEYS.stats]: dodged(12), [MILESTONE_KEY]: 100 }, { rand: () => 0 });
    expect(maybe("milestone")).toBeNull();
    await vi.advanceTimersByTimeAsync(50);
    expect(store.data[MILESTONE_KEY]).toBe(100);
  });

  it("does not forget the memory when the stored stats cannot be read", async () => {
    const { store } = await mount({ [KEYS.stats]: "damaged", [MILESTONE_KEY]: 50 }, { rand: () => 0 });
    await vi.advanceTimersByTimeAsync(50);
    expect(store.data[MILESTONE_KEY]).toBe(50);
  });

  it("still opens when the store throws at once instead of failing later", async () => {
    document.body.innerHTML = "<main id=\"app\"></main>";
    const real = memoryStore({ [KEYS.stats]: dodged(25) });
    stop.push(await mountPopup(document, { store: { ...real, set: () => { throw new Error("closed"); } }, openOptions: vi.fn(), openWelcome: vi.fn(), version: "9.9.9", now: () => clock, rand: () => 0 }));
    expect(maybe("milestone")).not.toBeNull();
  });

  it("ignores a damaged stored value", async () => {
    await mount({ [KEYS.stats]: dodged(10), [MILESTONE_KEY]: "lots" }, { rand: () => 0 });
    expect(text("milestone")).toContain("10");
  });

  it("is plain text in a plain paragraph, and a failed save is not shown as an error", async () => {
    document.body.innerHTML = "<main id=\"app\"></main>";
    const real = memoryStore({ [KEYS.stats]: dodged(25) });
    stop.push(
      await mountPopup(document, {
        store: { ...real, set: () => Promise.reject(new Error("full")) },
        openOptions: vi.fn(),
        openWelcome: vi.fn(),
        version: "9.9.9",
        now: () => clock,
        rand: () => 0,
      }),
    );
    await vi.advanceTimersByTimeAsync(50);
    expect($("milestone").tagName).toBe("P");
    expect($("milestone").children.length).toBe(0);
    expect(maybe("problem")).toBeNull();
  });
});

describe("popup: first run and the milestone wording", () => {
  it("offers the demo before the button that lets an ad play", async () => {
    await mount();
    const ids = [...document.querySelectorAll(".actions button")].map((b) => b.id);
    expect(ids.indexOf("demo-link")).toBeLessThan(ids.indexOf("skip-next"));
  });

  it("every milestone line reads as a mark passed, so it cannot look like the count is wrong", async () => {
    const { MILESTONE_LINES } = await import("../src/core/milestones");
    for (const line of MILESTONE_LINES) expect(line.startsWith("That's {n} gone. ")).toBe(true);
  });
});

describe('popup over a private window', () => {
  const QUIET = "It's on. What happens in a private window stays there. The button on the cover still works.";
  const SETTINGS = { enabled: true, mode: 'cover', packChoice: 'mild', sound: false };
  const OTHERS_AD = { phase: 'covering', reloads: 0, at: 1_000_000, tab: 2, front: 1_000_000 - 100 };
  const inPrivate = (over: Partial<PopupDeps> = {}): Partial<PopupDeps> => ({ isPrivate: () => Promise.resolve(true), ...over });

  it('says that it says nothing, and never that there is nothing to dodge', async () => {
    await mount({ [KEYS.stats]: STATS, [KEYS.settings]: SETTINGS }, inPrivate());
    expect(text('status')).toBe(QUIET);
    expect(maybe('let-this-play')).toBeNull();
    expect(text('skip-next')).toBe('Let the next ad play');
  });
  it('and does not offer the ad of an ordinary window, there from the start or turning up later', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.settings]: SETTINGS, [KEYS.live]: OTHERS_AD }, inPrivate());
    expect(maybe('let-this-play')).toBeNull();
    await store.set({ [KEYS.live]: { ...OTHERS_AD, reloads: 1 } });
    expect(text('status')).toBe(QUIET);
    expect(maybe('let-this-play')).toBeNull();
  });
  it('also where an older version was told to count it', async () => {
    await mount({ [KEYS.stats]: STATS, [KEYS.settings]: { ...SETTINGS, countPrivate: true } }, inPrivate());
    expect(text('status')).toBe(QUIET);
  });
  it('switched off, it says that first', async () => {
    await mount({ [KEYS.stats]: STATS, [KEYS.settings]: { ...SETTINGS, enabled: false } }, inPrivate());
    expect(text('status')).toBe("It's off. Ads play as normal.");
  });
  it('with nobody answering it still says what to do', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const store = memoryStore({ [KEYS.settings]: SETTINGS });
    stop.push(await mountPopup(document, { store, openOptions: vi.fn(), openWelcome: vi.fn(), version: '9', now: () => clock, ...inPrivate() }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(text('status')).toBe("It's on, but not in this tab. If this is YouTube, refresh the page.");
  });
  it('on a first run it promises nothing it will not do: an ad there never shows up in the popup', async () => {
    await mount({ [KEYS.settings]: SETTINGS }, inPrivate());
    expect(text('first-run')).not.toContain('Put a YouTube video on');
    expect(text('first-run')).toContain("Ads in private windows aren't counted.");
    await mount({ [KEYS.settings]: SETTINGS });
    expect(text('first-run')).toContain('Put a YouTube video on');
  });
  it('asks once and no more: an answer from an ordinary window is no use here', async () => {
    const { store } = await mount({ [KEYS.stats]: STATS, [KEYS.settings]: SETTINGS }, inPrivate());
    const asked: unknown[] = [];
    store.subscribe((key, value) => { if (key === KEYS.ping && value !== 0) asked.push(value); });
    await store.set({ [KEYS.live]: { phase: 'idle', reloads: 0, at: clock, tab: 2, front: 500 } });
    await vi.advanceTimersByTimeAsync(9000);
    expect(asked).toEqual([]);
  });
  it('another window reporting does not mean that anybody is here', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const store = memoryStore({ [KEYS.stats]: STATS, [KEYS.settings]: SETTINGS });
    stop.push(await mountPopup(document, { store, openOptions: vi.fn(), openWelcome: vi.fn(), version: '9', now: () => clock, ...inPrivate() }));
    await store.set({ [KEYS.live]: OTHERS_AD });
    await vi.advanceTimersByTimeAsync(1000);
    expect(text('status')).toBe("It's on, but not in this tab. If this is YouTube, refresh the page.");
  });
  // Until 0.16.3 "not known yet" counted as an ordinary window, and the button then spoke for one (a review, 27 December 2026).
  const NOT_KNOWN = "It's on.";
  const slowly = async (isPrivate: () => Promise<boolean>, initial: Record<string, unknown> = {}) => {
    const opening = mount({ [KEYS.stats]: STATS, [KEYS.settings]: SETTINGS, ...initial }, { isPrivate });
    await vi.advanceTimersByTimeAsync(400);
    return opening;
  };
  it('a browser that never answers does not keep the popup blank, and no ad is offered', async () => {
    const { store } = await slowly(() => new Promise<boolean>(() => {}), { [KEYS.live]: OTHERS_AD });
    expect(text('status')).toBe(NOT_KNOWN);
    await store.set({ [KEYS.live]: { ...OTHERS_AD, reloads: 1 } });
    await vi.advanceTimersByTimeAsync(5000);
    expect(text('status')).toBe(NOT_KNOWN);
    expect(maybe('let-this-play')).toBeNull();
    expect(text('skip-next')).toBe('Let the next ad play');
    expect(text('count')).toBe('7');
  });
  it('a late yes: no ad is offered before it either', async () => {
    await slowly(() => new Promise((r) => setTimeout(r, 900, true)), { [KEYS.live]: OTHERS_AD });
    expect(text('status')).toBe(NOT_KNOWN);
    expect(maybe('let-this-play')).toBeNull();
    await vi.advanceTimersByTimeAsync(600);
    expect(text('status')).toBe(QUIET);
    expect(maybe('let-this-play')).toBeNull();
  });
  it('a late no: from then on the ad is offered as usual', async () => {
    await slowly(() => new Promise((r) => setTimeout(r, 900, false)), { [KEYS.live]: OTHERS_AD });
    expect(maybe('let-this-play')).toBeNull();
    await vi.advanceTimersByTimeAsync(600);
    expect(text('status')).toBe("There's an ad, muted and covered.");
    expect(maybe('let-this-play')).not.toBeNull();
  });
  it('an ad turning up takes "Let the next ad play" away: the keyboard is not left on the main switch', async () => {
    await slowly(() => new Promise((r) => setTimeout(r, 900, false)), { [KEYS.live]: OTHERS_AD });
    $('skip-next').focus();
    await vi.advanceTimersByTimeAsync(600);
    expect(maybe('skip-next')).toBeNull();
    expect(document.activeElement?.id).toBe('status');
  });
  it('a page that reported before a late no was there all along', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const store = memoryStore({ [KEYS.stats]: STATS, [KEYS.settings]: SETTINGS });
    const opening = mountPopup(document, { store, openOptions: vi.fn(), openWelcome: vi.fn(), version: '9', now: () => clock, isPrivate: () => new Promise((r) => setTimeout(r, 1500, false)) });
    await vi.advanceTimersByTimeAsync(400);
    stop.push(await opening);
    await store.set({ [KEYS.live]: { phase: 'idle', reloads: 0, at: clock, tab: 2, front: clock } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(text('status')).toBe("It's on, with nothing to dodge.");
  });
  it('on a first run it promises nothing until it knows', async () => {
    await slowly(() => new Promise((r) => setTimeout(r, 900, false)), { [KEYS.stats]: undefined });
    expect(text('first-run')).toContain('Nothing yet.');
    expect(text('first-run')).not.toContain('Put a YouTube video on');
    await vi.advanceTimersByTimeAsync(600);
    expect(text('first-run')).toContain('Put a YouTube video on');
  });
  it('what is saved while the browser is being asked is not missed', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const store = memoryStore({ [KEYS.stats]: STATS, [KEYS.settings]: SETTINGS });
    const isPrivate = async (): Promise<boolean> => { await store.set({ [KEYS.stats]: { ...STATS, dodged: 8 } }); return false; };
    stop.push(await mountPopup(document, { store, openOptions: vi.fn(), openWelcome: vi.fn(), version: '9', now: () => clock, isPrivate }));
    expect(text('count')).toBe('8');
  });
  it('a browser that will not say: no ad is offered', async () => {
    await mount({ [KEYS.stats]: STATS, [KEYS.settings]: SETTINGS, [KEYS.live]: OTHERS_AD }, { isPrivate: () => Promise.reject(new Error('no')) });
    await vi.advanceTimersByTimeAsync(400);
    expect(text('status')).toBe(NOT_KNOWN);
    expect(maybe('let-this-play')).toBeNull();
  });
});
