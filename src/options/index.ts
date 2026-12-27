// Options page entry: connects the page to the real browser APIs.

import { chromeLocalStore } from '../core/storage';
import { isFirefoxExtension } from '../core/private-windows';
import { CARD_HEIGHT, CARD_WIDTH } from './stats-card';
import { mountOptions } from './page';
import { systemShare } from './system-share';

const store = chromeLocalStore();

if (store === null) {
  document.body.textContent = 'This page only works as part of the Nobody Asked extension.';
} else {
  void mountOptions(document, {
    store,
    download(filename, blob) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    copyImage: (blob) => navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]),
    copyText: (text) => navigator.clipboard.writeText(text),
    shareImage: systemShare(navigator),
    version: chrome.runtime.getManifest().version,
    browser: navigator.userAgent,
    ...(isFirefoxExtension(chrome.runtime) ? {} : {
      incognito: {
        allowed: async () => chrome.extension.isAllowedIncognitoAccess(),
        open: async () => void (await chrome.tabs.create({ url: `chrome://extensions/?${new URLSearchParams({ id: chrome.runtime.id }).toString()}` })),
      },
    }),
    openUrl: (url) => void chrome.tabs.create({ url }),
    readFile: (file) => file.text(),
    confirm: (message) => window.confirm(message),
    makeCanvas() {
      const canvas = document.createElement('canvas');
      canvas.width = CARD_WIDTH;
      canvas.height = CARD_HEIGHT;
      return canvas;
    },
  });
}
