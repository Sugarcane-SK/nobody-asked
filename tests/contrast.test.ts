// Controls must be findable: WCAG 1.4.11 asks for 3:1 between a control's edge (or an off switch's
// track) and what it sits on. The hairline rules that only decorate are allowed to stay faint, so
// controls have a colour of their own, --control, and this test keeps it strong enough in both
// themes and keeps the controls using it.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = (name: string): string => readFileSync(join(process.cwd(), 'src', name), 'utf8');

function tokens(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1] as string] = m[2] as string;
  return out;
}
function themes(sheet: string): { light: Record<string, string>; dark: Record<string, string> } {
  const light = tokens(/:root\s*\{([\s\S]*?)\n\}/.exec(sheet)?.[1] ?? '');
  const dark = { ...light, ...tokens(/prefers-color-scheme:\s*dark\)\s*\{\s*:root[^{]*\{([\s\S]*?)\}/.exec(sheet)?.[1] ?? '') };
  return { light, dark };
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(sheet: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(sheet);
  if (found === null) throw new Error(`no rule for ${selector}`);
  return found[1] as string;
}

const SHEETS: [string, string[], string[]][] = [
  // file, the surfaces a control can sit on, the rules that draw a control's edge or track
  ['popup/popup.css', ['--bg', '--surface', '--surface-2'], ['.switch span', '.btn', '.pack select']],
  [
    'options/options.css',
    ['--bg', '--card', '--surface-2'],
    ['.switch span', "input[type='text'], input[type='number'], textarea", 'select', '.btn', '.seg', '.seg label + label', '.pack-card'],
  ],
];

describe('controls stand out from what they sit on (3:1 or better)', () => {
  for (const [file, surfaces, controls] of SHEETS) {
    const sheet = css(file);
    for (const theme of ['light', 'dark'] as const) {
      it(`${file}, ${theme}: the control colour against every surface`, () => {
        const t = themes(sheet)[theme];
        expect(t['--control'], '--control is defined').toBeDefined();
        for (const surface of surfaces) {
          expect(ratio(t['--control'] as string, t[surface] as string), `${surface} ${t[surface]}`).toBeGreaterThanOrEqual(3);
        }
      });
    }
    it(`${file}: every control edge and the off switch use it`, () => {
      for (const selector of controls) expect(rule(sheet, selector), selector).toContain('var(--control)');
    });
    it(`${file}: the hairline rules keep their own, fainter colours`, () => {
      const t = themes(sheet);
      expect(t.light['--line']).toBe('#dcdce4');
      expect(t.light['--line-strong']).toBe('#bdbdcb');
      expect(t.dark['--line']).toBe('#32353d');
      expect(t.dark['--line-strong']).toBe('#474b55');
      expect(sheet).toMatch(/\.row \.leader \{[^}]*var\(--line-strong\)/);
    });
  }
});
