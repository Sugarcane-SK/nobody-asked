// The extension's small background worker. Three jobs, all local:
//   1. Keep the toolbar badge in step with the settings and stats (ON / OFF / dodge count).
//   2. On a fresh install, open the welcome page once.
//   3. Hand one press of "let the next ad play" to one page (core/skip-desk.ts).
// (Clicking the toolbar icon opens the popup, which the browser handles by itself.)
// A service worker is started afresh for each event, so every listener is registered at the top
// level and the badge is recomputed from storage rather than remembered.

import { badgeFor } from './core/badge';
import { parseSettings } from './core/settings';
import { readStats } from './core/cleared';
import { createSkipDesk, parseSkipRequest } from './core/skip-desk';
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

// Only the extension's own scripts are heard here: web pages can't send to it, and other extensions would arrive at onMessageExternal.
if (kv !== null) {
  const desk = createSkipDesk(kv);
  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    const request = parseSkipRequest(message);
    if (request === null) return;
    void desk(request).then(reply, () => reply(null));
    return true; // the answer follows
  });
}

// every time the worker wakes up, make sure the badge is right
void refreshBadge();
