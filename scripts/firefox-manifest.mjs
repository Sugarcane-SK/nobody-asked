// Turns the Chrome manifest into the Firefox one. Pure: no files, no clock. The source of truth
// stays manifest.json at the top of the project; build.mjs writes the result to dist-firefox/.
//
// What differs, and where Mozilla says so:
//   1. Firefox does not support background.service_worker; it runs background.scripts as an
//      event page. https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background
//   2. A Manifest V3 add-on needs its own id, and from Firefox 140 states what data it collects
//      ("none" here; Firefox for Android reads that from 142 on, which is what Mozilla's own checker asks for). https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings
//      https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/
//   3. Access to the content script's site is shown and granted at install from Firefox 127, so
//      no host_permissions entry is added.
//      https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions
//   4. minimum_chrome_version means nothing to Firefox; strict_min_version is its own way to say it.

/** Neutral on purpose: an add-on id is visible to the browser, so it names the product only. */
export const FIREFOX_ADDON_ID = '@nobody-asked';

/** The first Firefox that knows the "collects no data" declaration everywhere. (The long-term Firefox is at 153 by now.) */
export const FIREFOX_MIN_VERSION = '142.0';

export function firefoxManifest(chromeManifest) {
  const worker = chromeManifest?.background?.service_worker;
  if (typeof worker !== 'string') {
    throw new Error('firefoxManifest: expected background.service_worker in the Chrome manifest');
  }
  const { background: _dropped, minimum_chrome_version: _chromeOnly, ...rest } = chromeManifest;
  return {
    ...rest,
    background: { scripts: [worker] },
    browser_specific_settings: {
      gecko: {
        id: FIREFOX_ADDON_ID,
        strict_min_version: FIREFOX_MIN_VERSION,
        data_collection_permissions: { required: ['none'] },
      },
    },
  };
}
