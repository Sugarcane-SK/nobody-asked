// Pure URL helpers for the reload-and-resume step. No DOM or chrome.* access, so they are
// trivially unit-testable and safe to share between content script and options page.

const YOUTUBE_HOST = /(^|\.)youtube\.com$/;
const VIDEO_ID = /^[\w-]{11}$/;
/** A stream's own address: the same player page as /watch, with the id in the path. */
const LIVE_PATH = /^\/live\/([\w-]{11})\/?$/;

/**
 * The video id of a watch-page URL (`/watch?v=<id>` or `/live/<id>`), or null for anything else
 * (home, shorts, other sites).
 */
export function getVideoId(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (!YOUTUBE_HOST.test(url.hostname)) return null;
  const live = LIVE_PATH.exec(url.pathname);
  if (live !== null) return live[1] ?? null;
  if (url.pathname !== '/watch') return null;
  const id = url.searchParams.get('v');
  return id !== null && VIDEO_ID.test(id) ? id : null;
}

/**
 * The same watch URL (either form) with the start time (`t=<n>s`) set to `seconds`, rounded down.
 * Other params (playlist, index, ...) are preserved. At 0 seconds `t` is removed.
 * Returns null if `href` is not a watch-page URL.
 */
export function buildResumeUrl(href: string, seconds: number): string | null {
  if (getVideoId(href) === null) return null;
  const url = new URL(href);
  const t = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (t > 0) {
    url.searchParams.set('t', `${t}s`);
  } else {
    url.searchParams.delete('t');
  }
  url.hash = ''; // the same address with a # is a jump within the page, not a reload
  return url.toString();
}
