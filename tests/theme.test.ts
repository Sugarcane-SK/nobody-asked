// @vitest-environment jsdom
// Light, dark or the same as the browser (0.15.3; owner, 2026-12-25: without a setting nobody knows a light look exists).
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings } from '../src/core/settings';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountOptions, type PageDeps } from '../src/options/page';
import { mountPopup } from '../src/popup/page';
import { rememberedTheme, showTheme } from '../src/ui/theme';
import { mountWelcome } from '../src/welcome/page';

const shown = (): string | null => document.documentElement.getAttribute('data-theme');
const radio = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;
const pick = (id: string): void => {
  radio(id).checked = true;
  radio(id).dispatchEvent(new Event('change', { bubbles: true }));
};
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.body.innerHTML = '<main id="app"></main>';
});

async function options(settings: Record<string, unknown> = {}) {
  const store = memoryStore({ [KEYS.settings]: settings });
  await mountOptions(document, {
    store, version: '1', browser: 'test', download: () => {}, copyImage: async () => {}, copyText: async () => {}, openUrl: () => {},
    readFile: async () => '', confirm: () => true,
    makeCanvas: () => Object.assign(document.createElement('canvas'), { getContext: () => null }),
  } as unknown as PageDeps);
  return store;
}

describe('the stored choice', () => {
  // (light by default since 2026-12-26, owner; it was "same as browser")
  it('is light until somebody chooses, and for anything unreadable; "same as browser" is a choice like the others', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('light');
    for (const bad of [undefined, null, 'DARK', 1, {}, 'light']) expect(parseSettings({ theme: bad }).theme).toBe('light');
    expect(parseSettings({ theme: 'auto' }).theme).toBe('auto');
    expect(parseSettings({ theme: 'dark' }).theme).toBe('dark');
  });
});

describe('the settings page', () => {
  it('offers all three in words, with the current one chosen', async () => {
    await options({ theme: 'light' });
    const group = radio('theme-light').closest('[role="radiogroup"]') as HTMLElement;
    expect([...group.querySelectorAll('span')].map((s) => s.textContent)).toEqual(['Light', 'Dark', 'Same as browser']);
    expect([radio('theme-auto').checked, radio('theme-light').checked, radio('theme-dark').checked]).toEqual([false, true, false]);
    expect(group.getAttribute('aria-label')).toBe('Light or dark');
    expect(shown()).toBe('light');
  });
  it('changes at once, saves, and leaves every other setting alone', async () => {
    const store = await options({ mode: 'cover', sound: true });
    expect(shown()).toBe('light');
    pick('theme-dark');
    expect(shown()).toBe('dark');
    await settle();
    expect(store.data[KEYS.settings]).toEqual({ ...DEFAULT_SETTINGS, mode: 'cover', sound: true, theme: 'dark' });
    pick('theme-auto');
    expect(shown()).toBeNull();
  });
  it('goes back to the old look when the choice could not be saved', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = await options({ theme: 'light' });
    store.set = () => Promise.reject(new Error('full'));
    pick('theme-dark');
    await settle();
    expect(shown()).toBe('light');
    expect(radio('theme-light').checked).toBe(true);
    expect(rememberedTheme(window)).toBe('light');
    quiet.mockRestore();
  });
  it('follows a change made in another window', async () => {
    const store = await options();
    await store.set({ [KEYS.settings]: { ...DEFAULT_SETTINGS, theme: 'dark' } });
    expect(shown()).toBe('dark');
    expect(radio('theme-dark').checked).toBe(true);
  });
});

describe('the other pages', () => {
  it('the popup uses the choice, follows it, and keeps it when it saves something else', async () => {
    const store = memoryStore({ [KEYS.settings]: { theme: 'dark' } });
    const stop = await mountPopup(document, { store, version: '1', openOptions: () => {}, openWelcome: () => {} } as Parameters<typeof mountPopup>[1]);
    expect(shown()).toBe('dark');
    (document.querySelector('.switch input') as HTMLInputElement).click();
    await settle();
    expect(store.data[KEYS.settings]).toMatchObject({ enabled: false, theme: 'dark' });
    await store.set({ [KEYS.settings]: { theme: 'light' } });
    expect(shown()).toBe('light');
    stop();
  });
  it('the welcome page uses the choice and follows it', async () => {
    const store = memoryStore({ [KEYS.settings]: { theme: 'light' } });
    await mountWelcome(document, { store, openOptions: () => {}, closeTab: () => {} });
    expect(shown()).toBe('light');
    await store.set({ [KEYS.settings]: { theme: 'dark' } });
    expect(shown()).toBe('dark');
  });
});

describe('no flash of the wrong look while a page opens', () => {
  it('the look is remembered as one word, "same as browser" too, and light is used until there is one', () => {
    showTheme(document, 'dark');
    expect(rememberedTheme(window)).toBe('dark');
    expect({ ...localStorage }).toEqual({ 'nobody-asked:theme': 'dark' });
    showTheme(document, 'auto');
    expect(rememberedTheme(window)).toBe('auto');
    expect(shown()).toBeNull();
    for (const bad of ['<b>', '']) {
      localStorage.setItem('nobody-asked:theme', bad);
      expect(rememberedTheme(window)).toBe('light');
    }
    localStorage.clear();
    expect(rememberedTheme(window)).toBe('light');
  });
  it('a browser that refuses that storage still shows the chosen look', () => {
    const blocked = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('blocked'); });
    showTheme(document, 'dark');
    expect(shown()).toBe('dark');
    expect(rememberedTheme(window)).toBe('light');
    blocked.mockRestore();
  });
  it('the script in the head puts the remembered look on by itself', async () => {
    for (const [kept, look] of [['dark', 'dark'], ['auto', null], [null, 'light']] as const) {
      localStorage.clear();
      if (kept !== null) localStorage.setItem('nobody-asked:theme', kept);
      vi.resetModules();
      await import('../src/ui/theme-first');
      expect(shown()).toBe(look);
    }
  });
  it('every page puts it on before anything is drawn: the script is in the head', () => {
    for (const page of ['options', 'popup', 'welcome']) {
      const head = readFileSync(`src/${page}/${page}.html`, 'utf8').split('</head>')[0] ?? '';
      expect(head, page).toContain('<script src="theme.js"></script>');
    }
  });
});

describe('the colours', () => {
  it.each(['options/options.css', 'popup/popup.css'])('%s: chosen dark is the same dark the browser would give', (file) => {
    const css = readFileSync(`src/${file}`, 'utf8');
    const vars = (block: string | undefined): string[] => [...(block ?? '').matchAll(/--[\w-]+:[^;]+;/g)].map((m) => m[0]);
    const byBrowser = vars(/prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme='light'\]\) \{([^}]*)\}/.exec(css)?.[1]);
    const chosen = /:root\[data-theme='dark'\] \{([^}]*)\}/.exec(css)?.[1];
    expect(byBrowser.length).toBeGreaterThan(9);
    expect(vars(chosen)).toEqual(byBrowser);
    expect(chosen).toContain('color-scheme: dark;');
    expect(css).toContain(":root[data-theme='light'] { color-scheme: light; }");
  });
});
