// Opening settings from the popup. openOptionsPage() reuses a settings tab that is already open (and
// needs no permission), but it cannot carry a section name, so that travels through storage.

import { KEYS, type KeyValueStore } from '../core/storage';

export async function openOptions(
  store: KeyValueStore,
  runtime: { openOptionsPage(): Promise<void> },
  section?: string,
  now: number = Date.now(),
): Promise<void> {
  if (section !== undefined) {
    try {
      await store.set({ [KEYS.jump]: { section, at: now } });
    } catch {
      /* settings still opens, just at the top */
    }
  }
  await runtime.openOptionsPage();
}
