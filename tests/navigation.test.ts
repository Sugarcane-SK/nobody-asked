import { describe, expect, it, vi } from 'vitest';
import { KEYS, memoryStore } from '../src/core/storage';
import { openOptions } from '../src/popup/open-options';
import { closeThisTab } from '../src/welcome/close-tab';

describe('"Got it" on the welcome page', () => {
  // window.close() is ignored once a tab has history, e.g. after "Replay the welcome tour"
  it('closes the tab it is in, through the tabs API', async () => {
    const remove = vi.fn(() => Promise.resolve());
    const fallback = vi.fn();
    await closeThisTab({ getCurrent: () => Promise.resolve({ id: 7 }), remove }, fallback);
    expect(remove).toHaveBeenCalledWith(7);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('falls back to window.close() if the browser cannot say which tab this is', async () => {
    const fallback = vi.fn();
    await closeThisTab({ getCurrent: () => Promise.resolve(undefined), remove: vi.fn() }, fallback);
    expect(fallback).toHaveBeenCalledTimes(1);
  });
});

describe('opening settings from the popup', () => {
  it('saves the section first, then asks Chrome for the settings tab, which reuses an open one', async () => {
    const store = memoryStore();
    const seen: unknown[] = [];
    const openOptionsPage = vi.fn(() => {
      seen.push(store.data[KEYS.jump]);
      return Promise.resolve();
    });
    await openOptions(store, { openOptionsPage }, 'stats', 123);
    expect(seen).toEqual([{ section: 'stats', at: 123 }]);
  });

  it('just opens settings when no section is asked for', async () => {
    const store = memoryStore();
    const openOptionsPage = vi.fn(() => Promise.resolve());
    await openOptions(store, { openOptionsPage });
    expect(openOptionsPage).toHaveBeenCalledTimes(1);
    expect(store.data[KEYS.jump]).toBeUndefined();
  });
});
