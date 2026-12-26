// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { systemShare } from '../src/options/system-share';

const png = (): Blob => new Blob(['png'], { type: 'image/png' });

describe('systemShare', () => {
  it('is not offered when the browser cannot hand a picture to other apps', () => {
    expect(systemShare({})).toBeUndefined();
    expect(systemShare({ share: vi.fn(), canShare: () => false })).toBeUndefined();
  });

  it('hands the card over as a named PNG file, with the text', async () => {
    const share = vi.fn((_data: ShareData) => Promise.resolve());
    const send = systemShare({ share, canShare: () => true });
    await send?.(png(), "I've dodged three YouTube ads.");
    const data = share.mock.calls[0]?.[0];
    expect(data?.text).toBe("I've dodged three YouTube ads.");
    expect(data?.files?.[0]?.name).toBe('nobody-asked-stats.png');
    expect(data?.files?.[0]?.type).toBe('image/png');
  });
});
