// Welcome page entry: connects the page to the real browser APIs.

import { chromeLocalStore } from '../core/storage';
import { closeThisTab } from './close-tab';
import { mountWelcome } from './page';

void mountWelcome(document, {
  store: chromeLocalStore(),
  openOptions: () => void chrome.runtime.openOptionsPage(),
  closeTab: () =>
    void closeThisTab({ getCurrent: () => chrome.tabs.getCurrent(), remove: (id) => chrome.tabs.remove(id) }, () => window.close()),
});
