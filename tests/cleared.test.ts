// What was cleared stays out of sight as well, even where it is still stored: a tab closed half-way through saving an ad.
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { clearedKey, readHistory, readStats } from '../src/core/cleared';
import { EMPTY_STATS } from '../src/core/stats';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountPopup } from '../src/popup/page';

const NOW = Date.now();
const ad = (at: number) => ({ at, kind: 'pre', outcome: 'cleared', reloads: 2, durationMs: 9000, adSeconds: 15, resumeDeltaSec: null });
const STATS = { dodged: 74, refreshes: 210, secondsDodged: 3187, longestFight: 23, gaveUp: 0, covered: 4, since: NOW - 9000 };

describe('what was cleared', () => {
  it('is not shown', () => {
    expect(readHistory([ad(NOW - 9000), ad(NOW - 10)], NOW - 5000).map((e) => e.at)).toEqual([NOW - 10]);
    expect(readStats(STATS, NOW - 5000)).toEqual(EMPTY_STATS);
    expect(readStats({ ...STATS, since: NOW - 100 }, NOW - 5000).dodged).toBe(74);
  });
  it('nothing cleared, or a time still to come: everything is shown', () => {
    for (const note of [undefined, null, {}, 0, NOW + 3_600_000]) {
      expect(readHistory([ad(NOW - 9000)], note)).toHaveLength(1);
      expect(readStats(STATS, note).dodged).toBe(74);
    }
  });
  it('has a note of its own for each, so clearing both at once loses neither', () => {
    expect([clearedKey(KEYS.history), clearedKey(KEYS.stats)]).toEqual([KEYS.historyCleared, KEYS.statsCleared]);
  });
  it('in the popup neither, on opening or while it is open', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const store = memoryStore({ [KEYS.stats]: STATS });
    const stop = await mountPopup(document, { store, openOptions: vi.fn(), openWelcome: vi.fn(), version: '9' });
    const count = (): string | null | undefined => document.getElementById('count')?.textContent;
    expect(count()).toBe('74');
    await store.set({ [KEYS.stats]: EMPTY_STATS, [KEYS.statsCleared]: NOW });
    await store.set({ [KEYS.stats]: STATS }); // the old ones, put back by a tab that was just saving
    expect(count()).toBe('0');
    stop();
    document.body.innerHTML = '<main id="app"></main>';
    const again = await mountPopup(document, { store: memoryStore({ [KEYS.stats]: STATS, [KEYS.statsCleared]: NOW }), openOptions: vi.fn(), openWelcome: vi.fn(), version: '9' });
    expect(count()).toBe('0');
    again();
  });
});
