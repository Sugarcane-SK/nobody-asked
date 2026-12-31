// Nothing here may remind anybody of a bot in their life: a support chat, a phone menu, a self-checkout, an app's
// notifications, an error log (owner, 26 December 2026). It reads every joke and every sentence
// in the source. Words can't prove that something sounds human; this keeps the known tells from coming back.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { outcomeText, summarize, summaryText, type EpisodeRecord } from '../src/core/history';
import { MILESTONE_LINES, milestoneLine } from '../src/core/milestones';
import { BUILT_IN_PACKS, parsePack } from '../src/core/roasts';
import { spokenTime } from '../src/core/stats';
import { inWords, ordinal, refreshes } from '../src/core/words';

const TELLS: [string, RegExp][] = [
  ['a phone menu', /please hold|\bto [a-z ]+, press\b|press \d|you have reached|\bcall is (very )?important|on hold|your call|one moment/i],
  ['a support chat', /how can (i|we) help|thanks? (you )?for (your|reaching|contacting)|appreciate your|we apologi[sz]e|sorry for the inconvenience|is there anything else|happy to help|your (request|pitch|ticket)/i],
  ['a help desk', /\bticket\b|\bescalat|\bresolved\b|action item|deprioriti[sz]ed|gentle reminder|just following up/i],
  ['a self-checkout', /unexpected item|bagging/i],
  ['an app that reports on itself', /success(fully)?\b|\bfailed\b|\bunable to\b|\binvalid\b|\berror\b|\bprocessing\b|\bloading\b|\bdetected\b|\binitiali[sz]|\bin progress\b|\bcompleted?\b|\bawaiting\b|\bsyncing\b|has been|please (try|wait|enter|select|check)|try again/i],
  ['a status light', /^(Refreshed|Refreshing|Checking|Muted|Paused|Saved|Loaded|Imported|Copied|Cleared|Done|Dodging|Letting)\b/],
  ['a status light in Hinglish', /^(Refresh|Check|Mute|Load|Save) ho (gaya|raha)|\b(saaf|chalu|band)\. ?(Video|Ad|Mute)? ?(chalu|band)?\.?$/i],
  ['loading dots', /\.\.\.$/],
  ['a calculator', /(^|[^\d.:])1 (ad|refresh|second|minute|hour|time|line|group|of them)\b/],
];
/** Roasts that begin like a status light and don't end like one. */
const FINE = new Set(['Checking under the bed.', 'Checking behind the video.', 'Checking the mirrors. Ad still back there?', 'Dodged. Nobody asked, nobody watched.', 'Dodged. Easy.', 'Dil thaam ke...']);

const tell = (line: string): string => TELLS.filter(([, r]) => r.test(line)).map(([bot]) => bot).join(', ');

describe('no bots', () => {
  it('in the jokes', () => {
    const lines = BUILT_IN_PACKS.flatMap(({ pack, blurb }) => [blurb, ...pack.spotted.flatMap((t) => t.lines), ...pack.checking, ...pack.cleared, ...pack.gaveUp]);
    expect(lines.length).toBeGreaterThan(200);
    expect(lines.filter((l) => !FINE.has(l) && tell(l) !== '').map((l) => `${l} (${tell(l)})`)).toEqual([]);
  });

  // Owner, 31 December 2026: "ensure there's no bot language and sentences start with caps"
  it('and every joke starts with a capital and ends like a sentence', () => {
    const lines = BUILT_IN_PACKS.flatMap(({ pack }) => [...pack.spotted.flatMap((t) => t.lines), ...pack.checking, ...pack.cleared, ...pack.gaveUp]);
    const small = lines.filter((l) => l.split(/(?<=[.?!])\s+/).some((s) => /^["'(]*[a-z]/.test(s)));
    expect(small).toEqual([]);
    expect(lines.filter((l) => !/[.?!]["')]*$/.test(l))).toEqual([]);
  });
  it('and so does the name, on both sides of its colon', () => {
    const { name, short_name, description } = JSON.parse(readFileSync('manifest.json', 'utf8')) as Record<string, string>;
    expect(name).toBe('Nobody Asked: Ad Dodger for YouTube™');
    for (const text of [short_name, description]) for (const s of (text as string).split(/(?<=[.?!])\s+/)) expect(s).toMatch(/^[A-Z]/);
  });

  it('in the sentences the source can show', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.ts') ? [join(dir, f)] : []));
    const found: string[] = [];
    let read = 0;
    for (const file of files('src')) {
      if (file.endsWith('roasts.ts')) continue; // the jokes are above, with their exceptions
      const code = readFileSync(file, 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '').replace(/\s\/\/ .*$/gm, '');
      for (const m of code.matchAll(/'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\])*)`/g)) {
        const text = (m[1] ?? m[2] ?? m[3] ?? '').replace(/\\(['"])/g, '$1').replace(/\$\{[^}]*\}/g, 'X');
        if (!/^[A-Z"$].*[a-z] [a-z]/.test(text) || /^\[Nobody Asked\]/.test(text)) continue; // a sentence, not code or a note for a developer
        read += 1;
        if (tell(text) !== '') found.push(`${file}: ${text} (${tell(text)})`);
      }
    }
    expect(read).toBeGreaterThan(200);
    expect(found).toEqual([]);
  });

  it('knows a bot when it hears one', () => {
    for (const line of ['Still on hold. Its call is very important to itself.', 'Please hold while we see.', 'Resolved. Closing the ticket.', 'Unexpected item in the video.', 'Awaiting alignment...', 'Gone after 1 refresh.', 'Refreshed twice.', 'Refresh ho gaya. Gaya kya?', 'Ad saaf. Video chalu.', "That didn't save. Try again."]) expect(tell(line), line).not.toBe('');
    for (const line of ['Gone after one refresh.', 'Somebody paid for this. It wasn\'t us.', 'Give up after', 'A 21 refresh day']) expect(tell(line), line).toBe('');
  });
});

describe('sentences that were whole, and not true (found by the review)', () => {
  const ad = (over: Partial<EpisodeRecord> = {}): EpisodeRecord => ({ at: Date.UTC(2026, 11, 25, 8), kind: 'pre', outcome: 'cleared', reloads: 1, durationMs: null, adSeconds: null, resumeDeltaSec: null, ...over });
  it('the reason belongs to the cover, not to letting it play', () => {
    expect(outcomeText(ad({ outcome: 'uncovered', reloads: 0, why: 'full-screen' }))).toBe('covered because you were in full screen, and then you let it play');
  });
  it('a round number says how many there really are', () => {
    expect(MILESTONE_LINES.map((_, i) => milestoneLine(14, () => i / MILESTONE_LINES.length)).every((l) => l.startsWith("That's 14 gone. "))).toBe(true);
  });
  it('the summary, where one ad or one kind of result is all there is', () => {
    const say = (log: EpisodeRecord[]): string => summaryText(summarize(log), '1');
    expect(say([ad({ outcome: 'timed-out' })])).toContain("It tried to dodge one, and it didn't work.");
    expect(say([ad({ outcome: 'timed-out' })])).toContain("The video didn't come back.");
    expect(say([ad(), ad(), ad({ outcome: 'gave-up', reloads: 5 })])).toContain('Every one that left took one refresh.');
  });
  it('the pack editor never gives advice it then refuses', () => {
    const from = (...starts: unknown[]) => parsePack({ name: 'x', spotted: starts.map((f) => ({ from: f, lines: ['a'] })), checking: ['a'], cleared: ['a'], gaveUp: ['a'] });
    expect(from('?')).toEqual({ ok: false, error: 'The first group is for a new ad, so it has to start at 0.' });
    expect(from(0, 30, 3)).toEqual({ ok: false, error: 'Group 3 has to start later than group 2.' });
    expect(from(0, 1.5)).toEqual({ ok: false, error: 'Group 2 needs a whole number, higher than the one above it.' });
  });
});

describe('numbers, the way a person writes them', () => {
  it.each([[0, 'no refreshes'], [1, 'one refresh'], [2, 'two refreshes'], [9, 'nine refreshes'], [10, '10 refreshes'], [40, '40 refreshes'], [2.2, '2.2 refreshes'], [1e21, '1000000000000000000000 refreshes']])('%d is "%s"', (n, words) => expect(refreshes(n)).toBe(words));
  it.each([[1, 'first'], [3, 'third'], [9, 'ninth'], [10, '10th'], [11, '11th'], [12, '12th'], [13, '13th'], [21, '21st'], [22, '22nd'], [23, '23rd'], [24, '24th'], [40, '40th'], [111, '111th']])('%d is "%s"', (n, words) => expect(ordinal(n)).toBe(words));
  it('one to nine are words, the rest are figures', () => expect([1, 9, 10, 71].map(inWords)).toEqual(['one', 'nine', '10', '71']));
  it.each([[1, 'a second'], [60, 'a minute'], [65, 'a minute and 5 seconds'], [121, '2 minutes and a second'], [3600, 'an hour'], [5400, 'an hour and 30 minutes'], [7260, '2 hours and a minute']])('%d seconds is "%s"', (s, words) => expect(spokenTime(s)).toBe(words));
});
