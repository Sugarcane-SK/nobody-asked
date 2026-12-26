// Hands the card image itself to the computer's share window (Web Share), which lists whatever
// apps are installed there. A link to a website cannot carry a picture; this can.

interface ShareCapable {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
}

export type ShareImage = (blob: Blob, text: string) => Promise<void>;

const asFile = (blob: Blob): File => new File([blob], 'nobody-asked-stats.png', { type: 'image/png' });

/** undefined when this browser cannot share a picture, so the page offers no button for it. */
export function systemShare(nav: ShareCapable): ShareImage | undefined {
  const { share, canShare } = nav;
  if (share === undefined || canShare === undefined) return undefined;
  if (!canShare.call(nav, { files: [asFile(new Blob(['x']))] })) return undefined;
  return (blob, text) => share.call(nav, { files: [asFile(blob)], text });
}
