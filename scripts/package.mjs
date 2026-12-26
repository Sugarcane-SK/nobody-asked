// Makes the zips of the built extension to hand out: release/nobody-asked-<version>.zip
// for Chrome and release/nobody-asked-<version>-firefox.zip for Firefox, each
// containing one folder with the extension and a plain-language install guide. Source maps are left
// out. Nothing is uploaded anywhere. No libraries: the zip is written with Node's built-in zlib.
// Run: npm run package   (which runs every check and builds first; it stops at the first one that fails)
import { createHash } from 'node:crypto';
import { crc32 as nodeCrc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// the built scripts end by pointing at a source map; without the map that is a dead reference
function shipped(file) {
  const data = readFileSync(file);
  return file.endsWith('.js') ? Buffer.from(data.toString('utf8').replace(/^\/\/# sourceMappingURL=.*$/m, '')) : data;
}

/** The guide with lines of at most 90 characters: Windows Notepad may not wrap them. What follows a "- " or "1. " lines up under it. */
const wrapped = (text) =>
  text
    .split('\n')
    .map((line) => {
      if (line.length <= 90) return line;
      const indent = ' '.repeat(/^(\s*(?:- |\d+\. )?)/.exec(line)[1].length);
      const out = [];
      let now = '';
      for (const word of line.split(' ')) {
        if (now.trim() !== '' && now.length + 1 + word.length > 90) {
          out.push(now);
          now = indent + word;
        } else now = now === '' && out.length === 0 && word !== '' ? word : `${now} ${word}`;
      }
      return [...out, now].join('\n');
    })
    .join('\n');

// ---- minimal zip writer ----
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1; // a fixed date keeps builds repeatable

/** The licence travels with the program. Here it lies with the public papers; in the public copy, at the top. */
const LICENCE = existsSync('LICENSE') ? 'LICENSE' : 'public-only/LICENSE';

/** One zip: a folder holding extension/ (the built files), HOW-TO-INSTALL.txt (the guide) and LICENSE.txt. */
function writeZip({ dist, guide, suffix }) {
  if (!existsSync(`${dist}/manifest.json`)) {
    console.error(`${dist}/ is missing: run "npm run build" first.`);
    process.exit(1);
  }
  const { version } = JSON.parse(readFileSync(`${dist}/manifest.json`, 'utf8'));
  // No version in the folder name: Chrome tells unpacked extensions apart by folder, so a new name
  // would install every update as a second extension with empty stats. The zip file carries the version.
  const folder = `nobody-asked${suffix}`;
  const entries = walk(dist)
    .filter((f) => !f.endsWith('.map'))
    .map((f) => ({ name: `${folder}/extension/${relative(dist, f).replaceAll('\\', '/')}`, data: shipped(f) }));
  entries.push({ name: `${folder}/HOW-TO-INSTALL.txt`, data: Buffer.from(wrapped(readFileSync(guide, 'utf8'))) }, { name: `${folder}/LICENSE.txt`, data: readFileSync(LICENCE) });

  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const packed = deflateRawSync(entry.data, { level: 9 });
    const crc = crc32(entry.data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + packed.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);

  mkdirSync('release', { recursive: true });
  const out = `release/nobody-asked-${version}${suffix}.zip`;
  const zip = Buffer.concat([...locals, ...centrals, end]);
  checkZip(zip, out, { dist, guide, folder });
  writeFileSync(out, zip);
  console.log(`wrote ${out} (${entries.length} files, checked)`);
  return { name: out.split('/')[1], sum: createHash('sha256').update(zip).digest('hex') };
}

/** Every file the extension is made of. A new one has to be added here on purpose, so nothing is left out or let in by accident. */
const EXPECTED = [
  'background.js', 'content.js', 'icons/icon-128.png', 'icons/icon-16.png', 'icons/icon-32.png',
  'icons/icon-48.png', 'manifest.json', 'options.css', 'options.html', 'options.js',
  'popup.css', 'popup.html', 'popup.js', 'theme.js', 'welcome.css',
  'welcome.html', 'welcome.js',
];

/** Reads the finished zip back, with Node's own checksum rather than the one above, and stops before it is saved if anything is off. */
function checkZip(zip, file, { dist, guide, folder }) {
  const fail = (why) => {
    console.error(`${file} was not made: ${why}`);
    process.exit(1);
  };
  const end = zip.length - 22;
  if (zip.readUInt32LE(end) !== 0x06054b50) fail('it has no proper end');
  const list = zip.readUInt32LE(end + 16);
  const inside = new Map();
  let at = list;
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) fail('its list of files is broken');
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    const localName = local + 30;
    if (zip.readUInt32LE(local) !== 0x04034b50 || zip.toString('utf8', localName, localName + zip.readUInt16LE(local + 26)) !== name) fail(`${name} is listed under another name`);
    // the two headers of a file say the same: how it is packed, its checksum and both sizes
    if (!zip.subarray(local + 8, local + 26).equals(zip.subarray(at + 10, at + 28)) || zip.readUInt16LE(at + 10) !== 8) fail(`${name} has headers that disagree`);
    const start = localName + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = inflateRawSync(zip.subarray(start, start + zip.readUInt32LE(at + 20)));
    if (nodeCrc32(data) !== zip.readUInt32LE(at + 16) || data.length !== zip.readUInt32LE(at + 24)) fail(`${name} does not match its checksum or size`);
    inside.set(name, data);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  if (at !== end || zip.readUInt32LE(end + 12) !== end - list || zip.readUInt16LE(end + 8) !== inside.size) fail('its end does not match its list of files');
  const wanted = [...EXPECTED.map((f) => `${folder}/extension/${f}`), `${folder}/HOW-TO-INSTALL.txt`, `${folder}/LICENSE.txt`];
  const odd = [...wanted.filter((f) => !inside.has(f)).map((f) => `${f} is missing`), ...[...inside.keys()].filter((f) => !wanted.includes(f)).map((f) => `${f} does not belong in it`)];
  if (odd.length > 0) fail(odd.join(', '));
  for (const f of EXPECTED) {
    let source = readFileSync(`${dist}/${f}`);
    if (f.endsWith('.js')) {
      const pointer = source.lastIndexOf('//# sourceMappingURL=');
      if (pointer === -1 || source.length < 200) fail(`${f} is not a built script`);
      source = Buffer.concat([source.subarray(0, pointer), source.subarray(source.indexOf('\n', pointer))]);
    }
    if (!source.equals(inside.get(`${folder}/extension/${f}`))) fail(`${f} is not the built one`);
  }
  if (inside.get(`${folder}/HOW-TO-INSTALL.txt`)?.toString('utf8') !== wrapped(readFileSync(guide, 'utf8'))) fail('the guide is not the one it was made from');
  const told = inside.get(`${folder}/HOW-TO-INSTALL.txt`).toString('utf8');
  if (told.split(/\s+/).join(' ') !== readFileSync(guide, 'utf8').split(/\s+/).join(' ')) fail('the guide lost words when its lines were cut');
  if (told.split('\n').some((line) => line.length > 90)) fail('the guide has a line too long for Notepad');
  if (!readFileSync(LICENCE).equals(inside.get(`${folder}/LICENSE.txt`))) fail('the licence is not the one it was made from');
  const firefox = folder.endsWith('-firefox');
  if ((JSON.parse(readFileSync(`${dist}/manifest.json`, 'utf8')).browser_specific_settings !== undefined) !== firefox) fail('it holds the build for the other browser');
  if (/in Firefox/.test(readFileSync(guide, 'utf8').split('\n')[0]) !== firefox) fail('it holds the guide for the other browser');
}

const made = [
  writeZip({ dist: 'dist', guide: 'docs/install-chrome.md', suffix: '' }),
  writeZip({ dist: 'dist-firefox', guide: 'docs/install-firefox.md', suffix: '-firefox' }),
];
// so that anyone can check that the zip they have is this one
writeFileSync('release/SHA256SUMS.txt', made.map((m) => `${m.sum}  ${m.name}\n`).join(''));
