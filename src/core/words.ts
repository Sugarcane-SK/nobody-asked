// Numbers the way a person writes them in a sentence: "one refresh", not "1 refresh". Figures in a list or on the
// receipt stay figures.

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const PLACES = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'];

/** (Never an exponent: a log can hold any number.) */
export const inWords = (n: number): string => SMALL[n] ?? n.toLocaleString('en', { useGrouping: false });

/** How to write the numbers of one sentence: all in words, or all in figures once one of them is too big for a word. One is always a word: "1 was cut short" is a counter talking. */
export const alike = (...all: number[]): ((n: number) => string) => (all.some((n) => SMALL[n] === undefined) ? (n) => (n === 1 ? 'one' : n.toLocaleString('en', { useGrouping: false })) : inWords);

export const refreshes = (n: number): string => `${inWords(n)} ${n === 1 ? 'refresh' : 'refreshes'}`;

/** "third", "14th", "22nd". */
export const ordinal = (n: number): string => {
  const teens = n % 100 > 10 && n % 100 < 14;
  return PLACES[n] || inWords(n) + ((teens ? '' : ['', 'st', 'nd', 'rd'][n % 10]) || 'th');
};

/**
 * A stored count in figures, with a comma from a thousand on. Storage is untrusted: String() would print a huge number as
 * "1e+21" and a broken one as "NaN", so anything unusable is 0 and nothing is ever an exponent.
 */
export function plainCount(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '0';
  return BigInt(Math.floor(n)).toLocaleString('en');
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
