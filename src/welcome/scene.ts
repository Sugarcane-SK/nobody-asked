/**
 * A video of our own for the demo, so that nobody's work is in it: a tent, some mountains and an evening sun.
 * Flat shapes. The sun is low, so that a wide, low player cuts little of it off, and the tent stands high enough to be
 * seen over the caption in a narrow window. The pictures for the stores are drawn from the same list.
 */
export const SHAPES: readonly (readonly [tag: 'rect' | 'circle' | 'path', attrs: Readonly<Record<string, string>>])[] = [
  ['rect', { width: '1280', height: '800', fill: '#f3b27a' }],
  ['circle', { cx: '800', cy: '430', r: '92', fill: '#fbe6c0' }],
  ['path', { d: 'M0 520 210 330 380 470 560 280 800 520 980 390 1280 560V800H0Z', fill: '#a8607a' }],
  ['path', { d: 'M0 610 260 500 520 600 820 490 1280 640V800H0Z', fill: '#5b3a63' }],
  ['path', { d: 'M0 700 400 640 900 700 1280 660V800H0Z', fill: '#2c2340' }],
  ['path', { d: 'M545 678 625 546 705 678Z', fill: '#f3b27a' }],
  ['path', { d: 'M607 678 625 602 643 678Z', fill: '#2c2340' }],
];

/** Fills whatever it is put in, and keeps its lower edge in view: the caption sits on the dark ground. */
export function drawScene(doc: Document): SVGSVGElement {
  const make = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Readonly<Record<string, string>>): SVGElementTagNameMap[K] => {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  };
  const svg = make('svg', { viewBox: '0 0 1280 800', preserveAspectRatio: 'xMidYMax slice', 'aria-hidden': 'true' });
  for (const [tag, attrs] of SHAPES) svg.append(make(tag, attrs));
  return svg;
}
