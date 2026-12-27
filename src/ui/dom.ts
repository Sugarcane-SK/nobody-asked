// A tiny element builder shared by the extension's own pages. Text always goes in as a text node,
// never as HTML.

export type Attrs = Record<string, string>;

/**
 * The second half of a double click does nothing in here. By then the first has often put another button in that place
 * ("Turn back on" became "Let the next ad play"), or it has opened a tab already.
 */
export function oncePerPress(box: HTMLElement): void {
  let did = false; // the first one may have hit nothing, when its button was just being redrawn: then the second one counts
  let last = { id: '', at: -Infinity };
  box.addEventListener(
    'click',
    (event) => {
      const id = (event.target as Element).closest('button, a')?.id;
      // a hand that moves a little makes two single clicks of it: then another button, only just put there, is the sign (0 is the keyboard)
      const swapped = event.detail === 1 && id !== last.id && event.timeStamp - last.at < 500;
      if (!swapped && (event.detail < 2 || !did)) {
        did = id !== undefined;
        if (id !== undefined) last = { id, at: event.timeStamp };
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
}

export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const child of children) node.append(typeof child === 'string' ? doc.createTextNode(child) : child);
  return node;
}
