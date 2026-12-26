// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOST_ID } from '../src/content/overlay';
import { DEFAULT_PACK } from '../src/core/roasts';
import { KEYS, memoryStore } from '../src/core/storage';
import { DEMO_STEP_MS, mountWelcome, type WelcomeDeps } from '../src/welcome/page';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`#${id} not found`);
  return node as T;
};
const overlayRoot = (): ShadowRoot => {
  const root = document.getElementById(HOST_ID)?.shadowRoot;
  if (!root) throw new Error('overlay not mounted');
  return root;
};
const line = (): string => overlayRoot().querySelector('.line')?.textContent ?? '';
const meta = (): string => overlayRoot().querySelector('.meta')?.textContent ?? '';

async function mount(initial: Record<string, unknown> = {}, over: Partial<WelcomeDeps> = {}) {
  document.body.innerHTML = '<main id="app"></main>';
  const deps = { store: memoryStore(initial), openOptions: vi.fn(), closeTab: vi.fn(), ...over };
  await mountWelcome(document, deps);
  return deps;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('welcome page: content', () => {
  it('tells the user it is on and what to look for', async () => {
    await mount();
    expect(document.querySelector('h1')?.textContent).toBe("It's already on.");
    expect($('ready').textContent).toContain('You just watch your video.');
    expect($('ready').textContent).toContain('already on');
    expect($('good-to-know').textContent).toContain('ON');
    expect($('how').querySelectorAll('.steps li')).toHaveLength(3);
  });

  it('is honest about speed and about ads being sparse', async () => {
    await mount();
    const text = $('good-to-know').textContent ?? '';
    expect(text).toContain('Not every video has an ad');
    expect(text).toContain('It spares you the ad, not the wait');
    expect(text).toContain('it never phones home');
  });

  it('opens settings and closes the tab on request', async () => {
    const deps = await mount();
    $('open-options').click();
    $('close-tab').click();
    expect(deps.openOptions).toHaveBeenCalledTimes(1);
    expect(deps.closeTab).toHaveBeenCalledTimes(1);
  });

  it('works without chrome.storage (store is null)', async () => {
    await mount({}, { store: null });
    expect($('demo').textContent).toBe('Play the demo');
  });
});

describe('welcome page: the demo', () => {
  it('shows the real overlay covering the pretend ad, then checks, then dodges', async () => {
    await mount();
    $('demo').click();
    expect(line()).not.toBe('');
    expect(meta()).toBe("It'll refresh in a moment.");
    expect(overlayRoot().querySelector('.wrap')?.className).toContain('cover');
    expect($('demo').getAttribute('aria-disabled')).toBe('true');

    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect(meta()).toBe("That's one refresh. Let's see if it worked.");

    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect(meta()).toBe('Gone in 16 seconds, after one refresh.');
    expect(overlayRoot().querySelector('.wrap')?.className).toContain('toast');
  });

  it('can be replayed once it finishes', async () => {
    await mount();
    $('demo').click();
    vi.advanceTimersByTime(DEMO_STEP_MS * 2 + 5000);
    const button = $('demo') as HTMLButtonElement;
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(button.textContent).toBe('Play the demo again');
    expect(overlayRoot().querySelector('.wrap')?.className).not.toMatch(/\bon\b/);

    button.click();
    expect(meta()).toBe("It'll refresh in a moment.");
  });

  it('puts the button beside the stage, where it stays while the demo runs (hiding it lost the keyboard its place)', async () => {
    await mount();
    const button = $('demo') as HTMLButtonElement;
    expect(button.parentElement?.className).toBe('demo-frame');
    expect(button.parentElement?.contains($('movie_player'))).toBe(true);
    button.click();
    expect(button.hidden).toBe(false);
    expect(button.textContent).toBe('Playing the demo');
    vi.advanceTimersByTime(DEMO_STEP_MS * 2 + 5000);
    expect(button.textContent).toBe('Play the demo again');
  });

  it('puts its button before the stage, so Tab goes on to the overlay\'s own button', async () => {
    await mount();
    expect($('demo').compareDocumentPosition($('movie_player')) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it('takes the pretend ad away once the pretend page has reloaded', async () => {
    await mount();
    const ad = (): HTMLElement => document.querySelector<HTMLElement>('.fake-ad')!;
    const video = (): HTMLElement => document.querySelector<HTMLElement>('.fake-video')!;
    $('demo').click();
    expect([ad().hidden, video().hidden]).toEqual([false, true]);
    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect([ad().hidden, video().hidden]).toEqual([true, false]);
    vi.advanceTimersByTime(DEMO_STEP_MS * 3);
    $('demo').click();
    expect([ad().hidden, video().hidden]).toEqual([false, true]);
  });

  it('ignores a second click while it is running', async () => {
    await mount();
    $('demo').click();
    $('demo').click();
    expect(document.querySelectorAll(`#${HOST_ID}`)).toHaveLength(1);
  });

  it('the overlay\'s own "let it play" button stops the demo and explains itself', async () => {
    await mount();
    $('demo').click();
    overlayRoot().querySelector('button')?.click();
    expect($('demo-note').textContent).toContain('Let this one play');
    vi.advanceTimersByTime(DEMO_STEP_MS * 5); // the stopped demo must not carry on
    expect(overlayRoot().querySelector('.wrap')?.className).not.toMatch(/\bon\b/);
  });

  it('uses the roast pack the user chose', async () => {
    const custom = {
      ...DEFAULT_PACK,
      name: 'Mine',
      spotted: [{ from: 0, lines: ['custom spotted line'] }],
      cleared: ['custom cleared line'],
      checking: ['custom checking line'],
    };
    await mount({ [KEYS.settings]: { enabled: true, packChoice: 'custom', sound: false }, [KEYS.customPack]: custom });
    $('demo').click();
    expect(line()).toBe('custom spotted line');
    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect(line()).toBe('custom checking line');
    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect(line()).toBe('custom cleared line');
  });

  it('shows pack text as plain text, never as markup', async () => {
    const evil = { ...DEFAULT_PACK, spotted: [{ from: 0, lines: ['<img src=x onerror=alert(1)>'] }] };
    await mount({ [KEYS.settings]: { enabled: true, packChoice: 'custom', sound: false }, [KEYS.customPack]: evil });
    $('demo').click();
    expect(line()).toBe('<img src=x onerror=alert(1)>');
    expect(overlayRoot().querySelector('img')).toBeNull();
  });
});

describe('welcome page: the other mode, and the switch', () => {
  it('does not claim to be on when the extension is switched off', async () => {
    await mount({ [KEYS.settings]: { enabled: false } });
    expect(document.querySelector('h1')?.textContent).toBe("It's switched off.");
    expect($('ready').textContent).not.toContain('already on');
    expect($('good-to-know').textContent).toContain('OFF');
    expect($('good-to-know').querySelector('.badge-on')).toBeNull();
  });

  it('mentions the mode that never reloads', async () => {
    await mount();
    expect($('no-refresh').textContent).toContain('Mute and cover');
  });

  it('in "mute and cover" mode the steps and the demo show a cover and no refresh', async () => {
    await mount({ [KEYS.settings]: { mode: 'cover' } });
    const steps = $('how').querySelector('.steps')?.textContent ?? '';
    expect(steps).not.toContain('reloads');
    expect(steps).toContain('ends by itself');
    $('demo').click();
    expect(meta()).toBe("It's muted and hidden until it's over.");
    await vi.advanceTimersByTimeAsync(DEMO_STEP_MS * 2 + 100);
    expect(overlayRoot().querySelector('.wrap')?.className).not.toContain('on');
    expect(meta()).not.toMatch(/refresh/i);
    expect($('demo').textContent).toBe('Play the demo again');
  });
});

describe('welcome page: for somebody new', () => {
  it('names the cover\'s button and says how to report a problem', async () => {
    await mount();
    const all = document.body.textContent ?? '';
    expect(all).toContain('"Let this one play" on the cover');
    expect(all).toContain('"Report a problem"');
    expect(all).not.toMatch(/\breload(s|ed)?\b/i);
  });
});
