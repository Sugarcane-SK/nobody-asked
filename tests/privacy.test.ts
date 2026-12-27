// The brand promise, enforced by the test suite: no network, no remote code, no HTML injection, no
// cloud-synced storage, minimal permissions. If a future change breaks any of these, the build of
// "No accounts, no network requests, no AI inside" stops being true, and this test fails loudly.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|html|css)$/.test(name) ? [full] : [];
  });
}

/** Drop comments so a comment that merely mentions a banned API does not count. */
function code(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
}

const BANNED: [string, RegExp][] = [
  ['network request (fetch)', /\bfetch\b/],
  ['network request (XMLHttpRequest)', /\bXMLHttpRequest\b/],
  ['network request (WebSocket)', /\bWebSocket\b/],
  ['network request (EventSource)', /\bEventSource\b/],
  ['network request (sendBeacon)', /\bsendBeacon\b/],
  ['remote or dynamic code (eval)', /\beval\s*\(/],
  ['remote or dynamic code (new Function)', /\bnew\s+Function\b/],
  ['remote code (importScripts)', /\bimportScripts\b/],
  ['HTML injection (innerHTML)', /\.innerHTML\b|\.outerHTML\s*=/],
  ['HTML injection (insertAdjacentHTML)', /\binsertAdjacentHTML\b/],
  ['HTML injection (document.write)', /\bdocument\.write\b/],
  ['cloud-synced storage (storage.sync)', /\bstorage\.sync\b/],
  // About says so: "It never uses your microphone or camera."
  ['microphone or camera (getUserMedia)', /\bgetUserMedia\b|\bmediaDevices\b|\bgetDisplayMedia\b/],
  ['recording (MediaRecorder)', /\bMediaRecorder\b/],
  ['extra permission API (chrome.tabs.query)', /\bchrome\.tabs\.query\b/],
  ['cookies', /\bdocument\.cookie\b|\bchrome\.cookies\b/],
  ['a remote script or stylesheet in a page', /(?:src|href)\s*=\s*["']https?:\/\//],
];

describe('privacy and safety: what the source is not allowed to contain', () => {
  const files = sourceFiles(join(ROOT, 'src'));

  it('finds the source files it is meant to scan', () => {
    expect(files.length).toBeGreaterThan(15);
  });

  for (const [label, pattern] of BANNED) {
    it(`has no ${label}`, () => {
      const offenders = files.filter((f) => pattern.test(code(f))).map((f) => f.replace(ROOT, ''));
      expect(offenders).toEqual([]);
    });
  }

  it('only ever reaches YouTube through the content script, and does not call out from it', () => {
    const content = files.filter((f) => f.includes(`${join('src', 'content')}`));
    for (const f of content) expect(code(f)).not.toMatch(/https?:\/\/(?!www\.youtube\.com)[a-z0-9.-]+/i);
  });
});

/** A plain link under "If You Need a Hand" (28 December 2026). It carries nothing: the report is pasted by hand. */
const REPORT = 'https://github.com/Sugarcane-SK/nobody-asked/issues/new/choose';
const SHARE = [
  'http://www.w3.org/2000/svg',
  'https://www.linkedin.com/feed/',
  'https://www.reddit.com/submit',
  'https://x.com/intent/post',
];

describe('privacy and safety: web addresses', () => {
  it('in the page script there are none at all', () => {
    // the browser does not stop that script the way it stops the other pages, so here the reading has to be strict
    const files = sourceFiles(join(ROOT, 'src', 'content'));
    for (const f of files) expect(code(f).match(/(?:https?:)?\/\/(?:\$\{|[a-z0-9-]+\.)[^\n]{0,60}/gi) ?? [], f).toEqual([]);
  });
  it('outside the page script there are only the three share links, our own page for reporting a problem, and the name of the SVG format', () => {
    const files = sourceFiles(join(ROOT, 'src')).filter((f) => !f.includes(join('src', 'content')));
    const found = files.flatMap((f) => [...code(f).matchAll(/(?:https?:)?\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+[^'"`\s)?]*/gi)].map((m) => m[0]));
    expect([...new Set(found)].sort()).toEqual([...SHARE, REPORT].sort());
  });
  it('our own page is opened by a press, and is not told where from', () => {
    expect(readFileSync(join(ROOT, 'src/options/page.ts'), 'utf8')).toContain(`href: '${REPORT}', target: '_blank', rel: 'noopener noreferrer'`);
  });
});

describe('privacy and safety: the manifest', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8')) as Record<string, unknown>;

  it('asks for the storage permission and nothing else', () => {
    expect(manifest['permissions']).toEqual(['storage']);
    expect(manifest['optional_permissions']).toBeUndefined();
    expect(manifest['host_permissions']).toBeUndefined();
    expect(manifest['optional_host_permissions']).toBeUndefined();
  });

  it('runs its page script on youtube.com only', () => {
    const scripts = manifest['content_scripts'] as { matches: string[] }[];
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.matches).toEqual(['https://www.youtube.com/*']);
  });

  it('exposes nothing to web pages', () => {
    for (const key of ['web_accessible_resources', 'externally_connectable', 'update_url', 'oauth2', 'key']) {
      expect(manifest[key], key).toBeUndefined();
    }
  });

  it('has the browser itself stop the popup, Settings and welcome page from fetching or loading anything (this exact policy)', () => {
    expect(manifest['content_security_policy']).toEqual({
      extension_pages: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
  });

  it('is Manifest V3 (no remotely hosted code is possible)', () => {
    expect(manifest['manifest_version']).toBe(3);
  });
});

describe('the dodge is immediate: the manifest', () => {
  it('starts the page script before the page has loaded, so an ad cannot get in first', () => {
    const scripts = (JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8')) as { content_scripts: { run_at: string }[] }).content_scripts;
    expect(scripts.map((s) => s.run_at)).toEqual(['document_start']);
  });
});
