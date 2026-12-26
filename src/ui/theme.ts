// Light, dark or the same as the browser, for the extension's own pages. The colours are in options.css and popup.css;
// this only says which set to use. The choice lives with the other settings. Reading those takes a moment, so the one word
// is also kept where theme.js can read it before the page is drawn: otherwise a dark page would flash white first. Light until somebody chooses.

import type { Theme } from '../core/settings';

const REMEMBERED = 'nobody-asked:theme';

function mark(doc: Document, theme: Theme): void {
  if (theme === 'auto') doc.documentElement.removeAttribute('data-theme');
  else doc.documentElement.setAttribute('data-theme', theme);
}

export function showTheme(doc: Document, theme: Theme): void {
  mark(doc, theme);
  try {
    doc.defaultView?.localStorage.setItem(REMEMBERED, theme);
  } catch {
    /* a browser that refuses this storage only loses the head start */
  }
}

export function rememberedTheme(win: Window): Theme {
  try {
    const kept = win.localStorage.getItem(REMEMBERED);
    return kept === 'auto' || kept === 'dark' ? kept : 'light';
  } catch {
    return 'light';
  }
}

/** For theme.js, in the head of every page. */
export const showRememberedTheme = (win: Window): void => mark(win.document, rememberedTheme(win));
