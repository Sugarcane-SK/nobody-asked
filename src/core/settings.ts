// User settings and which roast pack is active. Pure parsing; storage is in storage.ts.

import {
  BUILT_IN_PACKS,
  DEFAULT_PACK,
  LIMITS,
  hasVisibleText,
  parseStoredPack,
  stripControlChars,
  type RoastPack,
} from './roasts';

export type PackChoice = 'mild' | 'british' | 'american' | 'edgy' | 'corporate' | 'hinglish' | 'custom';
/** How the extension's own pages look. 'auto' = the same as the browser. Light by default. */
export type Theme = 'auto' | 'light' | 'dark';
export type CardStyle = 'receipt' | 'classic' | 'minimal';
/**
 * What happens when an ad shows. 'refresh' = mute, cover, reload and resume until it is gone (the
 * default). 'cover' = mute and cover it until it ends by itself; the page is never reloaded.
 */
export type Mode = 'refresh' | 'cover';
/** What happens to an ad while the player is in full screen, where a reload would leave full screen. */
export type FullScreenChoice = 'cover' | 'refresh';

/** Choices offered for the reload ceiling. 40 keeps "refresh until it is gone", the default. */
export const RELOAD_LIMITS = [5, 10, 20, 40] as const;

/**
 * How long to wait before refreshing: 'read' (the default) waits as long as the roast on the cover takes to read, 3 to 5 s;
 * or a fixed wait. ('test', which tried each fixed wait in turn, was replaced by 'read' on 2026-12-18.)
 */
export type RefreshWait = 'read' | 0 | 500 | 1000 | 2000;
export const WAIT_LENGTHS = [0, 500, 1000, 2000] as const;

export interface Settings {
  refreshWait: RefreshWait;
  /** Master switch. Off = the extension does nothing at all. */
  enabled: boolean;
  theme: Theme;
  mode: Mode;
  /** 'cover' = stay in full screen: mute and cover the ad (the default). 'refresh' = reload anyway. */
  inFullScreen: FullScreenChoice;
  /** Count and log ads seen in Incognito windows. Off by default; Firefox never does. */
  countPrivate: boolean;
  packChoice: PackChoice;
  /** A short chirp when an ad is dodged. Off by default. */
  sound: boolean;
  /** Stop refreshing after this many tries, and keep the ad muted and covered. */
  maxReloads: number;
  /** Design of the shareable stats card. */
  cardStyle: CardStyle;
  /** Optional extras on the share card. The ads-dodged count and the sign-off are always there. */
  cardDate: boolean;
  cardAdTime: boolean;
  cardRefreshes: boolean;
  cardLongest: boolean;
  cardGaveUp: boolean;
  /** A roast line the user picked, or '' for none; and where it goes. */
  cardRoast: string;
  roastOnCard: boolean;
  roastInText: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  theme: 'light',
  mode: 'refresh',
  inFullScreen: 'cover',
  countPrivate: false,
  refreshWait: 'read',
  packChoice: 'mild',
  sound: false,
  maxReloads: 40,
  cardStyle: 'receipt',
  cardDate: false,
  cardAdTime: true,
  cardRefreshes: true,
  cardLongest: true,
  cardGaveUp: true,
  cardRoast: '',
  roastOnCard: true,
  roastInText: true,
};

const CHOICES: readonly string[] = [...BUILT_IN_PACKS.map((p) => p.id), 'custom'];
const CARD_STYLES: readonly string[] = ['receipt', 'classic', 'minimal'];

/**
 * The stored card roast. Same rules as a pack line: one line, not too long, no control characters.
 * Too long or holding a C0 control is none, as before. The controls the rules newly refuse (C1,
 * line separators) are stripped so a roast that was saved stays, and one that shows as nothing is none.
 */
function storedCardRoast(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > LIMITS.line || /[\u0000-\u001f\u007f]/.test(raw)) return '';
  const roast = stripControlChars(raw);
  return hasVisibleText(roast) ? roast : '';
}

/** Lenient: each field is taken if valid, otherwise defaulted. Never throws. */
export function parseSettings(raw: unknown): Settings {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_SETTINGS;
  const o = raw as Record<string, unknown>;
  const choice = o['packChoice'];
  const flag = (key: 'cardDate' | 'cardAdTime' | 'cardRefreshes' | 'cardLongest' | 'cardGaveUp' | 'roastOnCard' | 'roastInText'): boolean => {
    const v = o[key];
    return typeof v === 'boolean' ? v : DEFAULT_SETTINGS[key];
  };
  return {
    enabled: typeof o['enabled'] === 'boolean' ? o['enabled'] : DEFAULT_SETTINGS.enabled,
    theme: o['theme'] === 'auto' || o['theme'] === 'dark' ? o['theme'] : 'light',
    mode: o['mode'] === 'cover' ? 'cover' : DEFAULT_SETTINGS.mode,
    inFullScreen: o['inFullScreen'] === 'refresh' ? 'refresh' : DEFAULT_SETTINGS.inFullScreen,
    countPrivate: o['countPrivate'] === true,
    refreshWait: (WAIT_LENGTHS as readonly unknown[]).includes(o['refreshWait']) ? (o['refreshWait'] as RefreshWait) : 'read',
    packChoice:
      typeof choice === 'string' && CHOICES.includes(choice)
        ? (choice as PackChoice)
        : DEFAULT_SETTINGS.packChoice,
    sound: typeof o['sound'] === 'boolean' ? o['sound'] : DEFAULT_SETTINGS.sound,
    maxReloads: (RELOAD_LIMITS as readonly unknown[]).includes(o['maxReloads'])
      ? (o['maxReloads'] as number)
      : DEFAULT_SETTINGS.maxReloads,
    cardStyle:
      typeof o['cardStyle'] === 'string' && CARD_STYLES.includes(o['cardStyle'])
        ? (o['cardStyle'] as CardStyle)
        : DEFAULT_SETTINGS.cardStyle,
    cardDate: flag('cardDate'),
    cardAdTime: flag('cardAdTime'),
    cardRefreshes: flag('cardRefreshes'),
    cardLongest: flag('cardLongest'),
    cardGaveUp: flag('cardGaveUp'),
    cardRoast: storedCardRoast(o['cardRoast']),
    roastOnCard: flag('roastOnCard'),
    roastInText: flag('roastInText'),
  };
}

/**
 * Storage is untrusted input too: a saved custom pack must pass the validator to be used. It is the
 * stored-pack validator, which cleans text that only newer rules refuse rather than losing the pack.
 */
export function parseCustomPack(raw: unknown): RoastPack | null {
  if (raw === undefined || raw === null) return null;
  const result = parseStoredPack(raw);
  return result.ok ? result.pack : null;
}

/** The pack to actually use. 'custom' with no valid saved pack falls back to the mild default. */
export function resolvePack(settings: Settings, custom: RoastPack | null): RoastPack {
  if (settings.packChoice === 'custom') return custom ?? DEFAULT_PACK;
  return BUILT_IN_PACKS.find((p) => p.id === settings.packChoice)?.pack ?? DEFAULT_PACK;
}
