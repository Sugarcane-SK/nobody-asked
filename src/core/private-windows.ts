// What may be kept about an ad seen in an Incognito or private window. The ad is always dodged there;
// this only decides whether anything is written down.

/** True when the add-on is running in Firefox, going by the address of its own files. */
export function isFirefoxExtension(runtime: { getURL?: (path: string) => string } | undefined): boolean {
  return runtime?.getURL?.('').startsWith('moz-extension:') === true;
}

/**
 * A normal window: yes. A private one: only if the viewer chose to count it, and never in Firefox,
 * whose add-on policy says data from private browsing must not be stored.
 */
export function mayRecord(privateWindow: boolean, countPrivate: boolean, firefox: boolean): boolean {
  return !privateWindow || (countPrivate && !firefox);
}
