// Which browser is this? Its settings page for private windows can be opened in Chrome and the like, not in Firefox.

/** True when the add-on is running in Firefox, going by the address of its own files. */
export function isFirefoxExtension(runtime: { getURL?: (path: string) => string } | undefined): boolean {
  return runtime?.getURL?.('').startsWith('moz-extension:') === true;
}
