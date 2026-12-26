// The extension's small background worker. Two jobs, both local:
//   1. Keep the toolbar badge in step with the settings and stats (ON / OFF / dodge count).
//   2. On a fresh install, open the welcome page once.
// (Clicking the toolbar icon opens the popup, which the browser handles by itself.)
// A service worker is started afresh for each event, so every listener is registered at the top
// level and the badge is recomputed from storage rather than remembered.

import { badgeFor } from './core/badge';
import { parseSettings } from './core/settings';
import { readStats } from './core/cleared';
import { chromeLocalStore, KEYS } from './core/storage';

const kv = chromeLocalStore();

async function refreshBadge(): Promise<void> {
  if (kv === null) return;
  try {
    const saved = await kv.get([KEYS.settings, KEYS.stats, KEYS.statsCleared]);
    const badge = badgeFor(parseSettings(saved[KEYS.settings]), readStats(saved[KEYS.stats], saved[KEYS.statsCleared]));
    await chrome.action.setBadgeText({ text: badge.text });
    await chrome.action.setBadgeBackgroundColor({ color: badge.color });
  } catch {
    /* the badge is cosmetic: never let it break anything */
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  void refreshBadge();
  if (details.reason === 'install') {
    void chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  }
});

chrome.runtime.onStartup.addListener(() => {
  void refreshBadge();
});

kv?.subscribe((key) => {
  if (key === KEYS.settings || key === KEYS.stats) void refreshBadge();
});

// every time the worker wakes up, make sure the badge is right
void refreshBadge();
