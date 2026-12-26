import { describe, expect, it } from 'vitest';
import { DEFAULT_PACK, EDGY_PACK } from '../src/core/roasts';
import { emptyForm, formToPack, packToForm, toLines } from '../src/options/pack-editor';

describe('toLines', () => {
  it('splits, trims and drops blank rows', () => {
    expect(toLines('  a \r\n\n b\n   \n')).toEqual(['a', 'b']);
    expect(toLines('')).toEqual([]);
  });
});

describe('form <-> pack', () => {
  it('round-trips the built-in packs', () => {
    for (const pack of [DEFAULT_PACK, EDGY_PACK]) {
      const back = formToPack(packToForm(pack));
      expect(back).toEqual({ ok: true, pack });
    }
  });

  it('builds a pack from a hand-filled form', () => {
    const form = {
      name: ' My pack ',
      spotted: [
        { from: '0', lines: 'one\ntwo' },
        { from: ' 3 ', lines: 'three' },
      ],
      checking: 'hm',
      cleared: 'yes',
      gaveUp: 'no',
    };
    const r = formToPack(form);
    expect(r).toEqual({
      ok: true,
      pack: {
        name: 'My pack',
        spotted: [
          { from: 0, lines: ['one', 'two'] },
          { from: 3, lines: ['three'] },
        ],
        checking: ['hm'],
        cleared: ['yes'],
        gaveUp: ['no'],
      },
    });
  });

  it('rejects a blank or non-integer group number with a message that names the group', () => {
    const base = { ...emptyForm(), name: 'x', checking: 'a', cleared: 'b', gaveUp: 'c' };
    for (const bad of ['', '  ', '1.5', '-1', 'abc']) {
      const r = formToPack({ ...base, spotted: [{ from: bad, lines: 'x' }] });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain('first group');
    }
  });

  it('surfaces the validator errors (empty list, too-long line)', () => {
    const base = { name: 'x', spotted: [{ from: '0', lines: 'a' }], checking: 'a', cleared: 'b', gaveUp: 'c' };
    const empty = formToPack({ ...base, cleared: '\n  \n' });
    expect(empty.ok).toBe(false);
    const long = formToPack({ ...base, gaveUp: 'x'.repeat(500) });
    expect(long.ok).toBe(false);
  });

  it('an empty form is not a valid pack yet', () => {
    expect(formToPack(emptyForm()).ok).toBe(false);
  });
});
