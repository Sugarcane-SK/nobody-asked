// Roast packs: fixed lines, chosen in advance. Nothing is made up while you watch, and nothing is fetched. A pack is plain data,
// validated before use, so the same validator guards the built-in packs and any pack a
// user imports from a file.

import { capital } from './words';

export interface Tier {
  /** Used once at least this many refreshes have already happened in the current episode. */
  from: number;
  lines: string[];
}

export interface RoastPack {
  name: string;
  /** Shown when an ad is spotted, escalating with how many refreshes it has already survived. */
  spotted: Tier[];
  /** Shown right after a refresh, while we find out whether the ad is gone. */
  checking: string[];
  cleared: string[];
  gaveUp: string[];
}

export const LIMITS = { name: 40, line: 120, linesPerList: 60, tiers: 12 } as const;

export type ParseResult = { ok: true; pack: RoastPack } | { ok: false; error: string };

type LinesResult = { ok: true; lines: string[] } | { ok: false; error: string };

// C0, DEL, C1, the two Unicode line separators and the text-direction embedding, override and isolate
// controls (U+202A to U+202E, U+2066 to U+2069): none of them belongs in one line of plain text.
// The plain left and right marks (U+200E, U+200F) and joiners are left alone: real text uses them.
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const CONTROL_CHARS_ALL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
// Anything that breaks a line or tabs across it. One character class and nothing else, like every
// pattern here: a pattern with two neighbouring repeats took seconds on a very long run of spaces.
const LINE_BREAKS = /[\t\n\v\f\r\u0085\u2028\u2029]+/;
// Characters that draw nothing by themselves: spaces, controls, zero-width and format characters,
// fillers and variation selectors. Used only to ask "is there anything to see?", never to strip:
// joiners inside Hindi text or an emoji are meant to be there.
const DRAWS_NOTHING = /[\s\p{Cc}\p{Cf}\p{Z}\u034f\u115f\u1160\u2800\u3164\uffa0\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu;

/** The name the pack will be given when it was stored with one that shows as nothing. */
const FALLBACK_NAME = 'My pack';

/** True when the text has at least one character a reader can see. */
export function hasVisibleText(text: string): boolean {
  return text.replace(DRAWS_NOTHING, '') !== '';
}

/** Remove control characters (C0, DEL, C1, line and paragraph separators). Nothing else changes. */
export function stripControlChars(text: string): string {
  return text.replace(CONTROL_CHARS_ALL, '');
}

/**
 * Turn a typed pack name into exactly what Save stores: line breaks and tabs become one space,
 * other control characters go, the ends are trimmed, and a name that shows as nothing is ''.
 * The validator accepts the result unchanged (when it is 1 to LIMITS.name characters long).
 */
export function cleanPackName(typed: string): string {
  // split at the breaks and trim each piece, so the spaces around a break collapse with it
  const pieces = typed.split(LINE_BREAKS).map((piece) => piece.trim());
  const cleaned = stripControlChars(pieces.filter((piece) => piece !== '').join(' ')).trim();
  return hasVisibleText(cleaned) ? cleaned : '';
}

/**
 * `stored` is for a pack read back from storage: it was accepted once, so text the rules now
 * refuse is cleaned (control characters stripped, lines that show as nothing dropped) and the pack
 * stays readable. Text typed or imported now is refused with a message.
 */
function parseLines(value: unknown, label: string, stored: boolean): LinesResult {
  if (!Array.isArray(value) || value.length === 0) {
    return { ok: false, error: `${capital(label)} is empty. Give it at least one line.` };
  }
  if (value.length > LIMITS.linesPerList) {
    return { ok: false, error: `${capital(label)} only has room for ${LIMITS.linesPerList} lines.` };
  }
  const lines: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return { ok: false, error: `${capital(label)} has something in it that isn't text.` };
    // length first: nothing longer than a line is ever scanned (cleaning only makes text shorter)
    const tooLong = item.length > LIMITS.line && item.trim().length > LIMITS.line;
    const line = tooLong ? item.trim() : (stored ? stripControlChars(item) : item).trim();
    if (!tooLong && !hasVisibleText(line)) {
      if (stored) continue;
      return { ok: false, error: `There's a blank line in ${label}.` };
    }
    if (line.length > LIMITS.line) {
      return { ok: false, error: `One of the lines in ${label} is too long. Keep it to ${LIMITS.line} characters.` };
    }
    if (CONTROL_CHARS.test(line)) return { ok: false, error: `One of the lines in ${label} has hidden characters in it. Type that line again.` };
    lines.push(line);
  }
  if (lines.length === 0) return { ok: false, error: `${capital(label)} is empty. Give it at least one line.` };
  return { ok: true, lines };
}

/** Validate untrusted input typed or imported now (for example parsed JSON from a file). */
export function parsePack(input: unknown): ParseResult {
  return parsePackAs(input, false);
}

/**
 * Read a pack back from storage. Same limits as parsePack, but text that only today's rules refuse
 * is cleaned instead, so a pack that was saved under older rules never becomes unreadable.
 */
export function parseStoredPack(input: unknown): ParseResult {
  return parsePackAs(input, true);
}

/** What to say about a group (counted from 0) whose number of refreshes won't do. */
export const wrongStart = (i: number): string =>
  i === 0 ? 'The first group is for a new ad, so it has to start at 0.' : `Group ${i + 1} needs a whole number, higher than the one above it.`;

function parsePackAs(input: unknown, stored: boolean): ParseResult {
  if (typeof input !== 'object' || input === null) return { ok: false, error: "That file isn't a roast pack." };
  const o = input as Record<string, unknown>;

  const rawName = typeof o['name'] === 'string' ? o['name'].trim() : '';
  // a stored name that was not blank but shows as nothing was accepted once: give it the plain default
  // (an over-long one is refused below as it always was, without being cleaned first)
  const name =
    stored && rawName !== '' && rawName.length <= LIMITS.name ? cleanPackName(rawName) || FALLBACK_NAME : rawName;
  if (name.length > LIMITS.name || !hasVisibleText(name)) {
    return { ok: false, error: `Give the pack a name, up to ${LIMITS.name} characters long.` };
  }
  if (CONTROL_CHARS.test(name)) return { ok: false, error: 'The pack name has hidden characters in it. Type it again.' };

  const rawTiers = o['spotted'];
  if (!Array.isArray(rawTiers) || rawTiers.length === 0 || rawTiers.length > LIMITS.tiers) {
    return { ok: false, error: `"When an ad is spotted" needs at least one group, and has room for ${LIMITS.tiers}.` };
  }
  const spotted: Tier[] = [];
  let previousFrom = -1;
  for (const [i, rawTier] of rawTiers.entries()) {
    if (typeof rawTier !== 'object' || rawTier === null) {
      return { ok: false, error: `Group ${i + 1} doesn't look like a group of lines.` };
    }
    const t = rawTier as Record<string, unknown>;
    const from = t['from'];
    if (typeof from !== 'number' || !Number.isInteger(from) || from < 0) return { ok: false, error: wrongStart(i) };
    if (from <= previousFrom) {
      return { ok: false, error: `Group ${i + 1} has to start later than group ${i}.` };
    }
    if (i === 0 && from !== 0) return { ok: false, error: wrongStart(0) };
    previousFrom = from;
    const lines = parseLines(t['lines'], `group ${i + 1}`, stored);
    if (!lines.ok) return lines;
    spotted.push({ from, lines: lines.lines });
  }

  const checking = parseLines(o['checking'], '"Right after a refresh"', stored);
  if (!checking.ok) return checking;
  const cleared = parseLines(o['cleared'], '"When the ad is gone"', stored);
  if (!cleared.ok) return cleared;
  const gaveUp = parseLines(o['gaveUp'], '"When we give up"', stored);
  if (!gaveUp.ok) return gaveUp;

  return {
    ok: true,
    pack: { name, spotted, checking: checking.lines, cleared: cleared.lines, gaveUp: gaveUp.lines },
  };
}

/** The lines for the highest tier that applies after `reloads` refreshes. */
export function spottedLines(pack: RoastPack, reloads: number): readonly string[] {
  let chosen = pack.spotted[0];
  for (const tier of pack.spotted) if (tier.from <= reloads) chosen = tier;
  return chosen?.lines ?? [];
}

/** A line as a number: what is remembered of a joke that was shown. Never the words, which can be the viewer's own. */
export const lineMark = (line: string): number => [...line].reduce((h, c) => (h * 31 + (c.codePointAt(0) ?? 0)) | 0, 7);

/** The numbers of the lines shown so far, oldest first, as they come out of storage. */
export const parseSeen = (raw: unknown): number[] => (Array.isArray(raw) ? raw.filter((n): n is number => Number.isInteger(n)).slice(-1000) : []);

/** A line of this group that has not been shown since the group last started over; when all have, any but the last one shown. */
export function pickFresh(lines: readonly string[], seen: readonly number[], rand: () => number): string {
  const fresh = lines.filter((l) => !seen.includes(lineMark(l)));
  if (fresh.length > 0) return pickLine(fresh, rand);
  const last = Math.max(...lines.map((l) => seen.lastIndexOf(lineMark(l))));
  return pickLine(lines, rand, lines.find((l) => lineMark(l) === seen[last]));
}

/** What is remembered once `line` of the group `lines` is shown. A group that has been through starts over. */
export function withSeen(seen: readonly number[], line: string, lines: readonly string[]): number[] {
  const group = lines.map(lineMark);
  const over = group.every((m) => seen.includes(m));
  return [...seen.filter((m) => m !== lineMark(line) && !(over && group.includes(m))), lineMark(line)];
}

/**
 * Pick a line at random, never showing the text of `avoid` back-to-back when there is a choice.
 * Compared by text, so a pack that holds the same line twice cannot repeat it either.
 */
export function pickLine(lines: readonly string[], rand: () => number, avoid?: string): string {
  if (lines.length === 0) return '';
  const start = Math.floor(rand() * lines.length) % lines.length;
  for (let step = 0; step < lines.length; step++) {
    const candidate = lines[(start + step) % lines.length];
    if (candidate !== avoid) return candidate ?? '';
  }
  return lines[start] ?? ''; // every line is the one just shown: there is no choice
}

export const DEFAULT_PACK: RoastPack = {
  name: 'Mildly Unimpressed',
  spotted: [
    {
      from: 0,
      lines: [
        'An ad. Nobody asked.',
        'Oh, a stranger wants our attention. Cute.',
        'Cool intro. Anyway.',
        'Excuse me, this is a video.',
        "Nobody asked, so we're refreshing.",
        'We have a no-solicitors policy.',
        'An ad. How brave.',
        "Thanks, we're good.",
        'Not now. Not later either.',
        'Hold that thought. Indefinitely.',
        "Somebody paid for this. It wasn't us.",
        "Waiter, there's an ad in our video.",
        'Nobody here by that name.',
        'This seat is taken. By the video.',
        'An ad walks in. Nobody looks up.',
        "Let's not, and say we did.",
        "Our loss, we're sure.",
        'Mute first, questions never.',
        'Lovely. No.',
        "Wrong crowd, we're afraid.",
      ],
    },
    {
      from: 1,
      lines: [
        "It's back. Bold of it.",
        'Another try. Still nobody asked.',
        'Ah, it brought a friend.',
        'Persistence is a virtue. Not for ads.',
        'Refresh again. We have all day.',
        'We said no. We meant it.',
        'Possibly a different ad. Definitely the same answer.',
        'It found the spare key.',
        'Oh good, a sequel.',
        'It must have misheard us.',
        "It knocked again. We're still out.",
        'Back so soon? Leave your coat on.',
        "Back already. We hadn't missed it.",
        'An encore. Nobody clapped.',
        "That was a no, not a 'not yet'.",
        'Somebody left the door open.',
        'Surely it only came back for its umbrella.',
        'It tried again. Same silence.',
      ],
    },
    {
      from: 3,
      lines: [
        'This ad really wants to be seen.',
        "We're not tired. The ad is tired.",
        'It has read the room and ignored it.',
        'It has the staying power of a jingle.',
        'We must stop meeting like this.',
      ],
    },
    {
      from: 6,
      lines: [
        "At this point it's a hobby.",
        "This ad and us, we've been through a lot.",
        'Somewhere, a media buyer is very proud.',
        'Neither of us is backing down.',
      ],
    },
    {
      from: 10,
      lines: [
        'Ten-plus refreshes. This is a love story now.',
        'Legend says someone is still refreshing.',
        'The ad has unlimited budget. We have a reload button.',
      ],
    },
    {
      from: 20,
      lines: [
        'This is turning into a saga.',
        'Historians will study this refresh streak.',
        'This is no longer about the video.',
      ],
    },
  ],
  checking: [
    'Well? Is it gone?',
    'Moment of truth, then.',
    'Fingers crossed. Eyes closed.',
    'Did the ad get the message?',
    'Is it safe to look?',
    'Nobody make a sound.',
    'Peeking through our fingers.',
    'Checking under the bed.',
    'Counting to three.',
    'Taking the register. Any ads?',
    'Listening at the door.',
    'Holding our breath. Politely.',
    'Checking behind the video.',
    "Don't jinx it.",
    'Having a look. Trust comes later.',
    "Give us a second. We're suspicious.",
    'Act natural.',
    'No sudden movements.',
  ],
  cleared: [
    'Gone. Like it never happened.',
    'Dodged. Nobody asked, nobody watched.',
    "And we're back. Where were we?",
    "The ad's gone. For now.",
    'There. Just the video now.',
    'And now, the thing you clicked on.',
    "It left. We didn't wave.",
    'Off it went. Nobody asked where.',
    'Right. The video.',
    'Gone. No forwarding address.',
    'It never did tell us the price.',
    'The video is yours again.',
    'Unwatched. It took it well.',
    'Shown the door. Politely.',
    "That's enough of that.",
    "Gone. We'll cope.",
    'Nobody asked. It finally heard.',
    "Well, that's that seen to.",
    'We hardly knew it. Perfect.',
  ],
  gaveUp: ["Fine. This one's staying. We're not looking.", 'We tried. It can talk to the wall.', 'Okay, ad, you win this round. Quietly.'],
};

/** The louder pack. */
export const EDGY_PACK: RoastPack = {
  name: 'No Mercy',
  spotted: [
    {
      from: 0,
      lines: [
        'Who tf even cares.',
        'Nobody asked. Fr.',
        'This ad is mid. Next.',
        'Not this again.',
        "Ratio'd. We're refreshing.",
        "Skill issue, ad. We're refreshing.",
      ],
    },
    {
      from: 1,
      lines: [
        "It's back?? No. Absolutely not.",
        'You again? Get a personality.',
        "Persistent, I'll give it that. Still no.",
        'Again? Be so fr.',
      ],
    },
    {
      from: 3,
      lines: [
        'This ad has main character syndrome.',
        'Over three tries. The ad is cooked.',
        'Touch grass, ad.',
      ],
    },
    {
      from: 6,
      lines: [
        "We're locked in. The ad is not.",
        "At this point we're friends. Still refreshing.",
      ],
    },
    {
      from: 10,
      lines: ["Over ten tries. We're both cooked.", 'This is unhinged and we respect it.'],
    },
    {
      from: 20,
      lines: ['We live here now.', 'This ad should pay rent.'],
    },
  ],
  checking: ['Ok, refreshed it. Did it die?', 'Moment of truth. Pls.', 'Is it gone or nah?'],
  cleared: ['Gone. Bye.', 'Dodged. Easy.', "The ad's gone. We win.", 'And back to the vibes.'],
  gaveUp: ['Fine, it stays. On mute. Pain.', 'We tried. L for us. Still not watching it.', 'Ok ok, it won. Nobody heard it tho.'],
};

/** Office-speak for people who have sat through too many meetings. */
export const CORPORATE_PACK: RoastPack = {
  name: 'Corporate Passive-Aggressive',
  spotted: [
    {
      from: 0,
      lines: [
        'Circling back: nobody asked for this.',
        "Let's take this ad offline.",
        'This could have been an email.',
        "Let's not find time for this.",
      ],
    },
    { from: 1, lines: ['Per my last refresh, nobody asked.', "It wasn't on the agenda last time either.", 'We did say on the call: no one asked.', 'We went through this on Monday. No.'] },
    { from: 3, lines: ['Put another refresh in the minutes.', 'Looping in the reload button.'] },
    { from: 6, lines: ["Strong effort. We're going another way.", 'Great pitch. Shame about the mute button.'] },
    { from: 10, lines: ['Adding a refresh to the agenda. Again.', 'This has become a standing meeting.'] },
    { from: 20, lines: ['This ad now has its own quarterly review.', 'HR would like a word with this ad.'] },
  ],
  checking: ['Quick show of hands. Is it gone?', 'Can anyone still see the ad?', "Just popping over to the player's desk."],
  cleared: ["It's left the company. No leaving card.", "That's the ad off everyone's plate.", 'Meeting over. Back to the video.'],
  gaveUp: ["We'll park this one. On mute.", 'Not a priority. It can carry on without us.'],
};

/** British: understatement, queueing and the kettle. */
export const BRITISH_PACK: RoastPack = {
  name: 'Very British',
  spotted: [
    { from: 0, lines: ['An advert. How lovely. Anyway, no.', 'Sorry, we didn\'t order an advert.', 'An advert has turned up uninvited. Kettle\'s off.', 'Ah. An advert. We\'ll just pretend we\'re out.', 'With the greatest respect, advert: no.'] },
    { from: 1, lines: ['Back again. Did it not hear the polite cough?', 'It\'s returned. We shall tut slightly louder.', 'Still here. Awkward for everyone, really.', 'Sorry, there\'s a queue, and you\'re not in it.'] },
    { from: 3, lines: ['Over three goes. This is now officially a bit much.', 'It has outstayed a welcome it never had.', 'We\'ve tutted repeatedly. This is unprecedented.'] },
    { from: 6, lines: ['Still refreshing. Someone put the kettle on.', 'This advert has the persistence of drizzle.', 'Stiff upper lip. It can\'t have many goes left.'] },
    { from: 10, lines: ['Over ten goes. A strongly worded letter is due.', 'Double figures. Even the weather gives up sooner.', 'It\'s the guest who says \'right\' and never leaves.'] },
    { from: 20, lines: ['Over twenty goes. We\'ve had shorter test matches.', 'It\'s not visiting any more. It\'s a lodger.', 'We\'re not angry. Just very disappointed.'] },
  ],
  checking: ['Just having a little look. Don\'t mind us.', 'Has it gone? Don\'t look directly at it.', 'Peering round the curtain. Bear with.'],
  cleared: ['It\'s gone. Lovely. As you were.', 'Advert seen off. Not bad, all things considered.', 'Gone. We shan\'t speak of it again.', 'Off it pops. Mustn\'t grumble.', 'Sorted. Right then, where were we?'],
  gaveUp: ['Fine. It can stay. We\'ll sulk behind the curtains.', 'We tried. It\'s staying. We\'ve turned our chairs round.', 'Honourable draw. It stays. We look at the ceiling.'],
};

/** American: the sports commentator who has seen this ad before. */
export const AMERICAN_PACK: RoastPack = {
  name: 'All-American',
  spotted: [
    { from: 0, lines: ['And we\'re back with an ad nobody ordered.', 'Folks, an ad has entered the field. Nobody waved it in.', 'Howdy, ad. Wrong saloon.', 'An ad? We did not pull over for this.', 'Folks, this just in: an ad. Zero people asked.'] },
    { from: 1, lines: ['It\'s back, folks. So are we.', 'Ad\'s back. Like a billboard you already passed.', "We agree to disagree. It's on mute.", 'Another attempt. The crowd remains unmoved.'] },
    { from: 3, lines: ['Still here. This ad has heart and no invitation.', 'Another down and the ad is still on the field.', 'We asked for a manager. They sent the same ad.'] },
    { from: 6, lines: ['Over six tries. This ad wants it more than we do.', 'Same billboard again. Are we going in circles?', 'Overtime, folks. The ad refuses to leave the building.'] },
    { from: 10, lines: ['Over ten tries. We\'re into extra innings now.', 'This ad has unlimited timeouts, apparently.', "Somebody forgot to tell it the game's over."] },
    { from: 20, lines: ['Over twenty tries. They\'ll retire this ad\'s jersey.', 'This is a road trip with no exits.', 'A hall of fame run. Still, nobody asked.'] },
  ],
  checking: ['Let\'s go to the replay. Is it gone?', 'Checking the mirrors. Ad still back there?', 'Hang on. Did it take the hint?'],
  cleared: ['And it\'s outta here! Back to your video.', "The ad's gone. Check, please.", 'Nothing but open road. Windows down.', 'That\'s the ballgame. The ad goes home.', 'Case dismissed. Nobody asked.'],
  gaveUp: ['Tip of the cap. The ad wins this one. To an empty stadium.', 'We left it all on the field. The ad plays on. Nobody is in the stands.', 'Fine, it gets its moment. We\'ll get the next one.'],
};

/** Hinglish: an optional extra, listed last. */
export const HINGLISH_PACK: RoastPack = {
  name: 'Desi Hinglish',
  spotted: [
    { from: 0, lines: ['Arre, ad? Kisne poocha?', 'Yeh kaun bula ke laya?', 'Bhai, video dekh rahe the.', 'Break nahi chahiye, thanks.', 'Refresh maarte hain.'] },
    { from: 1, lines: ['Phir se aa gaya. Himmat toh dekho.', 'Dobara? Seriously yaar.', 'Ek baar mein samajh nahi aata?'] },
    { from: 3, lines: ['Yeh ad toh chipku hai.', 'Baar baar. Ziddi ad.'] },
    { from: 6, lines: ['Ab toh rishta ban gaya hai.', 'Hum bhi ziddi hain.'] },
    { from: 10, lines: ['Itne refresh. Full drama chal raha hai.', 'Itni baar toh rishtedaar bhi nahi aate.'] },
    { from: 20, lines: ['Yeh toh daily soap ban gaya.', 'Ab isko chai pe bula lein kya?'] },
  ],
  checking: ['Refresh maar diya. Gaya kya?', 'Dil thaam ke...', 'Ek nazar maar lete hain.'],
  cleared: ['Gaya! Chalo wapas.', 'Ad gaya tel lene. Video dekho.', 'Nikal gaya. Shabaash.', 'Bina ad, full maza.'],
  gaveUp: ['Theek hai, is baar tu jeeta. Mute pe.', 'Chalo, bolne do. Kaun sun raha hai.'],
};

/** The packs that come with the extension, in the order they are offered. */
export const BUILT_IN_PACKS = [
  { id: 'mild', pack: DEFAULT_PACK, blurb: 'Dry and polite. The default.' },
  { id: 'british', pack: BRITISH_PACK, blurb: 'Tuts, queues and the kettle.' },
  { id: 'american', pack: AMERICAN_PACK, blurb: 'Sports commentary for ads.' },
  { id: 'edgy', pack: EDGY_PACK, blurb: 'Louder. Chronically online.' },
  { id: 'corporate', pack: CORPORATE_PACK, blurb: 'For people with too many meetings.' },
  { id: 'hinglish', pack: HINGLISH_PACK, blurb: 'Optional extra.' },
] as const;
