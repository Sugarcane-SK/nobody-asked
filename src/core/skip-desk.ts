// One press of "let the next ad play" is for one ad. With several YouTube windows in view an ad can start in more than
// one of them at the same moment, and until 0.16.3 each took the press for itself before it heard of the others (eight
// windows, eight ads). Now a page asks, and this hands the press to one of them. It runs in the extension's background
// script, of which there is one for all windows. The locks the pages share would not do: a private window has its own.

import { parseFlag } from './live';
import { KEYS, type KeyValueStore } from './storage';

/** `take`: may this ad play? Answered with the time of the press, or null. `back`: nobody used the one taken. */
export type SkipRequest = { skip: 'take' } | { skip: 'back'; at: number };

/** What "Undo" in the popup stores. Not `false`, which says that a page has taken the press and may still give it back. */
export const UNDONE = 'undone';

export function parseSkipRequest(raw: unknown): SkipRequest | null {
  const { skip, at } = (raw ?? {}) as { skip?: unknown; at?: unknown };
  if (skip === 'take') return { skip };
  return skip === 'back' && typeof at === 'number' && Number.isFinite(at) ? { skip, at } : null;
}

export function createSkipDesk(store: Pick<KeyValueStore, 'get' | 'set'>, now: () => number = Date.now): (request: SkipRequest) => Promise<number | null> {
  let queue: Promise<unknown> = Promise.resolve();
  const serve = async (request: SkipRequest): Promise<number | null> => {
    const pressed = (await store.get([KEYS.skipNext]))[KEYS.skipNext];
    if (request.skip === 'back') {
      // only where it was taken: neither over a newer press nor after an "Undo"
      if (pressed === false) await store.set({ [KEYS.skipNext]: request.at });
      return null;
    }
    if (!parseFlag(pressed, now())) return null;
    await store.set({ [KEYS.skipNext]: false }); // put away first: should this fail, nobody gets it
    return pressed as number;
  };
  // one at a time, in the order they came, also after one that failed
  return (request) => {
    const turn = queue.then(() => serve(request));
    queue = turn.catch(() => {});
    return turn;
  };
}
