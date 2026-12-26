// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOverlay, HOST_ID } from '../src/content/overlay';
import { BUILT_IN_PACKS, DEFAULT_PACK } from '../src/core/roasts';
import type { RoastPack } from '../src/core/roasts';

const pack: RoastPack = {
  name: 'Test',
  spotted: [
    { from: 0, lines: ['first sighting'] },
    { from: 2, lines: ['getting old'] },
  ],
  checking: ['is it gone?'],
  cleared: ['dodged it'],
  gaveUp: ['you win'],
};

function addPlayer(): HTMLElement {
  const player = document.createElement('div');
  player.id = 'movie_player';
  document.body.append(player);
  return player;
}
const root = (): ShadowRoot => {
  const host = document.getElementById(HOST_ID);
  if (host?.shadowRoot == null) throw new Error('overlay not mounted');
  return host.shadowRoot;
};
const q = (sel: string): Element | null => root().querySelector(sel);
const text = (sel: string): string => q(sel)?.textContent ?? '';
const wrapClasses = (): string => q('.wrap')?.className ?? '';

beforeEach(() => {
  document.body.innerHTML = '';
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('overlay', () => {
  it('mounts inside the player (so it survives fullscreen) and shows a covering line', () => {
    const player = addPlayer();
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.spotted(0, 'pre');
    expect(player.querySelector(`#${HOST_ID}`)).not.toBeNull();
    expect(text('.line')).toBe('first sighting');
    expect(text('.meta')).toBe("It'll refresh in a moment.");
    expect(wrapClasses()).toContain('cover');
    expect(wrapClasses()).toContain('on');
  });

  it('falls back to the page when there is no player', () => {
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.spotted(0, 'mid');
    expect(document.documentElement.querySelector(`#${HOST_ID}`)).not.toBeNull();
  });

  it('escalates the line with the refresh count', () => {
    addPlayer();
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.spotted(3, 'mid');
    expect(text('.line')).toBe('getting old');
    expect(text('.meta')).toBe("Fourth go. It'll refresh in a moment.");
  });

  it('renders markup in a line as plain text, never as elements', () => {
    addPlayer();
    const evil: RoastPack = { ...pack, cleared: ['<img src=x onerror=alert(1)><b>hi</b>'] };
    const overlay = createOverlay({ doc: document, pack: evil, rand: () => 0, onLetItPlay: () => {} });
    overlay.cleared(1, 4000);
    expect(text('.line')).toBe('<img src=x onerror=alert(1)><b>hi</b>');
    expect(q('img')).toBeNull();
    expect(q('.line b')).toBeNull();
  });

  it('the let-it-play button calls back and hides the overlay', () => {
    addPlayer();
    const onLetItPlay = vi.fn();
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay });
    overlay.spotted(0, 'pre');
    const button = q('button') as HTMLButtonElement;
    expect(button.hidden).toBe(false);
    expect(button.textContent).toBe('Let this one play'); // the popup's words for the same action
    button.click();
    expect(onLetItPlay).toHaveBeenCalledTimes(1);
    expect(wrapClasses()).not.toContain('on');
  });

  it('shows a toast with stats when dodged, then auto-hides', () => {
    addPlayer();
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.cleared(2, 13684);
    expect(text('.line')).toBe('dodged it');
    expect(text('.meta')).toBe('Gone in 14 seconds, after two refreshes.');
    expect(wrapClasses()).toContain('toast');
    expect((q('button') as HTMLButtonElement).hidden).toBe(true);
    vi.advanceTimersByTime(3600);
    expect(wrapClasses()).not.toContain('on');
  });

  it('uses singular wording for one refresh', () => {
    addPlayer();
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.cleared(1, 500);
    expect(text('.meta')).toBe('Gone in a second, after one refresh.');
  });

  it('endCover hides a cover but leaves a toast alone', () => {
    addPlayer();
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.spotted(0, 'mid');
    overlay.endCover();
    expect(wrapClasses()).not.toContain('on');

    overlay.cleared(1, 2000);
    overlay.endCover();
    expect(wrapClasses()).toContain('on');
  });

  it('shows a checking toast after a reload', () => {
    addPlayer();
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.checking(2);
    expect(text('.line')).toBe('is it gone?');
    expect(text('.meta')).toBe("That's two refreshes. Let's see if it worked.");
    // no ad is on screen, so there is nothing to "let play": pressing it used to spoil the dodge count
    expect((q('button') as HTMLButtonElement).hidden).toBe(true);
    expect(wrapClasses()).toContain('toast');
  });

  it('re-attaches itself if the page tears it out', () => {
    const player = addPlayer();
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.spotted(0, 'pre');
    document.getElementById(HOST_ID)?.remove();
    overlay.spotted(0, 'pre');
    expect(player.querySelector(`#${HOST_ID}`)).not.toBeNull();
  });

  it('does not repeat the same line twice in a row', () => {
    addPlayer();
    const two: RoastPack = { ...pack, gaveUp: ['one', 'two'] };
    const overlay = createOverlay({ doc: document, pack: two, rand: () => 0, onLetItPlay: () => {} });
    overlay.gaveUp(5);
    const first = text('.line');
    overlay.gaveUp(5);
    expect(text('.line')).not.toBe(first);
  });

  it('can swap packs on the fly', () => {
    addPlayer();
    const overlay = createOverlay({ doc: document, pack, rand: () => 0, onLetItPlay: () => {} });
    overlay.setPack({ ...pack, cleared: ['new pack line'] });
    overlay.cleared(1, 1000);
    expect(text('.line')).toBe('new pack line');
  });
});

describe('overlay: the fight at a glance', () => {
  const root = (): ShadowRoot => document.getElementById(HOST_ID)!.shadowRoot!;
  const voice = (): string => (vi.advanceTimersByTime(200), root().querySelector('.voice')!.textContent ?? '');
  const make = () => {
    document.body.innerHTML = '';
    // without a player the overlay hangs off <html>, so clearing <body> does not remove it
    document.querySelectorAll('#' + HOST_ID).forEach((n) => n.remove());
    return createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay: () => {} });
  };

  it('counts tries in words, with no progress bar that suggests an ending', () => {
    make().spotted(29, 'mid');
    expect(root().querySelector('.meta')!.textContent).toBe("30th go. It'll refresh in a moment.");
    expect(root().querySelector('.attempts')).toBeNull();
  });

  it('stays quiet for screen readers on repeats, and speaks again for the result', () => {
    const o = make();
    o.spotted(0, 'pre');
    const first = voice();
    expect(first).toContain("It'll refresh in a moment.");
    o.spotted(3, 'mid');
    expect(voice()).toBe(first);
    o.cleared(3, 20_000);
    expect(voice()).toContain('Gone in 20 seconds');
  });
});

describe('overlay: what happens on it stays on it', () => {
  // confirmed on a real player: Space on our button also paused the video underneath
  it('lets no click or key press travel on to the YouTube player', () => {
    document.body.innerHTML = '<div id="movie_player"></div>';
    const player = document.getElementById('movie_player')!;
    const reached = vi.fn();
    const types = ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keypress', 'keyup'];
    for (const type of types) player.addEventListener(type, reached);
    const overlay = createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay: () => {} });
    overlay.spotted(0, 'pre');
    const root = document.getElementById(HOST_ID)!.shadowRoot!;
    for (const node of [root.querySelector('.wrap')!, root.querySelector('button')!]) {
      for (const type of types) node.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
    }
    expect(reached).not.toHaveBeenCalled();
  });
});

describe('overlay: "mute and cover" mode, and a held refresh', () => {
  const make = (p: RoastPack, onLetItPlay = (): void => {}) => createOverlay({ doc: document, pack: p, rand: () => 0, onLetItPlay });

  it('covers the ad without promising a refresh or counting tries', () => {
    addPlayer();
    make(pack).spotted(0, 'mid', true);
    expect(wrapClasses()).toContain('cover on');
    expect(text('.line')).toBe('first sighting');
    expect(text('.meta')).toBe("It's muted and hidden until it's over.");
    expect(text('.meta')).not.toMatch(/try/i);
  });

  it('leaves out lines that announce a refresh, which would not be true here', () => {
    addPlayer();
    const refreshy: RoastPack = { ...pack, spotted: [{ from: 0, lines: ['Nobody asked. Refreshing.', 'An ad. Nobody asked.', 'Reload time.'] }] };
    const overlay = make(refreshy);
    for (let i = 0; i < 6; i++) {
      overlay.spotted(0, 'mid', true);
      expect(text('.line')).toBe('An ad. Nobody asked.');
    }
  });

  it('still shows a line if every line of a pack mentions refreshing', () => {
    addPlayer();
    make({ ...pack, spotted: [{ from: 0, lines: ['Refresh maarte hain.'] }] }).spotted(0, 'pre', true);
    expect(text('.line')).toBe('Refresh maarte hain.');
  });

  it('every built-in pack has a first line that is true without a refresh', () => {
    for (const { pack: p } of BUILT_IN_PACKS) {
      expect(p.spotted[0]?.lines.some((l) => !/refresh|reload/i.test(l)), p.name).toBe(true);
    }
  });

  it('"Let this one play" is a real button that the keyboard can reach while the cover is up', () => {
    addPlayer();
    const onLetItPlay = vi.fn();
    make(pack, onLetItPlay).spotted(0, 'mid', true);
    const button = q('button') as HTMLButtonElement;
    expect(button.hidden).toBe(false);
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute('tabindex')).toBe(false); // in the page's own Tab order, not taken out of it
    button.focus();
    expect(root().activeElement).toBe(button);
    button.click();
    expect(onLetItPlay).toHaveBeenCalledTimes(1);
    expect(wrapClasses()).not.toContain('on');
  });

  it('says why the refresh is waiting, and only on a cover', () => {
    addPlayer();
    const overlay = make(pack);
    overlay.spotted(0, 'mid');
    overlay.held();
    expect(text('.meta')).toBe("It won't refresh until you move off the button.");
    overlay.cleared(1, 9000);
    overlay.held();
    expect(text('.meta')).toContain('Gone in 9 seconds, after one refresh.');
  });
});

describe('the cover appears at once', () => {
  it('has no fade, because the page reloads in the same moment and a half-drawn cover would show the ad', () => {
    document.body.innerHTML = '<div id="movie_player"></div>';
    createOverlay({ doc: document, pack: DEFAULT_PACK, onLetItPlay() {} }).spotted(0, 'pre');
    const css = document.getElementById('nobody-asked-overlay')!.shadowRoot!.querySelector('style')!.textContent!;
    expect(css).toMatch(/\.wrap\.cover\s*\{[^}]*transition:\s*none/);
  });
});
