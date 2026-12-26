// The options page edits a pack as plain strings (one line per row of a textarea). These pure
// helpers convert between that form model and a validated RoastPack, so all the rules live in
// parsePack and none are duplicated in the UI.

import { parsePack, type ParseResult, type RoastPack, wrongStart } from '../core/roasts';

export interface TierForm {
  /** Text of the number input: refreshes already done before this tier applies. */
  from: string;
  /** One line per row. */
  lines: string;
}

export interface PackForm {
  name: string;
  spotted: TierForm[];
  checking: string;
  cleared: string;
  gaveUp: string;
}

export function emptyForm(): PackForm {
  return { name: '', spotted: [{ from: '0', lines: '' }], checking: '', cleared: '', gaveUp: '' };
}

export function packToForm(pack: RoastPack): PackForm {
  return {
    name: pack.name,
    spotted: pack.spotted.map((t) => ({ from: String(t.from), lines: t.lines.join('\n') })),
    checking: pack.checking.join('\n'),
    cleared: pack.cleared.join('\n'),
    gaveUp: pack.gaveUp.join('\n'),
  };
}

/** Split a textarea into lines, trimming each and dropping blank rows. */
export function toLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

export function formToPack(form: PackForm): ParseResult {
  const spotted: { from: number; lines: string[] }[] = [];
  for (const [i, tier] of form.spotted.entries()) {
    const text = tier.from.trim();
    const from = text === '' ? Number.NaN : Number(text);
    if (!Number.isInteger(from) || from < 0) {
      return { ok: false, error: wrongStart(i) };
    }
    spotted.push({ from, lines: toLines(tier.lines) });
  }
  return parsePack({
    name: form.name,
    spotted,
    checking: toLines(form.checking),
    cleared: toLines(form.cleared),
    gaveUp: toLines(form.gaveUp),
  });
}
