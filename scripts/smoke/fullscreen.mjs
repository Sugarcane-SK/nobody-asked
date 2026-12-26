// npm run smoke:fullscreen (after npm run build). A throwaway headless Edge with the built extension loaded, on a
// temporary profile, on a real YouTube watch page (signed out). The ad is forced, and the Skip button is a
// stand-in put where YouTube puts it, because a real one only exists on a real ad. Needs Edge and the
// network; not part of npm run verify.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..').replaceAll('\\', '/');
// screenshots go to the folder named on the command line, else a temporary one
const HERE = process.argv[2] ?? join(tmpdir(), 'nobody-asked-fullscreen');
const PROFILE = join(tmpdir(), `nobody-asked-edge-${Date.now()}`);
const EDGE = process.env['EDGE_PATH'] ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if (!existsSync(EDGE) || !existsSync(`${ROOT}/dist/manifest.json`)) throw new Error('needs Edge (set EDGE_PATH) and a built dist/ (npm run build)');
const PORT = 9334;
const WATCH = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'; // Big Buck Bunny, a long open-licence film
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(HERE, { recursive: true });

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const waiting = new Map();
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (!msg.id) return;
      const w = waiting.get(msg.id);
      waiting.delete(msg.id);
      msg.error ? w.reject(new Error(msg.error.message)) : w.resolve(msg.result);
    };
    ws.onerror = () => reject(new Error('websocket failed'));
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => { id += 1; waiting.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); }),
      close: () => ws.close(),
    });
  });
}

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

spawn(EDGE, ['--headless=new', '--mute-audio', '--disable-gpu', '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800',
  `--user-data-dir=${PROFILE}`, `--load-extension=${ROOT}/dist`, `--disable-extensions-except=${ROOT}/dist`,
  `--remote-debugging-port=${PORT}`, '--remote-debugging-address=127.0.0.1', 'about:blank'], { stdio: 'ignore', detached: true }).unref();

let version;
for (let i = 0; i < 100 && !version; i++) {
  try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(200); }
}
if (!version) throw new Error('the headless browser did not start');
const browser = await connect(version.webSocketDebuggerUrl);

try {
  await sleep(2500);
  let targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  check('the extension is loaded', targets.some((t) => /^chrome-extension:/.test(t.url)), `${version.Browser}`);

  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.send('Page.enable');
  await page.send('Page.bringToFront');
  await page.send('Page.navigate', { url: WATCH });
  const run = async (expression) => (await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  const state = () => run(readFileSync(`${ROOT}/scripts/smoke/state.js`, 'utf8'));
  const shot = async (name) => { const s = await page.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${HERE}/${name}.png`, Buffer.from(s.data, 'base64')); };

  let playing = false;
  for (let i = 0; i < 80 && !playing; i++) {
    await sleep(500);
    playing = await run(`(() => { const v = document.querySelector('#movie_player video'); if (v && v.paused) v.play().catch(()=>{}); return !!v && !v.paused && v.currentTime > 2 && !document.getElementById('movie_player').classList.contains('ad-showing'); })()`);
  }
  check('a real YouTube video is playing', playing);
  await run(`document.querySelector('#movie_player video').muted = false; window.__marker = 'same page'`);

  // real input: move over the player, then press YouTube's own full screen key
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 400, y: 300 });
  await run(`document.getElementById('movie_player').focus()`);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'f', code: 'KeyF', text: 'f', windowsVirtualKeyCode: 70 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70 });
  await sleep(1500);
  if (!(await run('!!document.fullscreenElement'))) {
    const at = await run(`(() => { const r = document.querySelector('.ytp-fullscreen-button').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await sleep(1500);
  }
  const fs = await run(`document.fullscreenElement ? (document.fullscreenElement.id || document.fullscreenElement.tagName) : null`);
  check('the player is in full screen', !!fs, `full screen element: ${fs}`);

  const before = await run(`document.querySelector('#movie_player video').currentTime`);
  await run(readFileSync(`${ROOT}/scripts/smoke/force-ad.js`, 'utf8'));
  await sleep(1200);
  let s = await state();
  check('forced ad in full screen: covered, not refreshed', s.phase === 'covering' && (await run('window.__marker')) === 'same page', `phase ${s.phase}`);
  check('the ad is muted', s.muted === true);
  check('the cover says why', s.meta === "It won't refresh in full screen. The ad stays hidden until it ends.", `meta "${s.meta}"`);
  check('still in full screen', await run('!!document.fullscreenElement'));

  // a stand-in Skip button where YouTube puts it, under our cover
  await run(`(() => { const p = document.getElementById('movie_player'); const b = document.createElement('button'); b.className = 'ytp-skip-ad-button'; b.id = 'na-test-skip'; b.textContent = 'Skip (stand-in)';
    b.style.cssText = 'position:absolute;right:24px;bottom:90px;width:150px;height:44px;z-index:50;background:#222;color:#fff;border:1px solid #fff;font:14px sans-serif';
    b.addEventListener('click', () => { window.__skipped = (window.__skipped || 0) + 1; }); p.append(b); })()`);
  await sleep(600);
  const hit = await run(`(() => { const r = document.getElementById('na-test-skip').getBoundingClientRect(); const c = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    const at = (x, y) => { const e = document.elementFromPoint(x, y); return e ? (e.id || e.className || e.tagName) : null; };
    return { c, onButton: at(c.x, c.y), elsewhere: at(200, 200), opening: document.getElementById('nobody-asked-overlay').shadowRoot.querySelector('.wrap').dataset.opening || null }; })()`);
  check('the cover is cut open around the Skip button', !!hit.opening, `opening ${hit.opening}`);
  check('a click there reaches Skip, not the cover', hit.onButton === 'na-test-skip', `hit ${hit.onButton}`);
  check('the rest of the screen is still covered', hit.elsewhere === 'nobody-asked-overlay', `hit ${hit.elsewhere}`);
  await shot('fs-covered');
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: hit.c.x, y: hit.c.y, button: 'left', clickCount: 1 });
  await sleep(300);
  check('a real mouse click on Skip registers', (await run('window.__skipped || 0')) === 1);
  await run(`document.getElementById('na-test-skip').remove()`);

  await sleep(6000);
  s = await state();
  const after = await run(`({ fs: !!document.fullscreenElement, marker: window.__marker, t: document.querySelector('#movie_player video').currentTime, coverOn: document.getElementById('nobody-asked-overlay').shadowRoot.querySelector('.wrap').className })`);
  check('after the ad: idle, sound back, cover gone', s.phase === 'idle' && s.muted === false && !/\bon\b/.test(after.coverOn), `phase ${s.phase}, muted ${s.muted}`);
  check('after the ad: still in full screen, never reloaded, video moved on', after.fs && after.marker === 'same page' && after.t > before, `t ${before.toFixed(1)} to ${after.t.toFixed(1)}`);
  await shot('fs-after');

  // control: out of full screen the reload still happens
  await run('document.exitFullscreen()');
  await sleep(1500);
  await run(readFileSync(`${ROOT}/scripts/smoke/force-ad.js`, 'utf8'));
  await sleep(5000);
  const marker = await run('window.__marker || null');
  check('control: not in full screen, the page reloads as before', marker === null, `marker ${marker}`);
  page.close();
} finally {
  browser.send('Browser.close').catch(() => {});
  await sleep(1500);
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch { /* the browser may still hold a file */ }
}
console.log(results.every(Boolean) ? `ALL ${results.length} CHECKS PASSED` : `FAILED: ${results.filter((r) => !r).length} of ${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
