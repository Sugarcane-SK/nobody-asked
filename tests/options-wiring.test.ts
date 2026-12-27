// Settings joined to the browser (src/options/index.ts): the switch for private windows.
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYS } from '../src/core/storage';

async function open(base: string, allowed: boolean, create: (o: { url: string }) => Promise<unknown> = () => Promise.resolve({})) {
  document.body.innerHTML = '<main id="app"></main>';
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  const opened = vi.fn(create);
  vi.stubGlobal('chrome', {
    runtime: { id: 'abcabc', getManifest: () => ({ version: '9.9.9' }), getURL: (path: string) => `${base}://abc/${path}` },
    extension: { isAllowedIncognitoAccess: () => Promise.resolve(allowed) },
    tabs: { create: opened },
    storage: { local: { get: () => Promise.resolve({ [KEYS.settings]: { enabled: true } }), set: () => Promise.resolve() }, onChanged: { addListener: () => {}, removeListener: () => {} } },
  });
  vi.resetModules();
  await import('../src/options/index');
  await vi.waitFor(() => expect(document.getElementById('overview')).not.toBeNull());
  return { opened, box: document.getElementById('work-private') as HTMLInputElement | null };
}
afterEach(() => vi.unstubAllGlobals());

describe('Settings, joined to the browser', () => {
  it.each([true, false])('shows what the browser says about private windows (%s), and opens its page for this extension', async (allowed) => {
    const { opened, box } = await open('chrome-extension', allowed);
    expect(box?.checked).toBe(allowed);
    box?.click();
    expect(opened.mock.calls).toEqual([[{ url: 'chrome://extensions/?id=abcabc' }]]);
  });
  it('a browser that will not open it: it says so', async () => {
    const { box } = await open('chrome-extension', false, () => Promise.reject(new Error('no')));
    box?.click();
    await vi.waitFor(() => expect(document.getElementById('status')?.textContent).toContain("wouldn't open it"));
  });
  it('no such switch in Firefox', async () => {
    const { box } = await open('moz-extension', true);
    expect(box).toBeNull();
    expect(document.body.textContent).toContain('Private windows');
  });
});
