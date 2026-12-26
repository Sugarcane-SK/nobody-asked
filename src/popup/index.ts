// Popup entry: connects the popup to the real browser APIs.

import { chromeLocalStore } from '../core/storage';
import { openOptions } from './open-options';
import { mountPopup } from './page';

const store = chromeLocalStore();

if (store === null) {
  document.body.textContent = 'This page only works as part of the Nobody Asked extension.';
} else {
  void mountPopup(document, {
    store,
    version: chrome.runtime.getManifest().version,
    openOptions(anchor) {
      // close only afterwards: closing first would cut the save off
      void openOptions(store, { openOptionsPage: () => chrome.runtime.openOptionsPage() }, anchor).then(() => window.close());
    },
    openWelcome() {
      void chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
      window.close();
    },
  });
}
