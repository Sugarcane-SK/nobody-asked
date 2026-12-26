import { describe, expect, it } from 'vitest';
import { DEFAULT_PACK, EDGY_PACK, type RoastPack } from '../src/core/roasts';
import { DEFAULT_SETTINGS, parseCustomPack, parseSettings, resolvePack } from '../src/core/settings';
import { chromeLocalStore, memoryStore } from '../src/core/storage';

const custom: RoastPack = {
  name: 'Mine',
  spotted: [{ from: 0, lines: ['a'] }],
  checking: ['b'],
  cleared: ['c'],
  gaveUp: ['d'],
};

describe('parseSettings', () => {
  it('keeps the card choices, and ignores nonsense in them', () => {
    const ok = parseSettings({ cardDate: true, cardAdTime: false, cardRoast: 'Nice try.', roastInText: false });
    expect(ok).toMatchObject({ cardDate: true, cardAdTime: false, cardRoast: 'Nice try.', roastInText: false, roastOnCard: true });
    const bad = parseSettings({ cardDate: 'yes', cardRoast: 'x'.repeat(500), roastOnCard: 0 });
    expect(bad).toMatchObject({ cardDate: false, cardRoast: '', roastOnCard: true });
    expect(parseSettings({ cardRoast: 'two\nlines' }).cardRoast).toBe('');
  });

  it('defaults when nothing valid is stored', () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('nope')).toEqual(DEFAULT_SETTINGS);
  });

  it('takes valid fields and defaults the rest', () => {
    expect(parseSettings({ enabled: false, packChoice: 'corporate', sound: true, maxReloads: 10, cardStyle: 'minimal' })).toEqual({
      enabled: false,
      theme: 'light',
      mode: 'refresh',
      inFullScreen: 'cover',
      countPrivate: false,
      refreshWait: 'read',
      packChoice: 'corporate',
      sound: true,
      maxReloads: 10,
      cardStyle: 'minimal',
      cardDate: false, cardAdTime: true, cardRefreshes: true, cardLongest: true, cardGaveUp: true, cardRoast: '', roastOnCard: true, roastInText: true,
    });
    // odd numbers and unknown designs fall back, they are not clamped or trusted
    for (const maxReloads of [0, 1, 7, 41, 1e9, -5, '10', null]) expect(parseSettings({ maxReloads }).maxReloads).toBe(40);
    expect(parseSettings({ cardStyle: 'vaporwave' }).cardStyle).toBe('receipt');
    expect(parseSettings({ enabled: 'yes', packChoice: 'wild', sound: 1 })).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps "mute and cover" only when it is exactly that; anything else is the refreshing default', () => {
    expect(parseSettings({ mode: 'cover' }).mode).toBe('cover');
    for (const mode of ['refresh', 'Cover', 'both', '', 1, true, null, undefined, {}]) expect(parseSettings({ mode }).mode).toBe('refresh');
  });

  it('is on, mild and silent by default, keeps refreshing up to 40, and shares the receipt', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      enabled: true, theme: 'light', mode: 'refresh', inFullScreen: 'cover', countPrivate: false, refreshWait: 'read', packChoice: 'mild', sound: false, maxReloads: 40, cardStyle: 'receipt',
      cardDate: false, cardAdTime: true, cardRefreshes: true, cardLongest: true, cardGaveUp: true, cardRoast: '', roastOnCard: true, roastInText: true,
    });
  });
});

describe('resolvePack', () => {
  it('maps the choice to a pack', () => {
    expect(resolvePack({ ...DEFAULT_SETTINGS, packChoice: 'mild' }, custom)).toBe(DEFAULT_PACK);
    expect(resolvePack({ ...DEFAULT_SETTINGS, packChoice: 'edgy' }, custom)).toBe(EDGY_PACK);
    expect(resolvePack({ ...DEFAULT_SETTINGS, packChoice: 'custom' }, custom)).toBe(custom);
  });

  it('falls back to mild when custom is chosen but nothing valid is saved', () => {
    expect(resolvePack({ ...DEFAULT_SETTINGS, packChoice: 'custom' }, null)).toBe(DEFAULT_PACK);
  });
});

describe('parseCustomPack', () => {
  it('accepts a valid pack and rejects tampered storage', () => {
    expect(parseCustomPack(JSON.parse(JSON.stringify(custom)))).toEqual(custom);
    expect(parseCustomPack({ ...custom, cleared: [] })).toBeNull();
    expect(parseCustomPack('garbage')).toBeNull();
    expect(parseCustomPack(undefined)).toBeNull();
    expect(parseCustomPack(null)).toBeNull();
  });
});

describe('storage', () => {
  it('memoryStore reads, writes and notifies', async () => {
    const store = memoryStore({ a: 1 });
    const seen: [string, unknown][] = [];
    const off = store.subscribe((k, v) => seen.push([k, v]));
    await store.set({ b: 2 });
    expect(await store.get(['a', 'b', 'missing'])).toEqual({ a: 1, b: 2 });
    expect(seen).toEqual([['b', 2]]);
    off();
    await store.set({ c: 3 });
    expect(seen).toHaveLength(1);
  });

  it('chromeLocalStore is null without chrome.storage and wraps it when present', async () => {
    expect(chromeLocalStore()).toBeNull();

    const backing: Record<string, unknown> = { settings: { enabled: false } };
    const listeners: ((c: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
    (globalThis as { chrome?: unknown }).chrome = {
      storage: {
        local: {
          get: (keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in backing).map((k) => [k, backing[k]]))),
          set: (items: Record<string, unknown>) => {
            Object.assign(backing, items);
            return Promise.resolve();
          },
        },
        onChanged: {
          addListener: (l: (typeof listeners)[number]) => listeners.push(l),
          removeListener: (l: (typeof listeners)[number]) => listeners.splice(listeners.indexOf(l), 1),
        },
      },
    };
    try {
      const store = chromeLocalStore();
      expect(store).not.toBeNull();
      expect(await store?.get(['settings'])).toEqual({ settings: { enabled: false } });

      const seen: [string, unknown][] = [];
      const off = store?.subscribe((k, v) => seen.push([k, v]));
      listeners[0]?.({ stats: { newValue: { dodged: 1 } } }, 'local');
      listeners[0]?.({ stats: { newValue: { dodged: 2 } } }, 'sync'); // other areas are ignored
      expect(seen).toEqual([['stats', { dodged: 1 }]]);
      off?.();
      expect(listeners).toHaveLength(0);
    } finally {
      delete (globalThis as { chrome?: unknown }).chrome;
    }
  });
});
