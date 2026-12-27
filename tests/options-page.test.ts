// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MILESTONE_KEY } from '../src/core/milestones';
import { BRITISH_PACK, DEFAULT_PACK } from '../src/core/roasts';
import { parseCustomPack } from '../src/core/settings';
import { KEYS, memoryStore } from '../src/core/storage';
import { mountOptions, STATUS_MS, type PageDeps } from '../src/options/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`#${id} missing`);
  return node as T;
};
const type = (id: string, value: string): void => {
  const node = $<HTMLInputElement | HTMLTextAreaElement>(id);
  node.value = value;
  node.dispatchEvent(new Event('input', { bubbles: true }));
};
const toggle = (id: string, checked: boolean): void => {
  const node = $<HTMLInputElement>(id);
  node.checked = checked;
  node.dispatchEvent(new Event('change', { bubbles: true }));
};
const click = (id: string): void => $(id).click();
const readBlob = (blob: Blob): Promise<string> =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

async function mount(initial: Record<string, unknown> = {}, over: Partial<PageDeps> = {}) {
  document.body.innerHTML = '<main id="app"></main>';
  const store = memoryStore(initial);
  const downloads: { filename: string; blob: Blob }[] = [];
  const copied: Blob[] = [];
  const copiedText: string[] = [];
  const opened: string[] = [];
  const drawn: string[] = [];
  // a real <canvas> element; jsdom has no 2D context, so give it a recording one
  const canvas = document.createElement('canvas');
  canvas.getContext = (() => ({
    fillStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect: () => {},
    beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, bezierCurveTo: () => {}, arc: () => {}, arcTo: () => {}, closePath: () => {}, fill: () => {}, stroke: () => {},
    fillText: (t: string) => void drawn.push(t),
    measureText: () => ({ width: 0 }),
  })) as unknown as HTMLCanvasElement['getContext'];
  canvas.toBlob = ((cb: (b: Blob | null) => void) =>
    cb(new Blob(['png'], { type: 'image/png' }))) as HTMLCanvasElement['toBlob'];
  const deps: PageDeps = {
    store,
    download: (filename, blob) => void downloads.push({ filename, blob }),
    copyImage: (blob) => {
      copied.push(blob);
      return Promise.resolve();
    },
    copyText: (text) => {
      copiedText.push(text);
      return Promise.resolve();
    },
    version: '9.9.9',
    browser: 'TestBrowser/1.0',
    openUrl: (url) => void opened.push(url),
    readFile: () => Promise.resolve('{}'),
    confirm: () => true,
    makeCanvas: () => canvas,
    ...over,
  };
  await mountOptions(document, deps);
  return { store, downloads, copied, copiedText, drawn, opened };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('options page: general settings', () => {
  it('shows the defaults', async () => {
    await mount();
    expect($<HTMLInputElement>('enabled').checked).toBe(true);
    expect($<HTMLInputElement>('sound').checked).toBe(false);
    expect($<HTMLInputElement>('pack-mild').checked).toBe(true);
    expect($('custom-note').textContent).toContain("You haven't saved one of your own yet");
  });

  it('saves toggles and the pack choice', async () => {
    const { store } = await mount();
    toggle('sound', true);
    toggle('enabled', false);
    toggle('pack-edgy', true);
    await vi.waitFor(() =>
      expect(store.data[KEYS.settings]).toMatchObject({ enabled: false, packChoice: 'edgy', sound: true }),
    );
  });

  it('reflects saved settings on load', async () => {
    await mount({ [KEYS.settings]: { enabled: false, packChoice: 'edgy', sound: true } });
    expect($<HTMLInputElement>('enabled').checked).toBe(false);
    expect($<HTMLInputElement>('sound').checked).toBe(true);
    expect($<HTMLInputElement>('pack-edgy').checked).toBe(true);
  });
});

describe('options page: dodge history', () => {
  const ep = (over: Record<string, unknown> = {}) => ({
    at: 1_700_000_000_000,
    kind: 'pre',
    outcome: 'cleared',
    reloads: 2,
    durationMs: 16_000,
    adSeconds: 15,
    resumeDeltaSec: null,
    ...over,
  });
  const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#history-list li')];

  it('shows a friendly empty state', async () => {
    await mount();
    expect($('history-empty').hidden).toBe(false);
    expect($('history-filled').hidden).toBe(true); // no empty table, no button that clears nothing
    for (const id of ['history-list', 'export-history', 'clear-history']) expect($('history-filled').contains($(id))).toBe(true);
    expect(rows()).toHaveLength(0);
    expect($('hist-episodes').textContent).toBe('0');
    expect($('history-empty').textContent).toBe('Nothing yet. The first ad it deals with will show up here.');
  });

  it('summarises the log and lists the newest 10, newest first', async () => {
    const log = Array.from({ length: 30 }, (_, i) =>
      ep({ at: 1_700_000_000_000 + i * 1000, outcome: i % 3 === 0 ? 'timed-out' : 'cleared', reloads: i + 1 }),
    );
    await mount({ [KEYS.history]: log });
    expect($('history-empty').hidden).toBe(true);
    expect($('hist-episodes').textContent).toBe('30');
    expect(rows()).toHaveLength(10);
    expect(rows()[0]?.textContent).toContain('Gone after 30 refreshes.'); // the newest has 30
    expect(rows()[9]?.textContent).toContain('Gone after 21 refreshes.');
    expect($('hist-main').textContent).toContain('It tried to dodge 30 and got rid of 20.');
  });

  it('describes each result in plain words, and leaves out what is not known', async () => {
    await mount({
      [KEYS.history]: [ep({ outcome: 'post-roll', kind: 'mid', reloads: 0, durationMs: null, adSeconds: null })],
    });
    expect([...(rows()[0]?.querySelectorAll('p') ?? [])].map((p) => p.textContent)).toEqual(['Left alone.', 'An ad at the end.']);
  });

  it('ignores corrupt entries in storage', async () => {
    await mount({ [KEYS.history]: [ep(), { nonsense: true }, null, 'x'] });
    expect($('hist-episodes').textContent).toBe('1');
  });

  it('exports a file, with the extension version and no personal data', async () => {
    const { downloads } = await mount({ [KEYS.history]: [ep(), ep({ outcome: 'gave-up' })] });
    click('export-history');
    expect(downloads).toHaveLength(1);
    expect(downloads[0]?.filename).toBe('nobody-asked-history.json');
    const parsed = JSON.parse(await readBlob(downloads[0]!.blob)) as { version: string; episodes: unknown[]; note: string };
    expect(parsed.version).toBe('9.9.9');
    expect(parsed.episodes).toHaveLength(2);
    expect(parsed.note).toContain('no video titles');
  });

  it('copies a pasteable summary', async () => {
    const { copiedText } = await mount({ [KEYS.history]: [ep(), ep({ outcome: 'timed-out' })] });
    click('copy-summary');
    await vi.waitFor(() => expect(copiedText).toHaveLength(1));
    expect(copiedText[0]).toContain('Nobody Asked 9.9.9');
    expect(copiedText[0]).toContain('It tried to dodge two and got rid of one, which is 50%.');
  });

  it('clears the history only after confirmation, and leaves the stats alone', async () => {
    const stats = { dodged: 14, refreshes: 22, secondsDodged: 200, longestFight: 7, gaveUp: 1, since: 5 };
    const declined = await mount({ [KEYS.history]: [ep()], [KEYS.stats]: stats }, { confirm: () => false });
    click('clear-history');
    expect(rows()).toHaveLength(1);
    expect(declined.store.data[KEYS.history]).toEqual([ep()]);

    const accepted = await mount({ [KEYS.history]: [ep()], [KEYS.stats]: stats }, { confirm: () => true });
    click('clear-history');
    await vi.waitFor(() => expect(rows()).toHaveLength(0));
    expect(accepted.store.data[KEYS.history]).toEqual([]);
    expect($('history-empty').hidden).toBe(false);
    expect($('stat-dodged').textContent).toBe('14'); // stats untouched
  });

  it('updates live when a YouTube tab logs a new episode', async () => {
    const { store } = await mount();
    expect(rows()).toHaveLength(0);
    await store.set({ [KEYS.history]: [ep()] });
    expect(rows()).toHaveLength(1);
    expect($('hist-episodes').textContent).toBe('1');
  });

  it('says plainly that no titles or links are stored', async () => {
    await mount();
    expect($('history').textContent).toContain('It never stores video titles, links or account details.');
  });
});

describe('options page: storage trouble and other tabs', () => {
  const failingStore = () => ({ ...memoryStore(), set: () => Promise.reject(new Error('quota exceeded')) });

  it('says so when saving a pack fails, and does not pretend it worked', async () => {
    await mount({}, { store: failingStore() });
    click('save-pack');
    await vi.waitFor(() => expect($('status').className).toContain('error'));
    expect($('status').textContent).toContain("That didn't save. Have another go");
    expect($('custom-note').textContent).toContain("You haven't saved one of your own yet");
    expect($<HTMLInputElement>('pack-mild').checked).toBe(true);
  });

  it('says so when a toggle fails to save', async () => {
    await mount({}, { store: failingStore() });
    toggle('sound', true);
    await vi.waitFor(() => expect($('status').className).toContain('error'));
    expect($<HTMLInputElement>('sound').checked).toBe(false); // shows what is really saved
  });

  it('follows settings and pack changes made from another options tab', async () => {
    const { store } = await mount();
    await store.set({ [KEYS.settings]: { enabled: false, packChoice: 'edgy', sound: true } });
    expect($<HTMLInputElement>('enabled').checked).toBe(false);
    expect($<HTMLInputElement>('sound').checked).toBe(true);
    expect($<HTMLInputElement>('pack-edgy').checked).toBe(true);
    await store.set({ [KEYS.customPack]: DEFAULT_PACK });
    expect($('custom-note').textContent).toContain(DEFAULT_PACK.name);
  });

  it('a later change here keeps what the other tab changed', async () => {
    const { store } = await mount();
    await store.set({ [KEYS.settings]: { enabled: false, packChoice: 'edgy', sound: false } });
    toggle('sound', true);
    await vi.waitFor(() =>
      expect(store.data[KEYS.settings]).toMatchObject({ enabled: false, packChoice: 'edgy', sound: true }),
    );
  });
});

describe('options page: custom pack', () => {
  it('starts the editor from the mild pack', async () => {
    await mount();
    expect($<HTMLTextAreaElement>('cleared').value).toBe(DEFAULT_PACK.cleared.join('\n'));
  });

  it('cannot choose your own pack until one has been saved', async () => {
    await mount();
    expect($<HTMLInputElement>('pack-custom').disabled).toBe(true);
    click('pack-custom');
    expect($<HTMLInputElement>('pack-custom').checked).toBe(false);
    click('save-pack');
    await vi.waitFor(() => expect($<HTMLInputElement>('pack-custom').disabled).toBe(false));
  });

  it('saves a valid pack, selects it, and stores only what the validator accepts', async () => {
    const { store } = await mount();
    type('pack-name', 'Gym bro');
    type('cleared', 'gone\nbye');
    click('save-pack');
    await vi.waitFor(() => expect(store.data[KEYS.customPack]).toBeDefined());
    const saved = parseCustomPack(store.data[KEYS.customPack]);
    expect(saved?.name).toBe('Gym bro');
    expect(saved?.cleared).toEqual(['gone', 'bye']);
    expect((store.data[KEYS.settings] as { packChoice: string }).packChoice).toBe('custom');
    expect($<HTMLInputElement>('pack-custom').checked).toBe(true);
    expect($('status').textContent).toContain('"Gym bro" is saved');
  });

  it('refuses to save an invalid pack and says why', async () => {
    const { store } = await mount();
    type('cleared', '   \n  ');
    click('save-pack');
    expect(store.data[KEYS.customPack]).toBeUndefined();
    expect($('status').className).toContain('error');
    expect($('status').textContent).toContain('When the ad is gone');
  });

  it('adds and removes tiers', async () => {
    await mount();
    const before = document.querySelectorAll('.tier').length;
    click('add-tier');
    expect(document.querySelectorAll('.tier').length).toBe(before + 1);
    click(`remove-tier-${before}`);
    expect(document.querySelectorAll('.tier').length).toBe(before);
  });

  it('exports the current pack as JSON, and refuses when it is invalid', async () => {
    const { downloads } = await mount();
    type('pack-name', 'Exported');
    click('export-pack');
    expect(downloads).toHaveLength(1);
    expect(downloads[0]?.filename).toBe('nobody-asked-pack.json');
    const exported = JSON.parse(await readBlob(downloads[0]!.blob)) as { name: string; spotted: unknown[] };
    expect(exported.name).toBe('Exported');
    expect(exported.spotted.length).toBeGreaterThan(0);

    type('gaveUp', '');
    click('export-pack');
    expect(downloads).toHaveLength(1);
    expect($('status').className).toContain('error');
  });

  const chooseFile = (): void => {
    const input = $<HTMLInputElement>('import-file');
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['x'], 'pack.json')],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  it('imports a valid pack into the editor without saving it yet', async () => {
    const pack = {
      name: 'Imported',
      spotted: [{ from: 0, lines: ['hey'] }],
      checking: ['hm'],
      cleared: ['yes'],
      gaveUp: ['no'],
    };
    const { store } = await mount({}, { readFile: () => Promise.resolve(JSON.stringify(pack)) });
    chooseFile();
    await vi.waitFor(() => expect($('status').textContent).toContain('"Imported" is in the editor.'));
    expect($<HTMLInputElement>('pack-name').value).toBe('Imported');
    expect($<HTMLTextAreaElement>('cleared').value).toBe('yes');
    expect(store.data[KEYS.customPack]).toBeUndefined();
  });

  it('rejects a bad import with a clear message and leaves the editor alone', async () => {
    await mount({}, { readFile: () => Promise.resolve('{"name":"x"}') });
    const before = $<HTMLTextAreaElement>('cleared').value;
    chooseFile();
    await vi.waitFor(() => expect($('status').textContent).toContain("That didn't import."));
    expect($('status').className).toContain('error');
    expect($<HTMLTextAreaElement>('cleared').value).toBe(before);
  });

  it('rejects text that is not JSON', async () => {
    await mount({}, { readFile: () => Promise.resolve('not json at all') });
    chooseFile();
    await vi.waitFor(() => expect($('status').textContent).toContain("That didn't import."));
  });

  it('shows imported markup as text, never as elements', async () => {
    const pack = {
      name: '<b>x</b>',
      spotted: [{ from: 0, lines: ['<img src=x onerror=alert(1)>'] }],
      checking: ['a'],
      cleared: ['b'],
      gaveUp: ['c'],
    };
    await mount({}, { readFile: () => Promise.resolve(JSON.stringify(pack)) });
    chooseFile();
    await vi.waitFor(() => expect($('status').textContent).toContain('is in the editor'));
    expect(document.querySelector('img')).toBeNull();
    expect([...document.querySelectorAll('#app b')].some((b) => b.textContent === 'x')).toBe(false);
    expect($('status').textContent).toContain('<b>x</b>');
  });
});

describe('options page: stats', () => {
  const stats = { dodged: 14, refreshes: 22, secondsDodged: 200, longestFight: 7, gaveUp: 1, since: 5 };

  it('with no ads yet, says what will appear instead of offering a card of zeros', async () => {
    const { store } = await mount();
    expect($('stats-empty').hidden).toBe(false);
    expect($('stats-filled').hidden).toBe(true);
    for (const id of ['copy-card', 'post-x', 'reset-stats', 'stat-dodged']) expect($('stats-filled').contains($(id))).toBe(true);
    await store.set({ [KEYS.stats]: stats });
    expect($('stats-empty').hidden).toBe(true);
    expect($('stats-filled').hidden).toBe(false);
  });

  it('still shows the numbers when every ad beat us', async () => {
    await mount({ [KEYS.stats]: { ...stats, dodged: 0 } });
    expect($('stats-filled').hidden).toBe(false);
  });

  it('shows stats and draws the card', async () => {
    const { drawn } = await mount({ [KEYS.stats]: stats });
    expect($('stat-dodged').textContent).toBe('14');
    expect($('stat-time').textContent).toBe('3m 20s+');
    expect($('stat-refreshes').textContent).toBe('22');
    expect($('stat-longest').textContent).toBe('7 refreshes');
    expect($('stat-gaveup').textContent).toBe('1');
    expect(drawn).toEqual(expect.arrayContaining(['ads dodged', 'OWED TO ADVERTISERS'])); // the receipt is the default design
  });

  it('updates live when stats change elsewhere', async () => {
    const { store } = await mount();
    expect($('stat-dodged').textContent).toBe('0');
    await store.set({ [KEYS.stats]: stats });
    expect($('stat-dodged').textContent).toBe('14');
  });

  it('downloads the card as a PNG and copies it', async () => {
    const { downloads, copied } = await mount({ [KEYS.stats]: stats });
    click('download-card');
    await vi.waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0]?.filename).toBe('nobody-asked-stats.png');
    click('copy-card');
    await vi.waitFor(() => expect(copied).toHaveLength(1));
    expect($('status').textContent).toContain('copied');
  });

  it('reports a clipboard failure instead of staying silent', async () => {
    await mount({ [KEYS.stats]: stats }, { copyImage: () => Promise.reject(new Error('denied')) });
    click('copy-card');
    await vi.waitFor(() => expect($('status').className).toContain('error'));
  });

  it('resets only after confirmation', async () => {
    const declined = await mount({ [KEYS.stats]: stats }, { confirm: () => false });
    click('reset-stats');
    expect($('stat-dodged').textContent).toBe('14');
    expect(declined.store.data[KEYS.stats]).toEqual(stats);

    const accepted = await mount({ [KEYS.stats]: stats }, { confirm: () => true });
    click('reset-stats');
    await vi.waitFor(() => expect($('stat-dodged').textContent).toBe('0'));
    expect((accepted.store.data[KEYS.stats] as { dodged: number }).dodged).toBe(0);
  });

  it('also clears the remembered milestone, so the next ones are marked again', async () => {
    const { store } = await mount({ [KEYS.stats]: stats, [MILESTONE_KEY]: 50 }, { confirm: () => true });
    click('reset-stats');
    await vi.waitFor(() => expect(store.data[MILESTONE_KEY]).toBe(0));
  });
});

describe('options page: sharing, packs, limits and reporting', () => {
  const stats = { dodged: 14, refreshes: 22, secondsDodged: 200, longestFight: 7, gaveUp: 1, since: 5 };
  const pickRadio = (id: string): void => {
    const input = $<HTMLInputElement>(id);
    input.checked = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  it('switches the card design, saves it, and redraws', async () => {
    const { store, drawn } = await mount({ [KEYS.stats]: stats });
    expect(drawn).toContain('THANK YOU FOR NOT WATCHING');
    drawn.length = 0;
    pickRadio('card-classic');
    expect(drawn).toContain('ads dodged');
    drawn.length = 0;
    pickRadio('card-minimal');
    expect(drawn).toContain('Nobody Asked');
    await vi.waitFor(() => expect((store.data[KEYS.settings] as { cardStyle: string }).cardStyle).toBe('minimal'));
  });

  it('each post button copies the card, then opens only that site with the numbers', async () => {
    const { copied, opened } = await mount({ [KEYS.stats]: stats });
    expect(opened).toEqual([]); // nothing opens by itself
    for (const id of ['post-x', 'post-linkedin', 'post-reddit']) click(id);
    await vi.waitFor(() => expect(opened).toHaveLength(3));
    expect(copied).toHaveLength(3);
    expect(opened[0]).toMatch(/^https:\/\/x\.com\/intent\/post\?text=/);
    expect(opened[1]).toMatch(/^https:\/\/www\.linkedin\.com\//);
    expect(opened[2]).toMatch(/^https:\/\/www\.reddit\.com\/submit\?title=/);
    for (const url of opened) expect(decodeURIComponent(url)).toContain("I've dodged 14 YouTube ads. Nobody asked.");
  });

  it('still opens the post, and says what to do, if the clipboard refuses', async () => {
    const { opened } = await mount({ [KEYS.stats]: stats }, { copyImage: () => Promise.reject(new Error('denied')) });
    click('post-x');
    await vi.waitFor(() => expect($('status').textContent).toContain('Download it and attach it.'));
    expect(opened).toHaveLength(1); // the post still opens, so the text is not lost
  });

  it('copies just the text', async () => {
    const { copiedText } = await mount({ [KEYS.stats]: stats });
    click('copy-share-text');
    await vi.waitFor(() => expect(copiedText).toEqual(["I've dodged 14 YouTube ads. Nobody asked."]));
  });

  // the log showed packs being changed here without the user noticing
  it('says so when the roast pack changes, and marks the one in use', async () => {
    await mount();
    pickRadio('pack-hinglish');
    expect($('status').textContent).toBe('Desi Hinglish it is.');
    pickRadio('pack-american');
    expect($('status').textContent).toBe('All-American it is.');
    for (const card of document.querySelectorAll('.pack-card')) expect(card.querySelector('.in-use')?.textContent).toBe('In use');
  });

  it('shows a sample line on every pack card and lets you choose a built-in pack', async () => {
    const { store } = await mount();
    const samples = [...document.querySelectorAll('.pack-card .sample')].map((n) => n.textContent);
    expect(samples).toHaveLength(7); // six built in, plus your own
    expect(samples.every((s) => (s ?? '') !== '')).toBe(true);
    expect(samples.at(-1)).toBe('Not saved yet');
    pickRadio('pack-corporate');
    await vi.waitFor(() => expect((store.data[KEYS.settings] as { packChoice: string }).packChoice).toBe('corporate'));
  });

  it('previews a line from the pack being edited, as plain text', async () => {
    await mount();
    const first = document.querySelector<HTMLTextAreaElement>('#tiers textarea')!;
    first.value = '<i>only line</i>';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    for (const area of [...document.querySelectorAll<HTMLTextAreaElement>('#tiers textarea')].slice(1)) {
      area.value = '';
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }
    click('preview-line');
    expect($('preview').textContent).toBe('<i>only line</i>');
    expect($('preview').querySelector('i')).toBeNull();
  });

  it('saves the reload limit', async () => {
    const { store } = await mount();
    const select = $<HTMLSelectElement>('max-reloads');
    expect(select.value).toBe('40');
    select.value = '10';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect((store.data[KEYS.settings] as { maxReloads: number }).maxReloads).toBe(10));
  });

  it('"report a problem" copies counts and settings, and nothing about what was watched', async () => {
    const episode = { at: 1_700_000_000_000, kind: 'mid', outcome: 'timed-out', reloads: 2, durationMs: 31_000, adSeconds: 15, resumeDeltaSec: null, videoId: 'SECRETvideo' };
    const { copiedText } = await mount({ [KEYS.history]: [episode] });
    click('report-problem');
    await vi.waitFor(() => expect(copiedText).toHaveLength(1));
    expect(copiedText[0]).toContain('This is Nobody Asked 9.9.9 in TestBrowser/1.0.');
    expect(copiedText[0]).toContain('gives up after 40 refreshes');
    expect(copiedText[0]).toContain("During the video, the video didn't come back, after two refreshes. That took 31 seconds. The ad was 15 seconds long.");
    expect(copiedText[0]).not.toContain('SECRETvideo');
  });
});

describe('options page: choosing what goes on the card', () => {
  const stats = { dodged: 14, refreshes: 22, secondsDodged: 200, longestFight: 7, gaveUp: 1, since: 5 };
  const flip = (id: string, checked: boolean): void => toggle(id, checked);
  const choose = (value: string): void => {
    const select = $<HTMLSelectElement>('card-roast');
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const saved = (store: { data: Record<string, unknown> }) => store.data[KEYS.settings] as Record<string, unknown>;

  it('starts with the figures on, no date and no roast', async () => {
    await mount({ [KEYS.stats]: stats });
    expect($<HTMLInputElement>('card-date').checked).toBe(false);
    for (const id of ['card-ad-time', 'card-refreshes', 'card-longest']) expect($<HTMLInputElement>(id).checked).toBe(true);
    expect($<HTMLSelectElement>('card-roast').value).toBe('');
    expect($<HTMLInputElement>('roast-on-card').disabled).toBe(true); // nothing picked yet
  });

  it('adds the date, drops a figure, redraws and remembers', async () => {
    const { store, drawn } = await mount({ [KEYS.stats]: stats });
    drawn.length = 0;
    flip('card-date', true);
    expect(drawn).not.toContain('OFFICIAL RECEIPT'); // the date takes its place
    expect(drawn.join(' ')).toMatch(/NOBODY ASKED \d{1,2} [A-Z]{3,4} \d{4} /);
    drawn.length = 0;
    flip('card-longest', false);
    expect(drawn).not.toContain('Longest argument');
    await vi.waitFor(() => expect(saved(store)).toMatchObject({ cardDate: true, cardLongest: false }));
  });

  it('puts a roast from your pack on the card, in the text, or both', async () => {
    const { drawn, copiedText, store } = await mount({ [KEYS.stats]: stats });
    const line = DEFAULT_PACK.cleared[0]!;
    drawn.length = 0;
    choose(line);
    expect(drawn.join(' ')).toContain(line);
    click('copy-share-text');
    await vi.waitFor(() => expect(copiedText.at(-1)).toContain(line));

    flip('roast-in-text', false);
    click('copy-share-text');
    await vi.waitFor(() => expect(copiedText.at(-1)).not.toContain(line));

    drawn.length = 0;
    flip('roast-on-card', false);
    expect(drawn.join(' ')).not.toContain(line);
    await vi.waitFor(() => expect(saved(store)).toMatchObject({ cardRoast: line, roastOnCard: false, roastInText: false }));
  });

  it('offers the lines of the pack in use, and keeps the one already chosen if the pack changes', async () => {
    const { store } = await mount({ [KEYS.stats]: stats });
    const values = (): string[] => [...$<HTMLSelectElement>('card-roast').options].map((o) => o.value);
    const line = DEFAULT_PACK.cleared[0]!;
    choose(line);
    await store.set({ [KEYS.settings]: { ...saved(store), packChoice: 'british' } });
    expect(values()).toContain(BRITISH_PACK.cleared[0]!);
    expect($<HTMLSelectElement>('card-roast').value).toBe(line);
  });
});

describe('options page: messages do not get stuck', () => {
  const stats = { dodged: 3, refreshes: 4, secondsDodged: 30, longestFight: 2, gaveUp: 0, since: 5 };
  const closeButton = (): HTMLButtonElement | null => document.querySelector('.status-close');

  it('a confirmation goes away by itself after a few seconds', async () => {
    await mount({ [KEYS.stats]: stats });
    vi.useFakeTimers();
    try {
      click('copy-card');
      await vi.advanceTimersByTimeAsync(10);
      expect($('status').textContent).toBe("The card's copied.");
      await vi.advanceTimersByTimeAsync(STATUS_MS.ok);
      expect($('status').textContent).toBe('');
      expect(closeButton()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('can be closed straight away, and a new message gets its full time', async () => {
    await mount({ [KEYS.stats]: stats });
    vi.useFakeTimers();
    try {
      click('copy-card');
      await vi.advanceTimersByTimeAsync(10);
      closeButton()?.click();
      expect($('status').textContent).toBe('');

      click('copy-card');
      await vi.advanceTimersByTimeAsync(STATUS_MS.ok - 500);
      click('copy-share-text');
      await vi.advanceTimersByTimeAsync(1000); // the first message's time has passed
      expect($('status').textContent).toBe("Your text's copied.");
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a problem up longer than a confirmation', async () => {
    await mount({ [KEYS.stats]: stats }, { copyImage: () => Promise.reject(new Error('denied')) });
    vi.useFakeTimers();
    try {
      click('copy-card');
      await vi.advanceTimersByTimeAsync(STATUS_MS.ok + 500);
      expect($('status').className).toContain('error');
      await vi.advanceTimersByTimeAsync(STATUS_MS.error);
      expect($('status').textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('options page: opening on a page the popup asked for', () => {
  const open = (): string[] => [...document.querySelectorAll('.content > section:not([hidden])')].map((s) => s.id);
  beforeEach(() => window.history.replaceState(null, '', window.location.pathname));

  it('opens the page asked for, whether Settings is new or already open', async () => {
    await mount({ [KEYS.jump]: { section: 'stats', at: Date.now() } });
    expect(open()).toEqual(['stats']);
    const { store } = await mount();
    await store.set({ [KEYS.jump]: { section: 'history', at: Date.now() } });
    expect(open()).toEqual(['history']);
  });

  it('ignores an old or made-up request', async () => {
    await mount({ [KEYS.jump]: { section: 'stats', at: Date.now() - 60_000 } });
    expect(open()).toEqual(['overview']);
    const { store } = await mount();
    await store.set({ [KEYS.jump]: { section: 'status', at: Date.now() } });
    expect(open()).toEqual(['overview']);
  });
});

describe('options page: not throwing work away', () => {
  const cleared = (): HTMLTextAreaElement => $<HTMLTextAreaElement>('cleared');
  const statusText = (): string => $('status').textContent ?? '';

  it('asks before "Start from" replaces what was typed', async () => {
    const confirm = vi.fn(() => false);
    await mount({}, { confirm });
    type('cleared', 'my own words');
    click('start-mild');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(cleared().value).toBe('my own words');
  });

  it('does not ask when nothing was typed', async () => {
    const confirm = vi.fn(() => false);
    await mount({}, { confirm });
    click('start-edgy');
    click('start-mild');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks before an import replaces what was typed', async () => {
    const confirm = vi.fn(() => false);
    await mount({}, { confirm, readFile: () => Promise.resolve(JSON.stringify(BRITISH_PACK)) });
    type('cleared', 'my own words');
    const input = $<HTMLInputElement>('import-file');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'p.json')], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(cleared().value).toBe('my own words');
  });

  it('says what is wrong with a pack in the words on screen', async () => {
    await mount();
    type('cleared', '');
    click('save-pack');
    await vi.waitFor(() => expect(statusText()).toContain('"When the ad is gone" is empty. Give it at least one line.'));
  });

  it('calls a file that is not JSON "not a roast pack", not a parser error', async () => {
    await mount({}, { readFile: () => Promise.resolve('hello there') });
    const input = $<HTMLInputElement>('import-file');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'p.json')], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(statusText()).toContain("That didn't import. That file isn't a roast pack."));
  });
});

describe('options page: keeping your place', () => {
  const heading = (section: string): Element => $(section).querySelector('h2')!;

  it('stays on the stats section, with focus, after a reset', async () => {
    await mount({ [KEYS.stats]: { dodged: 3, refreshes: 5 } });
    const scrolled = vi.fn();
    $('stats').scrollIntoView = scrolled;
    $('reset-stats').focus();
    click('reset-stats');
    await vi.waitFor(() => expect(document.activeElement).toBe(heading('stats')));
    expect(scrolled).toHaveBeenCalled();
  });

  it('keeps focus on the history section after clearing it', async () => {
    await mount({ [KEYS.history]: [{ at: 1, kind: 'pre', outcome: 'cleared', reloads: 1 }] });
    click('clear-history');
    await vi.waitFor(() => expect(document.activeElement).toBe(heading('history')));
  });

  it('moves focus to "Add tier" when the focused tier is removed', async () => {
    await mount();
    click('add-tier');
    click('remove-tier-1');
    await vi.waitFor(() => expect(document.activeElement).toBe($('add-tier')));
  });

  it('gives focus back after a message is closed', async () => {
    await mount();
    document.querySelector<HTMLElement>('.side a[href="#roasts"]')?.click(); // its page has to be open
    $('start-mild').focus();
    click('start-mild');
    await vi.waitFor(() => expect($('status').querySelector('button')).not.toBeNull());
    const close = $('status').querySelector('button')!;
    close.focus();
    close.click();
    expect(document.activeElement).toBe($('start-mild'));
  });
});

describe('options page: sharing the picture itself', () => {
  const stats = { [KEYS.stats]: { dodged: 3, refreshes: 5 } };
  const statusText = (): string => $('status').textContent ?? '';

  it('has no "Share image" button where the computer cannot do it', async () => {
    await mount(stats);
    expect(document.getElementById('share-image')).toBeNull();
  });

  it('hands the card and the post text to the share window', async () => {
    const shareImage = vi.fn((_blob: Blob, _text: string) => Promise.resolve());
    await mount(stats, { shareImage });
    click('share-image');
    await vi.waitFor(() => expect(shareImage).toHaveBeenCalledTimes(1));
    expect(shareImage.mock.calls[0]?.[0].type).toBe('image/png');
    expect(shareImage.mock.calls[0]?.[1]).toContain("I've dodged three YouTube ads.");
  });

  it('says nothing when the user just closes the share window', async () => {
    const closed = Object.assign(new Error('cancelled'), { name: 'AbortError' });
    const shareImage = vi.fn(() => Promise.reject(closed));
    await mount(stats, { shareImage });
    click('share-image');
    await vi.waitFor(() => expect(shareImage).toHaveBeenCalled());
    await Promise.resolve();
    expect(statusText()).toBe('');
  });

  it('points at "Copy image" when the share window will not open', async () => {
    await mount(stats, { shareImage: () => Promise.reject(new Error('NotAllowedError')) });
    click('share-image');
    await vi.waitFor(() => expect(statusText()).toContain('Use Copy image instead.'));
  });
});

describe('options page: words that match across screens and tell you what to do', () => {
  it('names the figures in the words used elsewhere', async () => {
    await mount({ [KEYS.stats]: { dodged: 2, refreshes: 4, longestFight: 3 } });
    // the figures themselves; the card's own box (0.15.4) is named after the line it switches
    const stats = $('stats-filled').querySelector('.ledger')?.textContent ?? '';
    expect(stats).toContain('Longest argument3 refreshes');
    expect(stats).toContain('Times it gave up'); // the words Settings and the cover use; the share card keeps "surrendered"
    expect(stats).not.toContain('surrendered');
  });

  it('says a failed save can be retried, without the browser\'s own error text', async () => {
    const { store } = await mount();
    store.set = () => Promise.reject(new Error('QUOTA_BYTES quota exceeded'));
    toggle('sound', true);
    await vi.waitFor(() => expect($('status').textContent).toContain("That didn't save. Have another go, and if it still won't, close this page and open it again."));
    expect($('status').textContent).not.toContain('QUOTA');
  });

  it('says that sharing can open the computer\'s share window too', async () => {
    await mount();
    expect($('about').textContent).toContain("or your computer's share window");
  });
});

describe('options page: the two ways of dealing with an ad', () => {
  const radio = (id: string): HTMLInputElement => $<HTMLInputElement>(id);

  it('offers both, with refreshing as the default', async () => {
    await mount();
    expect(radio('mode-refresh').checked).toBe(true);
    expect(radio('mode-cover').checked).toBe(false);
    expect($('overview').textContent).toContain('Mute and cover');
    expect($<HTMLSelectElement>('max-reloads').disabled).toBe(false);
  });

  it('saves the choice, and greys out the refresh limit, which then does nothing', async () => {
    const { store } = await mount();
    toggle('mode-cover', true);
    await vi.waitFor(() => expect(store.data[KEYS.settings]).toMatchObject({ mode: 'cover' }));
    expect($<HTMLSelectElement>('max-reloads').disabled).toBe(true);
    toggle('mode-refresh', true);
    await vi.waitFor(() => expect(store.data[KEYS.settings]).toMatchObject({ mode: 'refresh' }));
    expect($<HTMLSelectElement>('max-reloads').disabled).toBe(false);
  });

  it('follows a change made elsewhere', async () => {
    const { store } = await mount();
    await store.set({ [KEYS.settings]: { enabled: true, mode: 'cover' } });
    expect(radio('mode-cover').checked).toBe(true);
    expect($<HTMLSelectElement>('max-reloads').disabled).toBe(true);
  });

  it('keeps covered ads out of "ads dodged", on a line of their own', async () => {
    await mount({ [KEYS.stats]: { dodged: 2, refreshes: 3, longestFight: 2, covered: 5 } });
    expect($('stat-dodged').textContent).toBe('2');
    expect($('stat-covered').textContent).toBe('5');
    expect($('stat-covered-row').hidden).toBe(false);
    expect($('stat-covered-row').textContent).toContain('not dodged');
  });

  it('shows no covered line to someone who has never used that mode', async () => {
    await mount({ [KEYS.stats]: { dodged: 2, refreshes: 3, longestFight: 2 } });
    expect($('stat-covered-row').hidden).toBe(true);
  });

  it('lists a covered ad in the history as covered, and leaves it out of the dodge rate', async () => {
    const at = 1_700_000_000_000;
    await mount({
      [KEYS.history]: [
        { at, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 9000, adSeconds: 15, resumeDeltaSec: null },
        { at, kind: 'mid', outcome: 'covered', reloads: 0, durationMs: 15_000, adSeconds: 15, resumeDeltaSec: null },
        { at, kind: 'mid', outcome: 'uncovered', reloads: 0, durationMs: null, adSeconds: 15, resumeDeltaSec: null },
      ],
    });
    expect($('history-list').textContent).toContain('Muted and covered until it was over.');
    expect($('history-list').textContent).toContain('Covered, then you let it play.');
    expect($('hist-main').textContent).toBe("It tried to dodge one of them, and that one's gone. That took 9 seconds.");
  });

  it('is truthful in About for both modes, and about typing', async () => {
    await mount();
    const about = $('about').textContent ?? '';
    expect(about).toContain('Those count as covered, not dodged.');
    expect(about).toContain('never kept or sent');
    expect(about).toContain("doesn't refresh while you're typing");
    expect(about).toContain('never uses your microphone or camera'); // and privacy.test.ts holds the code to it
    expect($('overview').textContent).not.toContain('Mute, refresh and resume.');
  });

  it('puts the mode in the problem report', async () => {
    const { copiedText } = await mount({ [KEYS.settings]: { mode: 'cover' } });
    click('report-problem');
    await vi.waitFor(() => expect(copiedText).toHaveLength(1));
    expect(copiedText[0]).toContain('set to "Mute and cover"');
  });

  it('offers what to do in full screen, staying in it by default, and saves the choice', async () => {
    const { store, copiedText } = await mount();
    expect(radio('fs-cover').checked).toBe(true);
    expect($('overview').textContent).toContain('In full screen');
    expect($('overview').textContent).toContain('you can still press Skip');
    toggle('fs-refresh', true);
    await vi.waitFor(() => expect(store.data[KEYS.settings]).toMatchObject({ inFullScreen: 'refresh' }));
    click('report-problem');
    await vi.waitFor(() => expect(copiedText).toHaveLength(1));
    expect(copiedText[0]).toContain("In full screen it's set to refresh anyway.");
  });

  it('greys the full screen choice out in "Mute and cover", which never refreshes anyway', async () => {
    const { store } = await mount();
    expect(radio('fs-cover').disabled).toBe(false);
    toggle('mode-cover', true);
    expect(radio('fs-cover').disabled).toBe(true);
    expect(radio('fs-refresh').disabled).toBe(true);
    await store.set({ [KEYS.settings]: { enabled: true, mode: 'refresh', inFullScreen: 'refresh' } });
    expect(radio('fs-refresh').checked).toBe(true);
    expect(radio('fs-refresh').disabled).toBe(false);
  });
});

// The owner, 27 December 2026: a switch says what it is for, and people find their own way from there. And one switch, not two:
// ads there are never counted.
describe('options page: working in private windows at all', () => {
  const EDGE = 'Mozilla/5.0 (Windows NT 10.0) Chrome/159.0 Safari/537.36 Edg/159.0';
  const incognito = (allowed: boolean | Promise<boolean>, opening: () => Promise<void> = () => Promise.resolve()) => ({ allowed: () => Promise.resolve(allowed), open: vi.fn(opening) });
  const row = (): HTMLElement => $('work-private').closest('.setting') as HTMLElement;
  const press = (): void => $('work-private').click();

  it('not allowed yet: the switch is off, and says what happens when it is pressed', async () => {
    await mount({}, { incognito: incognito(false) });
    expect($<HTMLInputElement>('work-private').checked).toBe(false);
    expect(row().querySelector('b')?.textContent).toBe('Work in Incognito');
    expect(row().textContent).toContain('Ads there play as normal');
    expect(row().textContent).toContain('"Allow in Incognito"');
    expect(row().textContent).toContain('this page will close');
    expect(row().textContent).toContain('refresh any YouTube tab you have open there'); // it is not in those yet
    expect(row().textContent).not.toContain('InPrivate');
    expect($('work-private').getAttribute('aria-label')).toBe('Work in Incognito');
  });
  it('allowed: the switch is on, and it says that nothing is counted there', async () => {
    await mount({}, { incognito: incognito(true) });
    expect($<HTMLInputElement>('work-private').checked).toBe(true);
    expect(row().textContent).not.toContain('play as normal');
    expect(row().textContent).toContain('Ads are dodged there too');
    expect(row().textContent).toContain('already open there');
    expect(row().textContent).toContain('never counted or logged');
    expect(document.querySelectorAll('#overview input[type="checkbox"]')).toHaveLength(3); // dodge ads, the chirp and this: one switch for private windows
  });
  it.each([true, false])('pressed, it opens the page of the browser and stays as it is (%s): only the browser can change it', async (allowed) => {
    const deps = incognito(allowed);
    const { store } = await mount({}, { incognito: deps });
    const heard: string[] = [];
    for (const type of ['input', 'change']) $('work-private').addEventListener(type, () => heard.push(type));
    press();
    expect(heard).toEqual([]); // nothing that would tell a screen reader it had moved
    expect(deps.open).toHaveBeenCalledTimes(1);
    expect($<HTMLInputElement>('work-private').checked).toBe(allowed);
    expect(store.data[KEYS.settings]).toBeUndefined(); // it is no setting of ours
  });
  it('a browser that will not open that page: it says where to go', async () => {
    await mount({}, { incognito: incognito(false, () => Promise.reject(new Error('no'))) });
    press();
    await vi.waitFor(() => expect($('status').textContent).toContain('chrome://extensions'));
  });
  it('in Edge it uses the words that are on the page in Edge', async () => {
    await mount({}, { incognito: incognito(true), browser: EDGE });
    expect($('overview').textContent).toContain('Work in InPrivate');
    expect($('overview').textContent).not.toContain('Incognito');
    await mount({}, { incognito: incognito(false, () => Promise.reject(new Error('no'))), browser: EDGE });
    expect(row().textContent).toContain('"Allow in InPrivate"');
    press();
    await vi.waitFor(() => expect($('status').textContent).toContain('"Allow in InPrivate"'));
    expect(document.body.textContent).not.toContain('Incognito');
  });
  it('a browser that fails to answer: it does not guess', async () => {
    await mount({}, { incognito: { allowed: () => Promise.reject(new Error('no')), open: vi.fn() } });
    expect(row().textContent).not.toContain('play as normal');
    expect(row().textContent).not.toContain('are dodged there');
    expect(row().textContent).toContain('Only your browser can change this');
  });
  it('a slow answer is still used, and none at all does not keep the page blank', async () => {
    let answer: (yes: boolean) => void = () => {};
    const began = performance.now();
    await mount({}, { incognito: { allowed: () => new Promise((r) => (answer = r)), open: vi.fn() } });
    expect(performance.now() - began).toBeLessThan(1500);
    expect(row().textContent).not.toContain('play as normal');
    expect($<HTMLInputElement>('work-private').checked).toBe(false);
    answer(true);
    await vi.waitFor(() => expect($<HTMLInputElement>('work-private').checked).toBe(true));
  });
  it('Firefox has its own row, with no switch', async () => {
    await mount();
    expect(document.getElementById('work-private')).toBeNull();
    expect($('overview').textContent).toContain("Firefox doesn't let add-ons keep anything from private windows");
  });
});

describe('options page: the wait before refreshing', () => {
  it('is set to wait long enough to read the roast, and saves a fixed choice', async () => {
    const { store } = await mount();
    const select = $<HTMLSelectElement>('refresh-wait');
    expect(select.value).toBe('read');
    expect(select.selectedOptions[0]?.textContent).toBe('Long enough to read the roast');
    expect([...select.options].map((o) => o.value)).not.toContain('test');
    select.value = '1000';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(store.data[KEYS.settings]).toMatchObject({ refreshWait: 1000 }));
    await store.set({ [KEYS.settings]: { enabled: true, mode: 'cover' } });
    await vi.waitFor(() => expect(select.disabled).toBe(true)); // nothing is refreshed there
  });
});

describe('options page: found by the audit', () => {
  const statusText = (): string => $('status').textContent ?? '';
  const importFile = (): void => {
    const input = $<HTMLInputElement>('import-file');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'p.json')], configurable: true });
    input.dispatchEvent(new Event('change'));
  };
  const leave = (): Event => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event;
  };

  it('opens the welcome tour in a new tab, so the editor is never left behind and restored out of step', async () => {
    await mount();
    expect($('replay-tour').getAttribute('target')).toBe('_blank');
  });

  it('asks the browser not to refill the editor boxes on Back, since the page would not know', async () => {
    await mount();
    click('add-tier');
    const boxes = [...$('editor').querySelectorAll('input[type="text"], input[type="number"], textarea')];
    expect(boxes.length).toBeGreaterThan(5);
    for (const box of boxes) expect(box.getAttribute('autocomplete')).toBe('off');
  });

  it('warns before leaving only while the editor holds unsaved words', async () => {
    await mount();
    expect(leave().defaultPrevented).toBe(false);
    type('cleared', 'my own words');
    expect(leave().defaultPrevented).toBe(true);
    click('save-pack');
    await vi.waitFor(() => expect(statusText()).toContain('is saved'));
    expect(leave().defaultPrevented).toBe(false);
  });

  it('says so when a saved pack cannot be read, and does not overwrite it without a yes', async () => {
    const old = { name: 'From an older version', spotted: 'not tiers any more', cleared: ['x'] };
    const confirm = vi.fn(() => false);
    const { store } = await mount({ [KEYS.customPack]: old }, { confirm });
    expect($('custom-note').textContent).toContain("can't read");
    click('save-pack');
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(store.data[KEYS.customPack]).toEqual(old);

    confirm.mockReturnValue(true);
    click('save-pack');
    await vi.waitFor(() => expect(parseCustomPack(store.data[KEYS.customPack])).not.toBeNull());
    expect($('custom-note').textContent).not.toContain("can't read");
    click('save-pack'); // now an ordinary save: no question
    await vi.waitFor(() => expect(statusText()).toContain('is saved'));
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('does not ask that question when there is simply no saved pack', async () => {
    const confirm = vi.fn(() => false);
    const { store } = await mount({}, { confirm });
    click('save-pack');
    await vi.waitFor(() => expect(store.data[KEYS.customPack]).toBeDefined());
    expect(confirm).not.toHaveBeenCalled();
  });

  it('calls a failed copy a failed copy, not a failed save', async () => {
    await mount({ [KEYS.history]: [{ at: 1_700_000_000_000, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 9000, adSeconds: 15, resumeDeltaSec: null }], [KEYS.stats]: { dodged: 1, refreshes: 1 } }, { copyText: () => Promise.reject(new Error('NotAllowedError')) });
    for (const id of ['report-problem', 'copy-summary', 'copy-share-text']) {
      click(id);
      await vi.waitFor(() => expect(statusText()).toContain("That didn't copy."));
      expect(statusText()).not.toContain("didn't save");
      expect(statusText()).not.toContain('reload the extension');
      $('status').querySelector('button')?.click();
    }
  });

  it('says a history export is a history export, not a roast pack', async () => {
    const exported = JSON.stringify({ app: 'Nobody Asked', format: 1, summary: {}, episodes: [] });
    await mount({}, { readFile: () => Promise.resolve(exported) });
    importFile();
    await vi.waitFor(() => expect(statusText()).toContain("That didn't import. That file is a history export, not a roast pack."));
  });

  it('gives each "Remove group" button its own name', async () => {
    await mount();
    const names = [...document.querySelectorAll('.tier button')].map((b) => b.getAttribute('aria-label'));
    expect(names.length).toBeGreaterThan(1);
    expect(names[0]).toBe('Remove group 1');
    expect(new Set(names).size).toBe(names.length);
  });

  it('stops at twelve tiers, the most a pack may have', async () => {
    await mount();
    for (let i = 0; i < 20; i++) click('add-tier');
    expect(document.querySelectorAll('.tier')).toHaveLength(12);
    expect($<HTMLButtonElement>('add-tier').disabled).toBe(true);
    click('remove-tier-11');
    expect($<HTMLButtonElement>('add-tier').disabled).toBe(false);
  });

  it('takes you to the box that is wrong, and marks it until it is edited', async () => {
    await mount();
    type('cleared', '');
    click('save-pack');
    await vi.waitFor(() => expect(document.activeElement).toBe($('cleared')));
    expect($('cleared').getAttribute('aria-invalid')).toBe('true');
    type('cleared', 'gone');
    expect($('cleared').hasAttribute('aria-invalid')).toBe(false);

    type('pack-name', '');
    click('save-pack');
    await vi.waitFor(() => expect(document.activeElement).toBe($('pack-name')));

    type('pack-name', 'ok');
    const from = document.querySelectorAll<HTMLInputElement>('.tier input.from')[1]!;
    from.value = 'x';
    from.dispatchEvent(new Event('input', { bubbles: true }));
    click('save-pack');
    await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelectorAll('.tier input.from')[1]));
  });

  it('tells screen readers the card is a picture', async () => {
    await mount({ [KEYS.stats]: { dodged: 1, refreshes: 1 } });
    expect(document.querySelector('canvas')?.getAttribute('role')).toBe('img');
  });
});

describe('options page: plain wording', () => {
  it('labels and help say plainly what they do', async () => {
    await mount({ [KEYS.history]: [{ at: Date.now() - 1000, kind: 'pre', outcome: 'timed-out', reloads: 1, durationMs: 31000, adSeconds: null, resumeDeltaSec: null }] });
    const all = document.body.textContent ?? '';
    expect(all).toContain('40 refreshes (keep fighting)');
    expect($('replay-tour').getAttribute('aria-label')).toBe('Open the welcome page again');
    expect(all).toContain("The video didn't come back after one refresh.");
    expect(all).toContain("It tried to dodge it, and it didn't work.");
    expect(all).toContain('never counted or logged');
    expect(all).not.toMatch(/\breload(s|ed|ing)? the page\b/i);
  });

  it('with no roast line chosen, the two roast boxes show unticked as well as disabled', async () => {
    await mount({ [KEYS.settings]: { enabled: true, cardRoast: '', roastOnCard: true, roastInText: true } });
    for (const id of ['roast-on-card', 'roast-in-text']) {
      const box = $<HTMLInputElement>(id);
      expect(box.disabled).toBe(true);
      expect(box.checked).toBe(false);
    }
  });
});

describe('options page: the same ad back', () => {
  it('says so in the history table', async () => {
    const at = Date.now() - 60_000;
    await mount({ [KEYS.history]: [
      { at, kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: 5000, adSeconds: 15, resumeDeltaSec: null },
      { at: at + 9000, kind: 'pre', outcome: 'cleared', reloads: 2, durationMs: 6000, adSeconds: 15, resumeDeltaSec: null, again: true },
    ] });
    expect(document.body.textContent ?? '').toContain('The same ad came back. Gone after two refreshes.');
  });
});

describe('options page: figures and choices explain themselves (five reviews, 2026-12-24)', () => {
  const measured = { dodged: 2, refreshes: 3, secondsDodged: 40, longestFight: 2, gaveUp: 0, covered: 0, since: 1_700_000_000_000 };
  it('says what the "+" means, only while there is one', async () => {
    await mount({ [KEYS.stats]: measured });
    expect($('stat-time').textContent).toMatch(/\+$/);
    expect($('time-hint').hidden).toBe(false);
    expect($('time-hint').textContent).toContain('"+" means at least');
    await mount({ [KEYS.stats]: { ...measured, secondsDodged: 0 } });
    expect($('stat-time').textContent).not.toContain('+');
    expect($('time-hint').hidden).toBe(true);
  });
  it('says what the times in the history measure', async () => {
    await mount();
    expect($('history-filled').textContent).toContain('The clock starts when it spots the ad and stops when your video is back.');
  });
  it('every choice that is switched off in "Mute and cover" says when it applies', async () => {
    await mount({ [KEYS.settings]: { mode: 'cover' } });
    const off = [...document.querySelectorAll('.setting')].filter((row) => row.querySelector('input:disabled, select:disabled') !== null);
    expect(off).toHaveLength(3);
    // said once above the three of them since 26 December 2026 (tests/cards-and-dark.test.ts)
    for (const row of off) expect(row.closest('.panel')?.previousElementSibling?.textContent).toBe('These only matter if you chose Refresh.');
  });
});
