import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYS } from '../src/core/storage';

type Listener = (...args: never[]) => void;

/** A stand-in for the chrome.* APIs the background worker uses, with the listeners it registers. */
function stubChrome(data: Record<string, unknown> = {}) {
  const listeners = {
    clicked: [] as Listener[],
    installed: [] as ((details: { reason: string }) => void)[],
    startup: [] as Listener[],
    changed: [] as ((changes: Record<string, { newValue?: unknown }>, area: string) => void)[],
  };
  const setBadgeText = vi.fn(() => Promise.resolve());
  const setBadgeBackgroundColor = vi.fn(() => Promise.resolve());
  const openOptionsPage = vi.fn(() => Promise.resolve());
  const createTab = vi.fn(() => Promise.resolve({}));
  vi.stubGlobal('chrome', {
    action: {
      onClicked: { addListener: (f: Listener) => listeners.clicked.push(f) },
      setBadgeText,
      setBadgeBackgroundColor,
    },
    runtime: {
      onInstalled: { addListener: (f: (d: { reason: string }) => void) => listeners.installed.push(f) },
      onStartup: { addListener: (f: Listener) => listeners.startup.push(f) },
      onMessage: { addListener: vi.fn() }, // tests/one-press-one-ad.test.ts
      openOptionsPage,
      getURL: (path: string) => `chrome-extension://abc/${path}`,
    },
    tabs: { create: createTab },
    storage: {
      local: {
        get: (keys: string[]) =>
          Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
      },
      onChanged: {
        addListener: (f: (c: Record<string, { newValue?: unknown }>, a: string) => void) => listeners.changed.push(f),
        removeListener: vi.fn(),
      },
    },
  });
  return { data, listeners, setBadgeText, setBadgeBackgroundColor, openOptionsPage, createTab };
}

async function loadWorker(): Promise<void> {
  vi.resetModules();
  await import('../src/background');
}

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('background worker: badge', () => {
  it('says ON when the extension is enabled and nothing has been dodged yet', async () => {
    const c = stubChrome();
    await loadWorker();
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenCalledWith({ text: 'ON' }));
    expect(c.setBadgeBackgroundColor).toHaveBeenCalledWith({ color: '#13803f' });
  });

  it('shows the dodge count from storage when it wakes up', async () => {
    const c = stubChrome({ [KEYS.stats]: { dodged: 12, refreshes: 20, secondsDodged: 0, longestFight: 3, gaveUp: 0, since: 1 } });
    await loadWorker();
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenCalledWith({ text: '12' }));
  });

  it('leaves out what was reset since, even where it is stored again', async () => {
    const c = stubChrome({ [KEYS.stats]: { dodged: 12, refreshes: 20, secondsDodged: 0, longestFight: 3, gaveUp: 0, since: 1000 }, [KEYS.statsCleared]: 2000 });
    await loadWorker();
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenCalledWith({ text: 'ON' }));
  });

  it('says OFF when switched off', async () => {
    const c = stubChrome({ [KEYS.settings]: { enabled: false, packChoice: 'mild', sound: false } });
    await loadWorker();
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenCalledWith({ text: 'OFF' }));
  });

  it('updates when the stats or settings change in storage', async () => {
    const c = stubChrome();
    await loadWorker();
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenCalledWith({ text: 'ON' }));

    c.data[KEYS.stats] = { dodged: 5, refreshes: 5, secondsDodged: 0, longestFight: 1, gaveUp: 0, since: 1 };
    for (const f of c.listeners.changed) f({ [KEYS.stats]: { newValue: c.data[KEYS.stats] } }, 'local');
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenLastCalledWith({ text: '5' }));

    c.data[KEYS.settings] = { enabled: false, packChoice: 'mild', sound: false };
    for (const f of c.listeners.changed) f({ [KEYS.settings]: { newValue: c.data[KEYS.settings] } }, 'local');
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenLastCalledWith({ text: 'OFF' }));
  });

  it('refreshes the badge when the browser starts', async () => {
    const c = stubChrome();
    await loadWorker();
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenCalled());
    c.setBadgeText.mockClear();
    for (const f of c.listeners.startup) f();
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenCalledWith({ text: 'ON' }));
  });
});

describe('background worker: welcome page and toolbar icon', () => {
  it('opens the welcome page once, on a fresh install', async () => {
    const c = stubChrome();
    await loadWorker();
    for (const f of c.listeners.installed) f({ reason: 'install' });
    expect(c.createTab).toHaveBeenCalledTimes(1);
    expect(c.createTab).toHaveBeenCalledWith({ url: 'chrome-extension://abc/welcome.html' });
  });

  it('does not open it for updates or browser updates', async () => {
    const c = stubChrome();
    await loadWorker();
    for (const f of c.listeners.installed) f({ reason: 'update' });
    for (const f of c.listeners.installed) f({ reason: 'chrome_update' });
    expect(c.createTab).not.toHaveBeenCalled();
  });

  it('leaves clicks on the toolbar icon to the popup (it registers no click handler)', async () => {
    const c = stubChrome();
    await loadWorker();
    expect(c.listeners.clicked).toHaveLength(0);
    expect(c.openOptionsPage).not.toHaveBeenCalled();
  });

  it('never throws if the badge API fails', async () => {
    const c = stubChrome();
    c.setBadgeText.mockImplementation(() => Promise.reject(new Error('no such tab')));
    await expect(loadWorker()).resolves.toBeUndefined();
    await vi.waitFor(() => expect(c.setBadgeText).toHaveBeenCalled());
  });
});
