// @vitest-environment jsdom
// Three things about the cover that must not get lost. jsdom cannot say who takes a click or what colour a pixel is;
// it can hold the three rules that decide it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import { DEFAULT_PACK } from '../src/core/roasts';

beforeEach(() => {
  document.body.innerHTML = '<div id="movie_player"></div>';
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('the cover, as a thing lying over the player', () => {
  const host = (): HTMLElement => document.getElementById(HOST_ID) as HTMLElement;
  const css = (): string => host().shadowRoot?.querySelector('style')?.textContent ?? '';
  const up = () => { const o = createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay: () => {} }); o.spotted(0, 'mid'); return o; };

  it('the frame it sits in never takes a click itself, so the player works again once the cover is lifted', () => {
    const o = up();
    expect(host().style.pointerEvents).toBe('none');
    o.hide();
    expect(host().isConnected).toBe(true); // it stays in the player after the ad
    expect(host().style.pointerEvents).toBe('none');
  });
  it('the cover is not see-through', () => {
    up();
    expect(css()).toMatch(/\.wrap\.cover \{[^}]*background: #[0-9a-f]{6}\b/);
  });
  it('it lies over every layer of the player', () => {
    up();
    expect(host().style.zIndex).toBe('2147483647');
  });
});
