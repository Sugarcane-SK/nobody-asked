// A thin, swappable layer over chrome.storage.local. Local only: chrome.storage.sync would copy
// settings to the user's Google account, and this project keeps everything on the machine.

export const KEYS = {
  settings: 'settings',
  customPack: 'customPack',
  stats: 'stats',
  history: 'history',
  /** The page's live status for the popup. */
  live: 'live',
  /** One-shot: leave the next ad alone. */
  skipNext: 'skipNext',
  /** A one-off request from the popup to the page. */
  command: 'command',
  /** The popup asks "is anybody there?" with the time; the page script in the tab being looked at answers by putting 0. */
  ping: 'ping',
  /** Which jokes were shown lately, as numbers, so none comes back before the others of its group. */
  seen: 'seen',
  /** When the history was last cleared, and the stats last reset: src/core/cleared.ts. */
  historyCleared: 'historyCleared',
  statsCleared: 'statsCleared',
  /** Which settings section the popup asked to be shown. */
  jump: 'jump',
} as const;

export interface KeyValueStore {
  get(keys: readonly string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  /** Call `listener` whenever one of our keys changes (from any tab or page). Returns an unsubscribe. */
  subscribe(listener: (key: string, value: unknown) => void): () => void;
}

/** The real store, or null where chrome.storage does not exist (tests, injected scripts). */
export function chromeLocalStore(): KeyValueStore | null {
  const api = (globalThis as { chrome?: typeof chrome }).chrome;
  if (api?.storage?.local === undefined) return null;
  const area = api.storage.local;
  return {
    get: (keys) => area.get([...keys]) as Promise<Record<string, unknown>>,
    set: (items) => area.set(items),
    subscribe(listener) {
      const onChanged = (
        changes: Record<string, chrome.storage.StorageChange>,
        areaName: string,
      ): void => {
        if (areaName !== 'local') return;
        for (const [key, change] of Object.entries(changes)) listener(key, change.newValue);
      };
      api.storage.onChanged.addListener(onChanged);
      return () => api.storage.onChanged.removeListener(onChanged);
    },
  };
}

/** In-memory store with the same shape, for tests. */
export function memoryStore(initial: Record<string, unknown> = {}): KeyValueStore & {
  data: Record<string, unknown>;
} {
  const data: Record<string, unknown> = { ...initial };
  const listeners = new Set<(key: string, value: unknown) => void>();
  return {
    data,
    get: (keys) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
    set(items) {
      for (const [key, value] of Object.entries(items)) {
        data[key] = value;
        for (const l of listeners) l(key, value);
      }
      return Promise.resolve();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
