// Real-Firefox check of dist-firefox/. Run: npm run smoke:firefox   (after npm run build)
//
// Starts its own headless Firefox on a brand new temporary profile (never your own profile),
// installs dist-firefox/ as a temporary add-on over WebDriver BiDi (webExtension.install), then:
//   1. confirms the background script opened the welcome page and set the badge,
//   2. loads the welcome, options and popup pages and reads the browser error console for them,
//   3. opens a YouTube watch page signed out, forces the ad class (scripts/smoke/force-ad.js)
//      and watches for mute, cover, reload and resume (scripts/smoke/state.js),
//   4. reads the stored stats afterwards.
// It ends only the Firefox it started and deletes the temporary profile. Node built-ins only.
// The only network traffic is Firefox loading youtube.com. Nothing is installed or downloaded.
//
// Option: --no-youtube (add-on pages only, no web traffic at all).
// FIREFOX=<path to firefox> overrides where Firefox is looked for.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const WATCH_URL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'; // Big Buck Bunny, Blender Foundation
const DIST = resolve('dist-firefox');
const withYouTube = !process.argv.includes('--no-youtube');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

function findFirefox() {
  const candidates = [
    process.env.FIREFOX,
    'C:/Program Files/Mozilla Firefox/firefox.exe',
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    '/usr/bin/firefox',
  ];
  return candidates.find((p) => p && existsSync(p));
}

const freePort = () =>
  new Promise((done, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

// ---- a very small WebDriver BiDi client over Node's built-in WebSocket ----
class Bidi {
  #socket;
  #next = 1;
  #pending = new Map();
  events = [];
  static async connect(url) {
    const bidi = new Bidi();
    bidi.#socket = new WebSocket(url);
    await new Promise((open, fail) => {
      bidi.#socket.addEventListener('open', open, { once: true });
      bidi.#socket.addEventListener('error', () => fail(new Error(`cannot connect to ${url}`)), { once: true });
    });
    bidi.#socket.addEventListener('message', (message) => {
      const data = JSON.parse(message.data);
      if (data.type === 'event') return void bidi.events.push(data);
      const waiting = bidi.#pending.get(data.id);
      if (!waiting) return;
      bidi.#pending.delete(data.id);
      if (data.type === 'error') waiting.fail(new Error(`${data.error}: ${data.message}`));
      else waiting.done(data.result);
    });
    return bidi;
  }
  send(method, params = {}) {
    const id = this.#next++;
    return new Promise((done, fail) => {
      this.#pending.set(id, { done, fail });
      this.#socket.send(JSON.stringify({ id, method, params }));
    });
  }
  /** Runs an expression in a tab and returns its JSON-able value. */
  async evaluate(context, expression) {
    const reply = await this.send('script.evaluate', {
      expression: `(async () => JSON.stringify(await (${expression})))()`,
      target: { context },
      awaitPromise: true,
    });
    if (reply.type !== 'success') throw new Error(reply.exceptionDetails?.text ?? 'script failed');
    return reply.result.value === undefined ? undefined : JSON.parse(reply.result.value);
  }
  close() {
    this.#socket.close();
  }
}

const probe = (file) => readFileSync(new URL(file, import.meta.url), 'utf8').trim().replace(/;$/, '');

// ---- start our own Firefox ----
const firefoxPath = findFirefox();
if (!firefoxPath) {
  console.error('Firefox was not found. Set FIREFOX to the path of firefox.');
  process.exit(2);
}
if (!existsSync(join(DIST, 'manifest.json'))) {
  console.error('dist-firefox/ is missing: run "npm run build" first.');
  process.exit(2);
}

const profile = mkdtempSync(join(tmpdir(), 'nobody-asked-firefox-'));
writeFileSync(
  join(profile, 'user.js'),
  [
    // a quiet throwaway profile: no first-run pages, no update or telemetry traffic
    ['browser.shell.checkDefaultBrowser', false],
    ['browser.aboutwelcome.enabled', false],
    ['startup.homepage_welcome_url', ''],
    ['startup.homepage_override_url', ''],
    ['browser.startup.page', 0],
    ['app.update.enabled', false],
    ['app.update.disabledForTesting', true],
    ['datareporting.policy.dataSubmissionEnabled', false],
    ['datareporting.healthreport.uploadEnabled', false],
    ['toolkit.telemetry.enabled', false],
    ['app.normandy.enabled', false],
    // let the test video start by itself, as it does for someone who has used YouTube before
    ['media.autoplay.default', 0],
    ['media.autoplay.blocking_policy', 0],
  ]
    .map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`)
    .join('\n'),
);

const port = await freePort();
const firefox = spawn(
  firefoxPath,
  ['--headless', '--no-remote', '--wait-for-browser', '--profile', profile, '--remote-debugging-port', String(port)],
  // reading the add-on's own pages over BiDi needs this switch; it applies to this one test process only
  { stdio: 'ignore', env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } },
);
let exited = false;
firefox.once('exit', () => (exited = true));
console.log(`started Firefox pid ${firefox.pid} on a new profile: ${profile}`);

async function endFirefox(bidi) {
  try {
    await Promise.race([bidi?.send('browser.close'), sleep(5000)]);
  } catch {
    /* fall through to ending the process */
  }
  bidi?.close();
  for (let i = 0; i < 50 && !exited; i++) await sleep(200);
  if (!exited) {
    // only the process this script started, and what it started
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(firefox.pid), '/T', '/F'], { stdio: 'ignore' });
    else firefox.kill('SIGKILL');
    for (let i = 0; i < 25 && !exited; i++) await sleep(200);
  }
  for (let i = 0; i < 10; i++) {
    try {
      rmSync(profile, { recursive: true, force: true });
      break;
    } catch {
      await sleep(500);
    }
  }
  console.log(`Firefox ended: ${exited}. Temporary profile removed: ${!existsSync(profile)}.`);
}

let bidi;
try {
  for (let i = 0; i < 150 && !bidi && !exited; i++) {
    try {
      bidi = await Bidi.connect(`ws://127.0.0.1:${port}/session`);
    } catch {
      await sleep(200);
    }
  }
  if (!bidi) throw new Error('Firefox did not open its WebDriver BiDi port');

  const session = await bidi.send('session.new', { capabilities: {} });
  const caps = session.capabilities;
  console.log(`${caps.browserName} ${caps.browserVersion}, headless, add-on folder ${DIST}`);
  await bidi.send('session.subscribe', {
    events: ['browsingContext.load'],
  });

  // ---- install as a temporary add-on ----
  const installed = await bidi.send('webExtension.install', { extensionData: { type: 'path', path: DIST } });
  const manifest = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8'));
  check('installs as a temporary add-on', installed.extension === manifest.browser_specific_settings.gecko.id, `id ${installed.extension}`);

  // ---- background: the welcome page opens once on install ----
  let welcome;
  for (let i = 0; i < 50 && !welcome; i++) {
    const { contexts } = await bidi.send('browsingContext.getTree', {});
    welcome = contexts.find((c) => /^moz-extension:\/\/[^/]+\/welcome\.html/.test(c.url));
    if (!welcome) await sleep(200);
  }
  check('background script runs: welcome page opened on install', welcome !== undefined);
  if (!welcome) throw new Error('no welcome tab, so the add-on address is unknown');
  const base = welcome.url.replace(/welcome\.html.*$/, '');

  // ---- the three pages ----
  // Firefox does not send console messages from add-on pages over BiDi, so read the browser's own
  // error console instead (it holds script errors, warnings and console.error calls from every page)
  const chromeWindow = (await bidi.send('browsingContext.getTree', { 'moz:scope': 'chrome' })).contexts[0].context;
  const addonProblems = () =>
    bidi.evaluate(
      chromeWindow,
      `Services.console.getMessageArray().map((m) => {
        if (m instanceof Ci.nsIScriptError) return { text: m.errorMessage, file: m.sourceName, line: m.lineNumber, level: m.logLevel };
        if (m instanceof Ci.nsIConsoleMessage) return { text: m.message, file: '', line: 0, level: m.logLevel };
        return null;
      }).filter((m) => m && m.level >= 2 && (m.file + m.text).includes(${JSON.stringify(base)}))
        .map((m) => (m.level >= 3 ? 'error: ' : 'warn: ') + m.text + ' @ ' + m.file.split('/').pop() + ':' + m.line)`,
    );

  const pageFacts = `({
    title: document.title,
    words: document.body.innerText.trim().split(/\\s+/).length,
    buttons: document.querySelectorAll('button').length,
    version: chrome.runtime.getManifest().version,
  })`;
  const pages = {};
  for (const name of ['welcome', 'options', 'popup']) {
    // BiDi may not navigate a web tab to a moz-extension address, so the add-on opens its own pages
    // (the welcome tab is the one the background script opened by itself)
    let context = name === 'welcome' ? welcome.context : undefined;
    if (!context) {
      await bidi.evaluate(welcome.context, `chrome.tabs.create({ url: ${JSON.stringify(`${name}.html`)} }).then(() => true)`);
      for (let i = 0; i < 50 && !context; i++) {
        await sleep(200);
        const { contexts } = await bidi.send('browsingContext.getTree', {});
        context = contexts.find((c) => c.url === `${base}${name}.html`)?.context;
      }
      if (!context) throw new Error(`${name}.html did not open`);
    }
    pages[name] = context;
    for (let i = 0; i < 50 && (await bidi.evaluate(context, 'document.readyState')) !== 'complete'; i++) await sleep(200);
    await sleep(1500);
    const facts = await bidi.evaluate(context, pageFacts);
    const errors = (await addonProblems()).filter((t) => t.includes(`${name}.`));
    check(
      `${name} page loads with content and no errors, warnings or failed files`,
      facts.words > 5 && facts.version === manifest.version && errors.length === 0,
      `"${facts.title}", ${facts.words} words, ${facts.buttons} buttons${errors.length ? `; ${errors.join(' | ')}` : ''}`,
    );
  }

  // the error check above must be able to fail: log one on purpose and see it arrive
  await bidi.evaluate(pages.options, `(setTimeout(() => { throw new Error('smoke self-test'); }, 0), true)`);
  // (a tab in the background runs its timers once a second in Firefox, so half a second could be too short)
  let seen = false;
  for (let i = 0; i < 12 && !seen; i++) {
    await sleep(250);
    seen = (await addonProblems()).some((t) => t.includes('smoke self-test'));
  }
  check('the error check can see errors on add-on pages', seen);

  const badge = await bidi.evaluate(pages.options, `chrome.action.getBadgeText({})`);
  check('toolbar badge is set by the background script', badge === 'ON', `badge "${badge}"`);

  const apis = await bidi.evaluate(
    pages.options,
    `({
      storageKeys: Object.keys(await chrome.storage.local.get(null)),
      promiseFromChromeNamespace: chrome.storage.local.get(null) instanceof Promise,
      webShare: typeof navigator.share,
      canShare: typeof navigator.canShare,
      clipboardItem: typeof ClipboardItem,
      clipboardPng: typeof ClipboardItem === 'function' && typeof ClipboardItem.supports === 'function' ? ClipboardItem.supports('image/png') : null,
      clipboardWrite: typeof navigator.clipboard?.write,
      shareButtons: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter((t) => /share|copy/i.test(t)),
    })`,
  );
  console.log('API facts on the options page:', JSON.stringify(apis));
  check('chrome.* calls return promises (the source relies on it)', apis.promiseFromChromeNamespace === true);
  check('copying the card image is possible (ClipboardItem with image/png)', apis.clipboardItem === 'function' && apis.clipboardWrite === 'function' && apis.clipboardPng !== false);

  // ---- a real YouTube watch page, signed out ----
  if (withYouTube) {
    const { context } = await bidi.send('browsingContext.create', { type: 'tab' });
    await bidi.send('browsingContext.navigate', { context, url: WATCH_URL, wait: 'interactive' });
    const state = () => bidi.evaluate(context, probe('./state.js')).catch((error) => ({ error: error.message }));
    const where = async () => (await bidi.send('browsingContext.getTree', { root: context })).contexts[0].url;

    let s;
    for (let i = 0; i < 80; i++) {
      await sleep(500);
      s = await state();
      if (s.videoTime > 4 && !s.paused && !s.adOnScreen) break;
    }
    const url = await where();
    if (!/^https:\/\/www\.youtube\.com\/watch/.test(url)) {
      check('YouTube watch page reached', false, `landed on ${new URL(url).host}: a consent or sign-in wall; the page test was skipped`);
    } else {
      // when it does not start, say what the page shows: a refusal by YouTube looks just like a fault of ours otherwise
      if (!(s.videoTime > 4 && !s.paused)) {
        const seen = await bidi.evaluate(context, `(() => { const p = document.querySelector('#movie_player'); const v = document.querySelector('video'); return { player: p?.className ?? null, message: (document.querySelector('.ytp-error, yt-playability-error-supported-renderers, #error-screen')?.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 200), ready: v?.readyState, source: Boolean(v?.src), error: v?.error?.code ?? null }; })()`).catch((error) => ({ error: error.message }));
        console.log('what the page shows instead:', JSON.stringify(seen));
      }
      check('YouTube video is playing before the test', s.videoTime > 4 && !s.paused, JSON.stringify(s));
      check('content script is running on the watch page (it wrote its run state)', s.currentBuild === true || s.phase !== undefined, `phase ${s.phase}`);

      const loadsBefore = bidi.events.filter((e) => e.method === 'browsingContext.load' && e.params.context === context).length;
      const forcedAt = s.videoTime;
      // The page reloads the instant the ad is spotted, too soon to catch by polling. So note, on the
      // old page, the moment it is muted and covered; sessionStorage carries the note across.
      await bidi.evaluate(
        context,
        `(() => {
          sessionStorage.removeItem('na-smoke-seen');
          new MutationObserver(() => {
            const line = document.getElementById('nobody-asked-overlay')?.shadowRoot?.querySelector('.line')?.textContent;
            const muted = document.querySelector('#movie_player video')?.muted === true;
            if (line && muted) sessionStorage.setItem('na-smoke-seen', line);
          }).observe(document.getElementById('movie_player'), { subtree: true, childList: true, attributes: true });
          return true;
        })()`,
      );
      console.log(await bidi.evaluate(context, probe('./force-ad.js')));

      const seen = { muted: false, cover: false, reload: false, resumed: false, idle: false };
      let coverLine;
      let last = '';
      let final;
      for (let i = 0; i < 120; i++) {
        await sleep(250);
        const now = await state();
        if (now.error) continue; // mid-reload
        final = now;
        const loads = bidi.events.filter((e) => e.method === 'browsingContext.load' && e.params.context === context).length;
        if (now.adOnScreen && now.muted) seen.muted = true;
        if (now.adOnScreen && now.line) (seen.cover = true), (coverLine ??= now.line);
        if (loads > loadsBefore) seen.reload = true;
        if (seen.reload && !now.adOnScreen && now.videoTime >= forcedAt - 3 && !now.paused && !now.muted) seen.resumed = true;
        if (seen.resumed && now.phase === 'idle') seen.idle = true;
        const line = `phase=${now.phase} reloads=${now.reloads} ad=${now.adOnScreen} muted=${now.muted} paused=${now.paused} t=${now.videoTime?.toFixed(1)} target=${now.resumeTarget} meta=${now.meta ?? ''}`;
        const key = line.replace(/ t=[^ ]+/, '');
        if (key !== last) console.log(`  +${(i * 0.25).toFixed(1)}s  ${line}`), (last = key);
        if (seen.idle) break;
      }
      const noted = await bidi.evaluate(context, `sessionStorage.getItem('na-smoke-seen')`);
      if (noted) (seen.muted = true), (seen.cover = true), (coverLine ??= noted);
      check('forced ad: the video is muted', seen.muted);
      check('forced ad: the cover with a roast line appears', seen.cover, coverLine ? `${coverLine.length} characters` : '');
      check('forced ad: the page reloads', seen.reload);
      check('after the reload: playing again, unmuted, at or after where it was', seen.resumed, `forced at ${forcedAt?.toFixed(1)}s, now ${final?.videoTime?.toFixed(1)}s`);
      check('engine returns to idle', seen.idle, `phase ${final?.phase}, toast "${final?.meta ?? ''}"`);
      const stored = await bidi.evaluate(
        pages.options,
        `(async () => {
          // the count is written just after the engine goes idle: give it up to 5 s, then report whatever is there
          let all = {};
          for (let i = 0; i < 50; i++) {
            all = await chrome.storage.local.get(null);
            if (all.stats && (await chrome.action.getBadgeText({})) !== 'ON') break;
            await new Promise((r) => setTimeout(r, 100));
          }
          return { stats: all.stats, historyCount: Array.isArray(all.history) ? all.history.length : all.history?.episodes?.length, last: (Array.isArray(all.history) ? all.history : all.history?.episodes)?.at(-1), badge: await chrome.action.getBadgeText({}) };
        })()`,
      );
      console.log('stored afterwards:', JSON.stringify(stored));
      check('the dodge reached storage and the badge', stored.badge !== 'ON' && stored.badge !== '', `badge "${stored.badge}"`);
    }
  }
  const leftovers = (await addonProblems()).filter((t) => !t.includes('smoke self-test'));
  check('no errors or warnings from any part of the add-on (background and page script included)', leftovers.length === 0, leftovers.join(' | '));
} catch (error) {
  check('run completed', false, error.message);
} finally {
  await endFirefox(bidi);
}

const failed = results.filter((r) => !r.ok);
console.log(failed.length === 0 ? `\nFIREFOX SMOKE PASSED (${results.length} checks).` : `\nFIREFOX SMOKE FAILED: ${failed.map((f) => f.name).join('; ')}`);
process.exit(failed.length === 0 ? 0 : 1);
