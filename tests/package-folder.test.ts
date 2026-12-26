import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Chrome tells unpacked extensions apart by the folder they are loaded from. A version number in the
// folder name made every update a second extension, with empty stats and both copies running.
describe('the zip people download', () => {
  const script = readFileSync('scripts/package.mjs', 'utf8');
  it('unzips to the same folder name for every version, so an update replaces the old one', () => {
    expect(script).toContain('const folder = `nobody-asked${suffix}`;');
  });
  it('still carries the version in the file name, so people can tell zips apart', () => {
    expect(script).toContain('const out = `release/nobody-asked-${version}${suffix}.zip`;');
  });
});
