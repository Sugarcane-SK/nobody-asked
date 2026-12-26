// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
//
// "Is the viewer typing something a reload would throw away?" as the page adapter answers it.
// The rule: the focused element is a text field, it has text in it, and a key was pressed in it
// within the last TYPING_QUIET_MS. Leaving the field, emptying it or going quiet all end it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDomPlayerPort, TYPING_QUIET_MS } from '../src/content/detector';

const key = (node: Element): void => void node.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<div id="movie_player"><video></video></div><textarea id="area"></textarea><input id="box"><input id="tick" type="checkbox">' +
    '<div id="comment" contenteditable="true" tabindex="0"></div><button id="btn">b</button>';
});
afterEach(() => vi.useRealTimers());

const field = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const typing = (port: ReturnType<typeof createDomPlayerPort>): boolean => port.read(Date.now()).typing === true;

describe('typing detection', () => {
  it('is false when nothing is focused, and for a focused but empty field', () => {
    const port = createDomPlayerPort(window);
    expect(typing(port)).toBe(false);
    const area = field<HTMLTextAreaElement>('area');
    area.focus();
    key(area);
    expect(typing(port)).toBe(false);
  });

  it('is true while a field with text in it is being typed in', () => {
    const port = createDomPlayerPort(window);
    const area = field<HTMLTextAreaElement>('area');
    area.focus();
    area.value = 'great video, at 3:1';
    key(area);
    expect(typing(port)).toBe(true);
    vi.advanceTimersByTime(TYPING_QUIET_MS - 100);
    expect(typing(port)).toBe(true);
  });

  it('ends once they have stopped for a while, and starts again with the next key', () => {
    const port = createDomPlayerPort(window);
    const box = field<HTMLInputElement>('box');
    box.focus();
    box.value = 'lofi';
    key(box);
    vi.advanceTimersByTime(TYPING_QUIET_MS + 100);
    expect(typing(port)).toBe(false); // text left sitting in the search box does not hold things up for ever
    key(box);
    expect(typing(port)).toBe(true);
  });

  it('ends when they leave the field or empty it', () => {
    const port = createDomPlayerPort(window);
    const area = field<HTMLTextAreaElement>('area');
    area.focus();
    area.value = 'hello';
    key(area);
    area.blur();
    expect(typing(port)).toBe(false);
    area.focus();
    key(area);
    expect(typing(port)).toBe(true);
    area.value = '   ';
    key(area);
    expect(typing(port)).toBe(false);
  });

  it('counts an editable block, like the comment box, and a field inside a shadow root', () => {
    const port = createDomPlayerPort(window);
    const comment = field('comment');
    comment.focus();
    comment.textContent = 'first';
    key(comment);
    expect(typing(port)).toBe(true);

    comment.blur();
    const host = document.createElement('div');
    document.body.append(host);
    const inner = document.createElement('input');
    host.attachShadow({ mode: 'open' }).append(inner);
    inner.focus();
    inner.value = 'x';
    key(inner);
    expect(typing(port)).toBe(true);
  });

  it('ignores buttons, tick boxes and keys pressed outside a text field', () => {
    const port = createDomPlayerPort(window);
    const tick = field<HTMLInputElement>('tick');
    tick.focus();
    key(tick);
    expect(typing(port)).toBe(false);
    const btn = field('btn');
    btn.focus();
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
    expect(typing(port)).toBe(false);
  });
});

describe('typing in a frame of the same site (live chat is one)', () => {
  /** A same-site frame with a text field in it. */
  const chatFrame = (): { frame: HTMLIFrameElement; inner: Document; box: HTMLInputElement } => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const inner = frame.contentDocument as Document;
    const box = inner.createElement('input');
    inner.body.append(box);
    return { frame, inner, box };
  };
  const focusIn = (frame: HTMLIFrameElement, node: HTMLElement): void => {
    frame.focus();
    node.focus();
  };

  it('counts a message being typed there', () => {
    const port = createDomPlayerPort(window);
    const { frame, inner, box } = chatFrame();
    typing(port); // the page script looks at the page every 150 ms; the frame was there for one look
    focusIn(frame, box);
    box.value = 'hello chat';
    key(box);
    expect(inner.activeElement).toBe(box);
    expect(typing(port)).toBe(true);
    vi.advanceTimersByTime(TYPING_QUIET_MS + 100);
    expect(typing(port)).toBe(false); // the same quiet rule as anywhere else
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true }));
    expect(typing(port)).toBe(true);
  });

  it('counts it even when the frame was not there yet at the last look (the bug report\'s case)', () => {
    const port = createDomPlayerPort(window);
    const { frame, box } = chatFrame();
    focusIn(frame, box);
    box.value = 'hello chat';
    key(box);
    expect(typing(port)).toBe(true);
  });

  it('ends when they empty the field, leave it, or leave the frame', () => {
    const port = createDomPlayerPort(window);
    const { frame, box } = chatFrame();
    typing(port);
    focusIn(frame, box);
    box.value = 'hello';
    key(box);
    expect(typing(port)).toBe(true);
    box.value = '  ';
    key(box);
    expect(typing(port)).toBe(false);
    box.value = 'hello';
    key(box);
    box.blur();
    expect(typing(port)).toBe(false);
    focusIn(frame, box);
    key(box);
    expect(typing(port)).toBe(true);
    field('btn').focus(); // back out to the page: the frame keeps its own idea of what is focused
    expect(typing(port)).toBe(false);
  });

  it('text sitting in a frame\'s field with no key pressed holds nothing up', () => {
    const port = createDomPlayerPort(window);
    const { frame, box } = chatFrame();
    typing(port);
    box.value = 'left from earlier';
    focusIn(frame, box);
    typing(port);
    vi.advanceTimersByTime(TYPING_QUIET_MS + 100);
    expect(typing(port)).toBe(false);
  });

  it('sees an editable block in a frame inside a frame', () => {
    const port = createDomPlayerPort(window);
    const { frame, inner } = chatFrame();
    const nested = inner.createElement('iframe');
    inner.body.append(nested);
    const deep = nested.contentDocument as Document;
    const block = deep.createElement('div');
    block.setAttribute('contenteditable', 'true');
    block.tabIndex = 0;
    deep.body.append(block);
    typing(port);
    frame.focus();
    nested.focus();
    block.focus();
    block.textContent = 'deep';
    key(block);
    expect(typing(port)).toBe(true);
  });

  it('is not thrown by a frame it may not look into', () => {
    const port = createDomPlayerPort(window);
    const frame = document.createElement('iframe');
    document.body.append(frame);
    Object.defineProperty(frame, 'contentDocument', {
      get: () => {
        throw new DOMException('cross-origin', 'SecurityError');
      },
    });
    frame.focus();
    expect(typing(port)).toBe(false);
    const closed = document.createElement('iframe');
    document.body.append(closed);
    Object.defineProperty(closed, 'contentDocument', { get: () => null }); // what another site's frame gives
    closed.focus();
    expect(typing(port)).toBe(false);
  });

  it('never reads or keeps what was typed: only whether the field is empty', () => {
    const port = createDomPlayerPort(window);
    const { frame, box } = chatFrame();
    typing(port);
    focusIn(frame, box);
    box.value = 'zqxjk secret words';
    key(box);
    const sample = port.read(Date.now());
    expect(sample.typing).toBe(true);
    expect(JSON.stringify(sample)).not.toContain('zqxjk');
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('zqxjk');
  });
});

describe('giving the sound back when the page is not ready', () => {
  it('un-mutes as soon as the video exists, if it was asked to before then', () => {
    sessionStorage.setItem('nobody-asked:mute:v1', JSON.stringify({ before: false, at: Date.now() }));
    const video = document.querySelector('video') as HTMLVideoElement;
    const player = document.getElementById('movie_player') as HTMLElement;
    video.remove(); // the page is still loading
    const port = createDomPlayerPort(window);
    port.restoreAudio();
    player.append(video);
    video.muted = true; // the page remembered our mute
    port.read(Date.now());
    expect(video.muted).toBe(false);
    expect(sessionStorage.getItem('nobody-asked:mute:v1')).toBeNull();
  });
});
