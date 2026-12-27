// The popup joined to the browser: src/popup/index.ts is a few lines, but without them the private window is never noticed.
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYS } from '../src/core/storage';

const QUIET = "What happens in a private window stays there";
async function open(incognito: boolean, base: string, settings: Record<string, unknown> = {}): Promise<string> {
  document.body.innerHTML = '<main id="app"></main>';
  const data: Record<string, unknown> = { [KEYS.settings]: { enabled: true, mode: 'cover', ...settings }, [KEYS.stats]: { dodged: 3, since: 5 } };
  vi.stubGlobal('chrome', {
    runtime: { id: 'x', getManifest: () => ({ version: '9.9.9' }), getURL: (path: string) => `${base}://abc/${path}` },
    windows: { getCurrent: () => Promise.resolve({ incognito }) },
    storage: {
      local: { get: (keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))), set: () => Promise.resolve() },
      onChanged: { addListener: () => {}, removeListener: () => {} },
    },
  });
  vi.resetModules();
  await import('../src/popup/index');
  return vi.waitFor(() => {
    const said = document.getElementById('status')?.textContent ?? '';
    expect(said).not.toBe('');
    return said;
  });
}
afterEach(() => vi.unstubAllGlobals());

describe('the popup, joined to the browser', () => {
  it('knows a private window from an ordinary one', async () => {
    expect(await open(true, 'chrome-extension')).toContain(QUIET);
    expect(await open(false, 'chrome-extension')).not.toContain(QUIET);
  });
  it.each(['chrome-extension', 'moz-extension'])('also where an older version was told to count them (%s)', async (base) => {
    expect(await open(true, base, { countPrivate: true })).toContain(QUIET);
  });
});
