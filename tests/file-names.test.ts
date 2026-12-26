// Every file the manifest and the three pages ask for is a file the build makes.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const build = readFileSync('build.mjs', 'utf8');
const entries = /const entries = \{([\s\S]*?)\};/.exec(build)?.[1] ?? '';
const made = new Set<string>([
  ...[...entries.matchAll(/^\s*(\w+):/gm)].map((m) => `${m[1]}.js`),
  ...[...build.matchAll(/'dist\/([^']+)'\]/g)].map((m) => m[1] as string),
  ...readdirSync('assets/icons').map((f) => `icons/${f}`),
]);

describe('names that have to match', () => {
  it('the build makes something', () => {
    expect(made.size).toBeGreaterThan(10);
  });
  it('the manifest names only files the build makes', () => {
    const m = JSON.parse(readFileSync('manifest.json', 'utf8')) as { icons: Record<string, string>; action: { default_popup: string; default_icon: Record<string, string> }; background: { service_worker: string }; options_ui: { page: string }; content_scripts: { js: string[] }[] };
    const named = [...Object.values(m.icons), m.action.default_popup, ...Object.values(m.action.default_icon), m.background.service_worker, m.options_ui.page, ...m.content_scripts.flatMap((c) => c.js)];
    expect(named.filter((f) => !made.has(f))).toEqual([]);
  });
  it.each(['options', 'popup', 'welcome'])('%s.html names only files the build makes', (page) => {
    const html = readFileSync(`src/${page}/${page}.html`, 'utf8');
    const named = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1] as string).filter((f) => !/^[a-z]+:/.test(f));
    expect(named.length).toBeGreaterThan(1);
    expect(named.filter((f) => !made.has(f))).toEqual([]);
  });
  it('pages opened by name from the scripts are pages the build makes', () => {
    const opened = ['src/popup/index.ts', 'src/background.ts', 'src/options/index.ts', 'src/welcome/index.ts'].flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/getURL\('([^']+)'\)/g)].map((m) => m[1] as string));
    expect(opened.length).toBeGreaterThan(0);
    expect(opened.filter((f) => !made.has(f.split(/[?#]/)[0] as string))).toEqual([]);
  });
});
