// @vitest-environment jsdom
// 0.17.7: the video in the welcome page's demo is a picture, no longer a black box that looks like the ad (owner, 1 January 2027).
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOST_ID } from '../src/content/overlay';
import { KEYS, memoryStore } from '../src/core/storage';
import { DEMO_STEP_MS, mountWelcome } from '../src/welcome/page';

const css = readFileSync('src/welcome/welcome.css', 'utf8');
const video = (): HTMLElement => document.querySelector<HTMLElement>('.fake-video')!;
const caption = (): string => video().querySelector('span')?.textContent ?? '';
async function play(settings: Record<string, unknown> = {}): Promise<void> {
  document.body.innerHTML = '<main id="app"></main>';
  await mountWelcome(document, { store: memoryStore({ [KEYS.settings]: { enabled: true, ...settings } }), openOptions: vi.fn(), closeTab: vi.fn() });
  document.getElementById('demo')!.click();
}
const light = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('the video in the demo', () => {
  it('is a drawing that fills the player, in flat colours, and screen readers skip it', async () => {
    await play();
    const svg = video().querySelector('svg')!;
    expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg'); // made as an ordinary element, a browser draws nothing
    expect(svg.getAttribute('viewBox')).toBe('0 0 1280 800');
    expect(svg.getAttribute('preserveAspectRatio')).toBe('xMidYMax slice'); // fills any shape, and never loses the ground under the caption
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.children.length).toBeGreaterThan(4);
    for (const shape of svg.children) {
      expect(shape.namespaceURI).toBe('http://www.w3.org/2000/svg');
      expect(shape.getAttribute('fill')).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('only says that it is back once the ad is gone, not while the slip still asks', async () => {
    await play();
    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect(document.getElementById(HOST_ID)?.shadowRoot?.querySelector('.meta')?.textContent).toContain("Let's see if it worked.");
    expect(video().hidden).toBe(false);
    expect(caption()).toBe('Your video');
    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect(caption()).toBe('Your video, back where it was');
  });

  it('starts from the beginning when it is played again', async () => {
    await play();
    vi.advanceTimersByTime(DEMO_STEP_MS * 5);
    document.getElementById('demo')!.click();
    vi.advanceTimersByTime(DEMO_STEP_MS);
    expect(caption()).toBe('Your video');
  });

  it('carries on by itself in "Mute and cover"', async () => {
    await play({ mode: 'cover' });
    vi.advanceTimersByTime(DEMO_STEP_MS * 2);
    expect(video().hidden).toBe(false);
    expect(caption()).toBe('Your video, carrying on');
  });

  it('fills the player, with the caption at the bottom, where the slip never is, and smaller in a narrow window', () => {
    expect(css).toMatch(/\.fake-video svg \{[^}]*width: 100%; height: 100%;/);
    expect(css).toMatch(/\.fake-video span \{ position: absolute; inset: auto 0 0;/);
    expect(css).toMatch(/@media \(max-width: 560px\) \{[^@]*\.fake-video span \{ padding: 4px 8px; font-size: 14px; line-height: 20px; \}/); // at 320 px it broke over two lines, under the slip
  });

  it('shows the tent over the caption, also in the narrowest window', async () => {
    await play();
    const tent = [...video().querySelectorAll('path')].at(-2)!.getAttribute('d')!; // the last two are the tent and its door
    const [, top] = /^M\d+ \d+ \d+ (\d+) /.exec(tent)!, scale = 236 / 1280, caption = 28 / scale; // the player is 236 px wide in a window of 320
    expect((800 - caption - Number(top)) * scale).toBeGreaterThan(16);
  });

  it('has a caption that can be read: on a ground of its own, not on the mountains', () => {
    const rule = /\.fake-video span \{([^}]*)\}/.exec(css)?.[1] ?? '';
    const back = /background: (#[0-9a-f]{6})/.exec(rule)?.[1], ink = /(?:^|[ ;])color: (#[0-9a-f]{6})/.exec(rule)?.[1];
    expect(back).toBeDefined();
    expect(ink).toBeDefined();
    const [a, b] = [light(back!), light(ink!)].sort((x, y) => y - x) as [number, number];
    expect((a + 0.05) / (b + 0.05)).toBeGreaterThan(7);
  });
});
