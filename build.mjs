// Bundles the extension into dist/, which is the folder you load in Chrome ("Load unpacked").
// Entry points that don't exist yet are skipped, so this stays safe as phases land.
import { build } from 'esbuild';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { firefoxManifest } from './scripts/firefox-manifest.mjs';

const entries = {
  content: 'src/content/index.ts',
  options: 'src/options/index.ts',
  welcome: 'src/welcome/index.ts',
  popup: 'src/popup/index.ts',
  background: 'src/background.ts',
  theme: 'src/ui/theme-first.ts',
};

const present = Object.entries(entries).filter(([, file]) => existsSync(file));

if (present.length === 0) {
  console.log('Nothing to build yet (no entry points under src/).');
  process.exit(0);
}

// Start from an empty dist/ so a file that no longer exists in the source cannot linger in the folder
// that gets loaded or zipped (dist-firefox/ is already rebuilt from scratch below).
rmSync('dist', { recursive: true, force: true });

await build({
  entryPoints: Object.fromEntries(present),
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: 'chrome110',
  sourcemap: true,
  logLevel: 'info',
});

mkdirSync('dist', { recursive: true });
const staticFiles = [
  ['manifest.json', 'dist/manifest.json'],
  ['src/options/options.html', 'dist/options.html'],
  ['src/options/options.css', 'dist/options.css'],
  ['src/welcome/welcome.html', 'dist/welcome.html'],
  ['src/welcome/welcome.css', 'dist/welcome.css'],
  ['src/popup/popup.html', 'dist/popup.html'],
  ['src/popup/popup.css', 'dist/popup.css'],
];
for (const [from, to] of staticFiles) if (existsSync(from)) copyFileSync(from, to);

// icons: made by scripts/make-icons.mjs, kept in assets/icons
if (existsSync('assets/icons')) {
  mkdirSync('dist/icons', { recursive: true });
  for (const file of readdirSync('assets/icons')) copyFileSync(`assets/icons/${file}`, `dist/icons/${file}`);
}

console.log('dist/ is ready: load this folder in chrome://extensions (Developer mode -> Load unpacked).');

// Firefox: the same built files with a Firefox manifest (see scripts/firefox-manifest.mjs for what
// differs and why). dist/ above is not touched by this step.
rmSync('dist-firefox', { recursive: true, force: true });
cpSync('dist', 'dist-firefox', { recursive: true });
writeFileSync(
  'dist-firefox/manifest.json',
  `${JSON.stringify(firefoxManifest(JSON.parse(readFileSync('manifest.json', 'utf8'))), null, 2)}\n`,
);
console.log('dist-firefox/ is ready: in Firefox open about:debugging, This Firefox, Load Temporary Add-on.');
