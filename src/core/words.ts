// Numbers the way a person writes them in a sentence: "one refresh", not "1 refresh". Figures in a list or on the
// receipt stay figures.

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const PLACES = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'];

/** (Never an exponent: a log can hold any number.) */
export const inWords = (n: number): string => SMALL[n] ?? n.toLocaleString('en', { useGrouping: false });

export const refreshes = (n: number): string => `${inWords(n)} ${n === 1 ? 'refresh' : 'refreshes'}`;

/** "third", "14th", "22nd". */
export const ordinal = (n: number): string => {
  const teens = n % 100 > 10 && n % 100 < 14;
  return PLACES[n] || inWords(n) + ((teens ? '' : ['', 'st', 'nd', 'rd'][n % 10]) || 'th');
};

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
