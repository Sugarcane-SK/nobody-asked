// One press of "let the next ad play" is for one ad. With several YouTube windows in view an ad can start in more than
// one of them at the same moment, and until 0.16.3 each took the press for itself before it heard of the others (eight
// windows, eight ads). Now a page asks, and this hands the press to one of them. It runs in the extension's background
// script, of which there is one for all windows. The locks the pages share would not do: a private window has its own.

import { parseFlag } from './live';
import { KEYS, type KeyValueStore } from './storage';

/** `take`: may this ad play? Answered with the time of the press, or null. `used`: it does. `back`: nobody used the one taken. */
export type SkipRequest = { skip: 'take' } | { skip: 'used' | 'back'; at: number };

/** A page that has taken the press says within about a second what became of it. One that is gone by then can't: the press is put back. */
export const HELD_MS = 3000;

/** What "Undo" in the popup stores. Not `false`, which says that a page has taken the press and may still give it back. */
export const UNDONE = 'undone';

export function parseSkipRequest(raw: unknown): SkipRequest | null {
  const { skip, at } = (raw ?? {}) as { skip?: unknown; at?: unknown };
  if (skip === 'take') return { skip };
  return (skip === 'back' || skip === 'used') && typeof at === 'number' && Number.isFinite(at) ? { skip, at } : null;
}

export function createSkipDesk(store: Pick<KeyValueStore, 'get' | 'set'>, now: () => number = Date.now, later: (fn: () => void, ms: number) => unknown = setTimeout): (request: SkipRequest) => Promise<number | null> {
  let queue: Promise<unknown> = Promise.resolve();
  let taken: number | null = null; // the press nobody has said anything about yet
  const serve = async (request: SkipRequest): Promise<number | null> => {
    const pressed = (await store.get([KEYS.skipNext]))[KEYS.skipNext];
    if (request.skip !== 'take' && taken === request.at) taken = null;
    if (request.skip === 'used') return null;
    if (request.skip === 'back') {
      // only where it was taken: neither over a newer press nor after an "Undo"
      if (pressed === false) await store.set({ [KEYS.skipNext]: request.at });
      return null;
    }
    if (!parseFlag(pressed, now())) return null;
    await store.set({ [KEYS.skipNext]: false }); // put away first: should this fail, nobody gets it
    taken = pressed as number;
    return taken;
  };
  // one at a time, in the order they came, also after one that failed
  const ask = (request: SkipRequest): Promise<number | null> => {
    const turn = queue.then(() => serve(request));
    queue = turn.catch(() => {});
    return turn;
  };
  return async (request) => {
    const at = await ask(request);
    if (request.skip === 'take' && at !== null) later(() => { if (taken === at) void ask({ skip: 'back', at }).catch(() => {}); }, HELD_MS);
    return at;
  };
}
