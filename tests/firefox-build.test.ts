// The Firefox build is the Chrome build with a different manifest. These tests pin what that
// manifest may and may not change, so the privacy promises hold in both browsers.
// (dist-firefox/ itself is checked by the "firefox build" gate in scripts/verify.mjs and, in a real
// Firefox, by scripts/smoke/firefox.mjs.)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIREFOX_ADDON_ID, firefoxManifest } from '../scripts/firefox-manifest.mjs';

const chromeManifest = JSON.parse(readFileSync(join(process.cwd(), 'manifest.json'), 'utf8')) as Record<string, unknown>;
const before = JSON.stringify(chromeManifest);
const firefox = firefoxManifest(chromeManifest);
const gecko = (firefox['browser_specific_settings'] as { gecko: Record<string, unknown> }).gecko;

describe('the Firefox manifest', () => {
  it('leaves the Chrome manifest object alone', () => {
    expect(JSON.stringify(chromeManifest)).toBe(before);
  });

  it('changes the background entry, swaps the least Chrome for the Firefox settings, and nothing else', () => {
    const { background: _a, browser_specific_settings: _b, ...restFirefox } = firefox;
    const { background: _c, minimum_chrome_version: _d, ...restChrome } = chromeManifest;
    expect(restFirefox).toEqual(restChrome);
  });

  it('runs the same background file as a script, because Firefox has no service workers for add-ons', () => {
    const worker = (chromeManifest['background'] as { service_worker: string }).service_worker;
    expect(firefox['background']).toEqual({ scripts: [worker] });
  });

  it('still asks for the storage permission and nothing else, on youtube.com only', () => {
    expect(firefox['permissions']).toEqual(['storage']);
    for (const key of ['optional_permissions', 'host_permissions', 'optional_host_permissions']) {
      expect(firefox[key], key).toBeUndefined();
    }
    const scripts = firefox['content_scripts'] as { matches: string[] }[];
    expect(scripts.map((s) => s.matches)).toEqual([['https://www.youtube.com/*']]);
  });

  it('declares that it collects no data', () => {
    expect(gecko['data_collection_permissions']).toEqual({ required: ['none'] });
  });

  it('has a valid add-on id that names the product and nobody else', () => {
    // the two formats Firefox accepts: email-like, or a GUID in braces
    expect(FIREFOX_ADDON_ID).toMatch(/^[a-zA-Z0-9-._]*@[a-zA-Z0-9-._]+$/);
    expect(FIREFOX_ADDON_ID.length).toBeLessThanOrEqual(80);
    expect(gecko['id']).toBe(FIREFOX_ADDON_ID);
    expect(FIREFOX_ADDON_ID).toBe('@nobody-asked');
  });

  it('needs a Firefox new enough for the no-data declaration and install-time site access', () => {
    expect(Number.parseFloat(String(gecko['strict_min_version']))).toBeGreaterThanOrEqual(140);
  });

  it('refuses a manifest without a background worker rather than guessing', () => {
    expect(() => firefoxManifest({ manifest_version: 3 })).toThrow(/service_worker/);
  });
});

// The two install guides are for different people but describe the same product: what one
// says about how it behaves, the other must say too.
describe('the Firefox install guide keeps up with the Chrome one', () => {
  const guide = (name: string): string => readFileSync(join(process.cwd(), 'docs', name), 'utf8');
  const chrome = guide('install-chrome.md');
  const firefoxGuide = guide('install-firefox.md');

  it.each([
    ['the second mode, by the name the settings page uses', /"Mute and cover"/],
    ['where to find it', /"When an ad shows"/],
    ['that a covered ad is not counted as dodged', /counted as covered, not as dodged/],
    ['that nothing is refreshed while you type', /If you're typing anything/],
    ['that your own reload is left where it lands', /If you reload the page yourself/],
    ['what open tabs keep after an uninstall', /keep one small note/],
  ])('says %s', (_what, pattern) => {
    expect(chrome).toMatch(pattern); // the Chrome guide is the reference
    expect(firefoxGuide).toMatch(pattern);
  });

  it('does not tell a Firefox friend about Chrome', () => {
    expect(firefoxGuide).not.toMatch(/chrome:\/\/|Google Chrome/);
  });
});
