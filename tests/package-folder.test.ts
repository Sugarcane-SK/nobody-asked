// The zip has to install the way people guess: the folder you unzip is the folder you load. Until 0.17.1 the right one lay two
// folders further in. The guide said so, and an AI that somebody asked instead (28 December 2026) told them to load the outer one.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const guide = (n: string): string => readFileSync(`docs/${n}.md`, 'utf8').replaceAll('\r\n', '\n');
const part = (n: string, from: string): string => (guide(n).split(`\n${from}`)[1] ?? '').split(/\n\n\n/)[0] ?? '';

describe('the zip people download', () => {
  const script = readFileSync('scripts/package.mjs', 'utf8');
  it('has the extension at the top, where Windows, a Mac and Firefox look for it', () => {
    expect(script).toContain("name: relative(dist, f).replaceAll('\\\\', '/')");
    expect(script).not.toMatch(/name: `\$\{folder\}|\/extension\//);
  });
  it('carries the version in its file name, so people can tell zips apart', () => {
    expect(script).toContain('const out = `${folder}/nobody-asked-${version}${suffix}.zip`;');
  });
});

describe('the guides say the same as the zip', () => {
  it('Chrome: load the folder you unzipped', () => {
    const steps = part('install-chrome', 'Install (');
    expect(steps).toContain('Click once on the folder you unzipped');
    expect(steps).not.toContain('"extension"');
    expect(steps).toContain("It's the one with HOW-TO-INSTALL.txt in it.");
  });
  it('Firefox: choose the zip, with no unzipping', () => {
    const steps = part('install-firefox', 'Install (');
    expect(steps).toContain('choose the zip');
    expect(steps).not.toContain('Extract All');
    expect(guide('install-firefox')).toContain('After a restart, do steps 2 to 4 again.');
  });
  // Chrome tells unpacked extensions apart by the folder they are loaded from: a new folder is a second extension, with empty numbers
  // and both copies running
  it('Chrome: an update goes into the folder that is there, also one from before 0.17.2', () => {
    const steps = part('install-chrome', 'Updating to a newer version');
    expect(steps).toContain('Don\'t press "Load unpacked" again');
    expect(steps).toContain('"Loaded from"');
    expect(steps).toContain('If you started with 0.17.1 or older, it\'s the one called "extension"');
    expect(steps.indexOf('Save pack')).toBeLessThan(steps.indexOf('round arrow'));
  });
  // some programs unzip straight into Documents: "delete everything in that folder" would then be somebody's documents
  it('nobody is told to empty a folder, and removing says to look first', () => {
    for (const n of ['install-chrome', 'install-firefox']) expect(guide(n), n).not.toMatch(/delete (everything|what's in)/i);
    expect(part('install-chrome', 'Updating to a newer version')).toContain("You don't have to delete anything first.");
    expect(part('install-chrome', 'Removing it')).toContain('Look inside first');
  });
  // tried in Firefox 162: loaded over the old one, the numbers stay; with the old one removed first, they are gone
  it('Firefox: an update goes over the old one', () => {
    const steps = part('install-firefox', 'Updating to a newer version');
    expect(steps).toContain("If it's still there, don't remove it first.");
    expect(steps).toContain("It takes the place of the one that's there");
    expect(steps).toContain('Have you closed Firefox since you loaded it?');
  });
  it('the front page has the steps too, because that is what people and AIs read', () => {
    const at = ['public-only/README.md', 'README.md'].map((f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } }).find((t) => t.includes('## Install it')) ?? '';
    const install = at.split('## Install it')[1]?.split('\n## ')[0] ?? '';
    for (const words of ["You don't need a GitHub account", 'chrome://extensions', '"Load unpacked"', 'the folder you just unzipped', 'about:debugging', '"Load Temporary Add-on"']) expect(install, words).toContain(words);
    // whoever is updating has to hear it before the steps, not after
    expect(install.indexOf('older version already')).toBeGreaterThan(-1);
    expect(install.indexOf('older version already')).toBeLessThan(install.indexOf('"Load unpacked"'));
    for (const words of ['"Extract All"', 'reload any YouTube tabs']) expect(install, words).toContain(words);
  });
});
