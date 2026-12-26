// @vitest-environment jsdom
// The five small changes of 0.14.9, from the design reviews of 2026-12-24.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountOptions, type PageDeps } from '../src/options/page';
import { mountWelcome } from '../src/welcome/page';

const STATS = { dodged: 7, refreshes: 15, secondsDodged: 107, longestFight: 3, gaveUp: 1, since: 5 };

async function options(over: Partial<PageDeps> = {}): Promise<void> {
  document.body.innerHTML = '<main id="app"></main>';
  const canvas = document.createElement('canvas');
  canvas.getContext = (() => null) as never;
  await mountOptions(document, {
    store: memoryStore({ [KEYS.stats]: STATS }),
    makeCanvas: () => canvas,
    copyText: vi.fn(),
    copyImage: vi.fn(),
    download: vi.fn(),
    openUrl: vi.fn(),
    confirm: () => true,
    version: '9.9.9',
    ...over,
  } as unknown as PageDeps);
}

beforeEach(() => vi.restoreAllMocks());

describe('sharing', () => {
  it('every button that opens a site says it posts there', async () => {
    await options();
    const words = ['post-x', 'post-linkedin', 'post-reddit'].map((id) => document.getElementById(id)?.textContent);
    expect(words).toEqual(['Post on X', 'Post on LinkedIn', 'Post on Reddit']);
  });
  it('copying and saving are one row, posting is the next', async () => {
    await options({ shareImage: vi.fn() });
    const rows = [...document.querySelectorAll('[aria-label="Share your card"] .buttons')].map((r) => [...r.querySelectorAll('button')].map((b) => b.id));
    expect(rows).toEqual([
      ['copy-card', 'share-image', 'download-card', 'copy-share-text'],
      ['post-x', 'post-linkedin', 'post-reddit'],
    ]);
  });
});

describe('screen readers', () => {
  it('every setting is described by the help text beside it', async () => {
    await options({ privateCountingAllowed: true } as Partial<PageDeps>);
    const rows = [...document.querySelectorAll('#overview .setting')];
    expect(rows.length).toBe(8);
    for (const row of rows) {
      const control = row.querySelector('[role="radiogroup"], select, input[type="checkbox"]');
      const ids = control?.getAttribute('aria-describedby')?.split(' ') ?? [];
      expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([...(ids[0] === 'refresh-note' ? ['These only matter if you chose Refresh.'] : []), ...[...row.querySelectorAll('.help')].map((h) => h.textContent)]);
      expect(ids.length).toBeGreaterThan(0);
    }
    const all = [...document.querySelectorAll('[id]')].map((n) => n.id);
    expect(new Set(all).size).toBe(all.length);
  });
  it('a row with nothing to set (Firefox private windows) is left alone', async () => {
    await options({ privateCountingAllowed: false } as Partial<PageDeps>);
    expect(document.querySelectorAll('#overview .setting').length).toBe(8);
    expect(document.querySelectorAll('#overview [aria-describedby]').length).toBe(7);
  });
  it('the welcome demo has a role, without which its name is not read', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    await mountWelcome(document, { store: memoryStore({}), openOptions: vi.fn(), closeTab: vi.fn() });
    const stage = document.querySelector('.stage');
    expect(stage?.getAttribute('role')).toBe('group');
    expect(stage?.getAttribute('aria-label')).toBe('A demo with a pretend ad');
  });
});

describe('the guides', () => {
  it.each(['docs/install-chrome.md', 'docs/install-firefox.md'])('%s says what to do when nothing ever happens', (file) => {
    expect(readFileSync(file, 'utf8')).toContain('If nothing ever happens on YouTube');
  });
});
