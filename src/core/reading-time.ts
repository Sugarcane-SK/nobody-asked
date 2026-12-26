// How long a box over the video needs to stay up to be read. Not a fixed time: a longer line, such as one the
// viewer wrote, needs longer. About 240 words a minute is the usual adult silent reading speed (Brysbaert 2019, a
// review of 190 studies), so a quarter of a second a word, plus half a second to notice it.

const NOTICE_MS = 500;
const PER_WORD_MS = 250;
const LEAST_MS = 2000;
const MOST_MS = 8000;

const words = (text: string): number => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Time to read both lines of a box. The small line can be a fixed number of words, where a wait depends on it. */
export function readingMs(line: string, meta: string | number, most = MOST_MS): number {
  const small = typeof meta === 'number' ? meta : words(meta);
  return Math.min(most, Math.max(LEAST_MS, NOTICE_MS + PER_WORD_MS * (words(line) + small)));
}
