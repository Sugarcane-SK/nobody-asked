// The shareable stats card, in three designs, drawn on a canvas so it can be saved or copied as a
// PNG with no network and no external assets. Only counts ever appear on a card.

import { inWords, plainCount } from '../core/words';
import type { CardStyle } from '../core/settings';
import { formatDuration, type Stats } from '../core/stats';

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
/** The last line of every card. */
export const SIGN_OFF = 'No AI inside. Nobody asked.';

export interface CardContent {
  big: string;
  caption: string;
  /** The figures, each with what it counts: [value, label]. */
  rows: [string, string][];
  footer: string;
}

/** formatDuration for any stored number: past this many seconds it would print an exponent. */
export function plainDuration(seconds: number): string {
  return formatDuration(Number.isFinite(seconds) ? Math.min(seconds, Number.MAX_SAFE_INTEGER) : 0);
}

/**
 * Text that can always be put in a link. Half of an emoji pair on its own (possible in an imported
 * pack) makes encodeURIComponent throw, so it becomes the standard "unknown character" mark.
 */
export function wellFormed(text: string): string {
  return text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
}

const times = (n: number): string => `${plainCount(n)} ${n === 1 ? 'refresh' : 'refreshes'}`;

/** What the user chose to show, beyond the ads-dodged count and the sign-off. */
export interface CardOptions {
  /** Printed only when given, already formatted (for example "13 Dec 2026"). */
  date?: string;
  adTime?: boolean;
  refreshes?: boolean;
  longest?: boolean;
  /** "Times surrendered", on the receipt only. */
  gaveUp?: boolean;
  /** A roast line to print, or '' for none. */
  roast?: string;
  /** Made-up figures, on the receipt only: the picture itself must say so. */
  sample?: boolean;
}

/** What the sample receipt shows before the first dodge. */
export const SAMPLE_STATS: Stats = { dodged: 36, refreshes: 82, secondsDodged: 1510, longestFight: 9, gaveUp: 0, covered: 0, since: 0 };

/** The words of the classic card. */
export function cardContent(stats: Stats, options: CardOptions = {}): CardContent {
  const rows: [string, string][] = [];
  // The "+" is honest: only the first ad of each dodge is measured, so the real total is higher.
  if (options.adTime !== false && stats.secondsDodged > 0) rows.push([`${plainDuration(stats.secondsDodged)}+`, 'of ads not watched']);
  if (options.refreshes !== false) rows.push([plainCount(stats.refreshes), stats.refreshes === 1 ? 'refresh spent' : 'refreshes spent']);
  if (options.longest !== false) rows.push([times(stats.longestFight), 'longest argument']);
  return {
    big: plainCount(stats.dodged),
    caption: stats.dodged === 1 ? 'ad dodged' : 'ads dodged',
    rows,
    footer: SIGN_OFF,
  };
}

/** The lines of the receipt card: [label, value]. */
export function receiptLines(stats: Stats, options: CardOptions = {}): [string, string][] {
  const lines: [string, string][] = [['Ads dodged', plainCount(stats.dodged)]];
  if (options.adTime !== false && stats.secondsDodged > 0) lines.push(['Ad time not watched', `${plainDuration(stats.secondsDodged)}+`]);
  if (options.refreshes !== false) lines.push(['Refreshes spent', plainCount(stats.refreshes)]);
  if (options.longest !== false) lines.push(['Longest argument', plainCount(stats.longestFight)]);
  if (options.gaveUp !== false) lines.push(['Times surrendered', plainCount(stats.gaveUp)]);
  return lines;
}

/** The text that goes into a post: the count, plus the roast line if the user added one. */
export function shareText(stats: Stats, roast = ''): string {
  const counts = `I've dodged ${stats.dodged < 10 ? inWords(stats.dodged) : plainCount(stats.dodged)} YouTube ${stats.dodged === 1 ? 'ad' : 'ads'}. Nobody asked.`;
  return wellFormed(roast === '' ? counts : `"${roast}" ${counts}`);
}

/** A roast in quotes, as one line or two. Never cut short; the canvas squeezes a very long half. */
function roastRows(roast: string | undefined, perLine: number): string[] {
  if (roast === undefined || roast === '') return [];
  const quoted = `"${roast}"`;
  if (quoted.length <= perLine) return [quoted];
  const middle = Math.floor(quoted.length / 2);
  const before = quoted.lastIndexOf(' ', middle);
  const after = quoted.indexOf(' ', middle);
  const cut = before < 0 ? after : after < 0 || middle - before <= after - middle ? before : after;
  return cut < 0 ? [quoted] : [quoted.slice(0, cut), quoted.slice(cut + 1)];
}

/** The slice of CanvasRenderingContext2D the cards need (lets tests pass a recording fake). */
export type CardContext = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'font'
  | 'textAlign'
  | 'textBaseline'
  | 'fillRect'
  | 'fillText'
  | 'measureText'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'bezierCurveTo'
  | 'arc'
  | 'arcTo'
  | 'closePath'
  | 'fill'
  | 'stroke'
>;

const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const MONO = "ui-monospace, 'SFMono-Regular', Consolas, 'Courier New', monospace";

/** The "n." mark, drawn on its 64-unit grid at (x, y) with the given side. */
export function drawMark(ctx: CardContext, x: number, y: number, size: number): void {
  const u = size / 64;
  const X = (v: number): number => x + v * u;
  const Y = (v: number): number => y + v * u;
  const r = 14 * u;

  ctx.fillStyle = '#0b0b10';
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + size, y, x + size, y + size, r);
  ctx.arcTo(x + size, y + size, x, y + size, r);
  ctx.arcTo(x, y + size, x, y, r);
  ctx.arcTo(x, y, x + size, y, r);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6.5 * u;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(X(17), Y(20));
  ctx.lineTo(X(17), Y(46));
  ctx.moveTo(X(17), Y(30));
  ctx.bezierCurveTo(X(17), Y(24), X(22), Y(21), X(28), Y(21));
  ctx.bezierCurveTo(X(35), Y(21), X(39), Y(25), X(39), Y(32));
  ctx.lineTo(X(39), Y(46));
  ctx.stroke();

  ctx.fillStyle = '#ff4d5e';
  ctx.beginPath();
  ctx.arc(X(50), Y(43.5), 5 * u, 0, Math.PI * 2);
  ctx.fill();
}

/** One part of a picture: its height, and how to print it from its top edge down. */
interface Part {
  height: number;
  print: (top: number) => void;
}

/** Prints the parts from `top` to `bottom` with equal gaps, on whole pixels. */
function stack(parts: readonly Part[], top: number, bottom: number): void {
  const gap = (bottom - top - parts.reduce((sum, p) => sum + p.height, 0)) / (parts.length - 1);
  let y = top;
  for (const part of parts) {
    part.print(Math.round(y));
    y += part.height + gap;
  }
}

/** The room around everything on Classic and Minimal. */
const MARGIN = 64;
/** How tall capitals and digits stand in the plain typefaces, for a type size. */
const caps = (px: number): number => Math.round(px * 0.7);

/** Sets the font at `size`, or as much smaller as the widest text needs: smaller letters look better than squashed ones. */
function fit(ctx: CardContext, texts: readonly string[], weight: number, size: number, room: number): number {
  ctx.font = `${weight} ${size}px ${SANS}`;
  const widest = Math.max(1, ...texts.map((t) => ctx.measureText(t).width));
  const fitted = Math.max(20, Math.floor(size * Math.min(1, room / widest)));
  ctx.font = `${weight} ${fitted}px ${SANS}`;
  return fitted;
}

/** Prints from `x`, by the ink: a letter keeps some room to its left, and on a big digit that shows. Says where the text ends. */
function printAt(ctx: CardContext, text: string, x: number, y: number, room: number): number {
  const m = ctx.measureText(text);
  const start = x + (m.actualBoundingBoxLeft ?? 0);
  ctx.fillText(text, start, y, room);
  return start + Math.min(m.width, room);
}

/** The date, at the right-hand margin on the line of the name. */
function printDate(ctx: CardContext, options: CardOptions, y: number, colour: string): void {
  if (!options.date) return;
  ctx.textAlign = 'right';
  ctx.fillStyle = colour;
  ctx.font = `500 28px ${SANS}`;
  ctx.fillText(options.date, CARD_WIDTH - MARGIN, y);
  ctx.textAlign = 'left';
}

function drawClassic(ctx: CardContext, stats: Stats, options: CardOptions): void {
  const c = cardContent(stats, options);
  const stripe = 24;
  const from = stripe + MARGIN;
  const across = CARD_WIDTH - MARGIN - from;

  ctx.fillStyle = '#0b0b10';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.fillStyle = '#ff4d5e';
  ctx.fillRect(0, 0, stripe, CARD_HEIGHT);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const roast = roastRows(options.roast, 62);
  const parts: Part[] = [
    {
      height: caps(40),
      print: (y) => {
        // The mark's square cannot be seen on this background, so its "n" is what lines up: with the edge, and with the name.
        const mark = 56;
        drawMark(ctx, from - (13.75 / 64) * mark, y + caps(40) - (49.25 / 64) * mark, mark);
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 40px ${SANS}`;
        printAt(ctx, 'Nobody Asked', from + 56, y + caps(40), across);
        printDate(ctx, options, y + caps(40), '#8a8a99');
      },
    },
    headline(ctx, c, roast.length, from, '#ff4d5e'),
  ];
  if (c.rows.length > 0) {
    // the figures side by side, each over what it counts
    const step = Math.floor(across / 3);
    const room = step - 32;
    const value = fit(ctx, c.rows.map(([v]) => v), 700, 40, room);
    const label = fit(ctx, c.rows.map(([, l]) => l), 500, 26, room);
    parts.push({
      height: caps(value) + 18 + caps(label),
      print: (y) => {
        for (const [i, [v, l]] of c.rows.entries()) {
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${value}px ${SANS}`;
          printAt(ctx, v, from + i * step, y + caps(value), room);
          ctx.fillStyle = '#a9a9b6';
          ctx.font = `500 ${label}px ${SANS}`;
          printAt(ctx, l, from + i * step, y + caps(value) + 18 + caps(label), room);
        }
      },
    });
  }
  if (roast.length > 0) parts.push(roastPart(ctx, roast, 32, from, across));
  parts.push({
    height: caps(28),
    print: (y) => {
      ctx.fillStyle = '#8a8a99';
      ctx.font = `500 28px ${SANS}`;
      printAt(ctx, c.footer, from, y + caps(28), across);
    },
  });
  stack(parts, MARGIN, CARD_HEIGHT - MARGIN);
}

/** The number and what it counts, on one line. The more roast there is to print, the smaller the number, so nothing is cramped. */
function headline(ctx: CardContext, c: CardContent, roastLines: number, x: number, colour: string): Part {
  const room = 640; // the rest of the line is for the caption
  const size = fit(ctx, [c.big], 800, [300, 250, 220][roastLines] ?? 220, room);
  return {
    height: caps(size),
    print: (y) => {
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${size}px ${SANS}`;
      const end = printAt(ctx, c.big, x, y + caps(size), room);
      ctx.fillStyle = colour;
      ctx.font = `700 64px ${SANS}`;
      printAt(ctx, c.caption, end + 24, y + caps(size), CARD_WIDTH - MARGIN - end - 24);
    },
  };
}

/** The chosen roast, on one line or two of the same size. */
function roastPart(ctx: CardContext, lines: readonly string[], px: number, x: number, room: number): Part {
  const size = fit(ctx, lines, 600, px, room);
  const pitch = Math.round(size * 1.25);
  return {
    height: caps(size) + (lines.length - 1) * pitch,
    print: (y) => {
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${size}px ${SANS}`;
      for (const [i, line] of lines.entries()) printAt(ctx, line, x, y + caps(size) + i * pitch, room);
    },
  };
}

/** Words set in as few lines as fit `perLine`, of about equal length. Past `most` lines they get longer, and the canvas squeezes them. */
function wrapped(text: string, perLine: number, most: number): string[] {
  const words = text.split(' ');
  for (let limit = Math.ceil(text.length / Math.ceil(text.length / perLine)); ; limit++) {
    const lines: string[] = [];
    for (const word of words) {
      const last = lines[lines.length - 1];
      if (last !== undefined && last.length + 1 + word.length <= limit) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    // the fewest lines this width allows, or, once the width is used up, as many as there is room for
    if (lines.length <= Math.min(most, limit < perLine ? Math.ceil(text.length / perLine) : most)) return lines;
  }
}

/** Code 39, the plainest barcode there is: nine pieces a letter, bar first, 1 = wide. The star marks both ends. */
const CODE_39: Record<string, string> = {
  A: '100001001', B: '001001001', D: '000011001', E: '100011000', K: '100000011', N: '000010011',
  O: '100010010', S: '001000110', Y: '110010000', ' ': '011000100', '*': '010010100',
};
const BARCODE = '*NOBODY ASKED*';

function drawReceipt(ctx: CardContext, stats: Stats, options: CardOptions): void {
  // One wide slip, torn off at both ends: the bill on white paper, and the count on a coral stub to tear off.
  // The count is the headline, because most people will see this as a small picture on a phone.
  const [left, right, top, bottom] = [50, 1150, 44, 586];
  const fold = 694; // where the stub starts: wide enough for the barcode and the clear coral a scanner needs beside it
  const from = left + 52;
  const to = fold - 44;
  const ink = '#15151b';
  const soft = '#5a5a66';
  const faint = '#a3a3ad';
  const white = '#fdfdfb';
  const dark = '#0b0b10';

  // the dark backdrop is what makes the paper read as paper (two near-whites just merge)
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const teeth = 38;
  const deep = 8;
  const tooth = (bottom - top) / teeth;
  const tornRight = (): void => {
    ctx.lineTo(right - deep, top);
    for (let i = 0; i < teeth; i++) {
      ctx.lineTo(right, top + (i + 0.5) * tooth);
      ctx.lineTo(right - deep, top + (i + 1) * tooth);
    }
  };
  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.moveTo(left + deep, top);
  tornRight();
  for (let i = teeth; i > 0; i--) {
    ctx.lineTo(left + deep, top + i * tooth);
    ctx.lineTo(left, top + (i - 0.5) * tooth);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ff4d5e';
  ctx.beginPath();
  ctx.moveTo(fold, top);
  tornRight();
  ctx.lineTo(fold, bottom);
  ctx.closePath();
  ctx.fill();
  // the tear line: a notch at each end and holes between them
  ctx.fillStyle = dark;
  for (const y of [top, bottom]) {
    ctx.beginPath();
    ctx.arc(fold, y, 17, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let y = top + 31; y < bottom - 26; y += 16) ctx.fillRect(fold - 1.5, y, 3, 8);

  ctx.textBaseline = 'alphabetic';
  /** Prints one piece of text and says how wide it came out (never wider than `max`). */
  const print = (text: string, x: number, y: number, font: string, colour: string, align: 'left' | 'center' | 'right', max: number): number => {
    ctx.font = `${font} ${MONO}`;
    ctx.fillStyle = colour;
    ctx.textAlign = align;
    ctx.fillText(text, x, y, max);
    return Math.min(ctx.measureText(text).width, max);
  };
  /** How tall capitals and digits stand, for a type size. */
  const tall = (px: number): number => Math.round(px * 0.64);

  const [count = ['', '0'], ...figures] = receiptLines(stats, options);

  // The stub. The barcode is two pixels to a narrow bar: finer, and it would blur in a small picture.
  const stubRight = right - deep;
  const room = 350;
  const middle = (fold + stubRight) / 2;
  /** Centred by the ink: the room a digit keeps on its left and right is not the same. */
  const centred = (text: string, y: number, font: string): void => {
    ctx.font = `${font} ${MONO}`;
    ctx.textAlign = 'center';
    const m = ctx.measureText(text);
    print(text, middle + ((m.actualBoundingBoxLeft ?? 0) - (m.actualBoundingBoxRight ?? 0)) / 2, y, font, ink, 'center', room);
  };
  const pieces = [...BARCODE].flatMap((letter) => [...`${CODE_39[letter]}0`].map((wide) => (wide === '1' ? 5 : 2)));
  const barcodeTop = bottom - 38 - 84; // it stands on the line of the last words
  let x = Math.round(middle - (pieces.reduce((sum, w) => sum + w, 0) - 2) / 2);
  ctx.fillStyle = ink;
  for (const [i, w] of pieces.entries()) {
    if (i % 2 === 0) ctx.fillRect(x, barcodeTop, w, 84); // every other piece is a gap, the one after each letter too
    x += w;
  }
  ctx.font = `800 230px ${MONO}`;
  const size = Math.max(40, Math.floor(230 * Math.min(1, room / Math.max(1, ctx.measureText(count[1]).width))));
  const headTop = Math.round((top + barcodeTop - tall(size) - 32 - tall(34)) / 2);
  centred(count[1], headTop + tall(size), `800 ${size}px`);
  centred(stats.dodged === 1 ? 'ad dodged' : 'ads dodged', headTop + tall(size) + 32 + tall(34), '800 34px');

  // The bill, from the top down.
  const parts: Part[] = [
    {
      height: 46,
      print: (y) => {
        drawMark(ctx, from, y, 46);
        print('NOBODY ASKED', from + 62, y + 35, '800 36px', ink, 'left', 270);
        if (options.sample) print('SAMPLE RECEIPT', to, y + 35, '800 24px', ink, 'right', 220);
        else print(options.date ? options.date.toUpperCase() : 'OFFICIAL RECEIPT', to, y + 35, '500 22px', soft, 'right', 220);
      },
    },
    {
      height: 2,
      print: (y) => {
        ctx.fillStyle = faint;
        // 8 px in every 15: whole dashes from edge to edge (548 px), each on whole pixels
        for (let at = from; at < to; at += 15) ctx.fillRect(at, y, 8, 2);
      },
    },
  ];
  if (figures.length > 0) {
    parts.push({
      height: tall(30) + (figures.length - 1) * 42,
      print: (y) => {
        for (const [i, [label, value]] of figures.entries()) {
          // Label, dots, figure. The words are measured, so the dots fit whichever typeface this computer has. They stand
          // twelve apart counted from the right-hand edge, so those of one line are under those of the line above.
          const line = y + tall(30) + i * 42;
          const start = from + print(label, from, line, '500 30px', ink, 'left', 360) + 14;
          const end = to - print(value, to, line, '700 30px', ink, 'right', 158) - 16;
          ctx.fillStyle = faint;
          for (let at = to - 12 * Math.ceil((to - end) / 12); at > start; at -= 12) ctx.fillRect(at, line - 4, 3, 3);
        }
      },
    });
  }
  parts.push({
    height: 56,
    print: (y) => {
      ctx.fillStyle = ink;
      ctx.fillRect(from - 22, y, to - from + 44, 56); // as far from the paper's edges as the barcode is from the stub's
      print('OWED TO ADVERTISERS', from, y + 39, '800 35px', white, 'left', 420);
      print('$0.00', to, y + 39, '800 35px', white, 'right', 130);
    },
  });
  // the chosen roast takes the place of the thank-you line
  const roast = options.roast ? wrapped(`"${options.roast}"`, 38, 4) : [];
  const words = roast.length > 0 ? roast : [options.sample ? 'SAMPLE. YOURS IS STILL BLANK.' : 'THANK YOU FOR NOT WATCHING'];
  parts.push(
    {
      height: tall(24) + (words.length - 1) * 29,
      print: (y) => {
        for (const [i, line] of words.entries()) print(line, from, y + tall(24) + i * 29, '600 24px', roast.length > 0 ? ink : soft, 'left', to - from);
      },
    },
    { height: tall(19), print: (y) => void print(SIGN_OFF.toUpperCase(), from, y + tall(19), '500 19px', soft, 'left', to - from) },
  );
  // The room that is left is shared out evenly, so nothing is squashed and no hole opens, whatever is switched off.
  stack(parts, top + 38, bottom - 38);
}

function drawMinimal(ctx: CardContext, stats: Stats, options: CardOptions): void {
  const c = cardContent(stats, options);
  const across = CARD_WIDTH - 2 * MARGIN;
  const mark = 72;
  ctx.fillStyle = '#c8283c';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const roast = roastRows(options.roast, 62);
  const line = (text: string): Part => {
    const px = fit(ctx, [text], 600, 32, across);
    return {
      height: caps(px),
      print: (y) => {
        ctx.fillStyle = '#ffffff';
        ctx.font = `600 ${px}px ${SANS}`;
        printAt(ctx, text, MARGIN, y + caps(px), across);
      },
    };
  };

  const figures: string[] = [];
  if (options.adTime !== false && stats.secondsDodged > 0) figures.push(`${plainDuration(stats.secondsDodged)}+ not watched.`);
  if (options.refreshes !== false) figures.push(`${times(stats.refreshes)}.`);
  if (options.longest !== false) figures.push(`Longest argument: ${times(stats.longestFight)}.`);

  const parts: Part[] = [
    {
      height: mark,
      print: (y) => {
        drawMark(ctx, MARGIN, y, mark);
        const base = y + Math.round((mark + caps(40)) / 2);
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 40px ${SANS}`;
        printAt(ctx, 'Nobody Asked', MARGIN + mark + 20, base, across);
        printDate(ctx, options, base, '#ffffff');
      },
    },
  ];
  if (roast.length > 0) parts.push(roastPart(ctx, roast, 34, MARGIN, across));
  parts.push(headline(ctx, c, roast.length, MARGIN, '#ffffff'));
  if (figures.length > 0) parts.push(line(figures.join(' ')));
  parts.push(line(SIGN_OFF));
  stack(parts, MARGIN, CARD_HEIGHT - MARGIN);
}

/** Draw the card in the chosen design. */
export function drawStatsCard(ctx: CardContext, stats: Stats, style: CardStyle = 'classic', options: CardOptions = {}): void {
  if (style === 'receipt') drawReceipt(ctx, stats, options);
  else if (style === 'minimal') drawMinimal(ctx, stats, options);
  else drawClassic(ctx, stats, options);
}
