import { describe, expect, it } from 'vitest';
import { buildResumeUrl, getVideoId } from '../src/core/video-url';

describe('getVideoId', () => {
  it('reads the id from a watch URL', () => {
    expect(getVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });

  it('accepts the mobile host', () => {
    expect(getVideoId('https://m.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });

  it('rejects other hosts, including look-alikes', () => {
    expect(getVideoId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(getVideoId('https://notyoutube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('reads the id from a /live/<id> address, which shows the same player', () => {
    expect(getVideoId('https://www.youtube.com/live/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(getVideoId('https://www.youtube.com/live/dQw4w9WgXcQ?si=abc&t=40s')).toBe('dQw4w9WgXcQ');
    expect(getVideoId('https://www.youtube.com/live/dQw4w9WgXcQ/')).toBe('dQw4w9WgXcQ');
  });

  it('rejects /live/ addresses that do not name one video', () => {
    expect(getVideoId('https://www.youtube.com/live')).toBeNull();
    expect(getVideoId('https://www.youtube.com/live/short')).toBeNull();
    expect(getVideoId('https://www.youtube.com/live/dQw4w9WgXcQ/chat')).toBeNull();
    expect(getVideoId('https://example.com/live/dQw4w9WgXcQ')).toBeNull();
  });

  it('rejects non-watch pages', () => {
    expect(getVideoId('https://www.youtube.com/')).toBeNull();
    expect(getVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBeNull();
  });

  it('rejects malformed ids and malformed URLs', () => {
    expect(getVideoId('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(getVideoId('https://www.youtube.com/watch')).toBeNull();
    expect(getVideoId('not a url')).toBeNull();
  });
});

describe('buildResumeUrl', () => {
  const base = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

  it('adds t in whole seconds, rounding down', () => {
    expect(buildResumeUrl(base, 80.9)).toBe(`${base}&t=80s`);
  });

  it('replaces an existing t', () => {
    expect(buildResumeUrl(`${base}&t=5s`, 80)).toBe(`${base}&t=80s`);
  });

  it('removes t at zero', () => {
    expect(buildResumeUrl(`${base}&t=5s`, 0)).toBe(base);
  });

  it('keeps playlist params', () => {
    const out = buildResumeUrl(`${base}&list=PL123&index=2`, 30);
    const url = new URL(out as string);
    expect(url.searchParams.get('list')).toBe('PL123');
    expect(url.searchParams.get('index')).toBe('2');
    expect(url.searchParams.get('t')).toBe('30s');
  });

  it('treats negative and non-finite times as zero', () => {
    expect(buildResumeUrl(`${base}&t=9s`, -4)).toBe(base);
    expect(buildResumeUrl(`${base}&t=9s`, Number.NaN)).toBe(base);
  });

  it('resumes a /live/<id> address in place, keeping its other params', () => {
    const live = 'https://www.youtube.com/live/dQw4w9WgXcQ';
    expect(buildResumeUrl(live, 80.9)).toBe(`${live}?t=80s`);
    expect(buildResumeUrl(`${live}?si=abc&t=5s`, 80)).toBe(`${live}?si=abc&t=80s`);
    expect(buildResumeUrl(`${live}?t=5s`, 0)).toBe(live);
  });

  it('returns null for non-watch URLs', () => {
    expect(buildResumeUrl('https://www.youtube.com/', 10)).toBeNull();
  });
});
