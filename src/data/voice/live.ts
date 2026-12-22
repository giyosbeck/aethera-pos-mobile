import type { TinyasrEvent } from './engine';

/**
 * Live voice-order text from tinyasr events: `done` = final words (a `commit` appends them), `open` = the words not
 * final yet (every `partial` replaces them). Pure, so the sheet and the tests share it.
 */
export type Heard = { done: string; open: string };

export const NOTHING_HEARD: Heard = { done: '', open: '' };

/** A hard cap, for a hall that never goes quiet. */
export const MAX_LISTEN_MS = 30_000;
/** After the last sentence is final, this much quiet ends listening by itself. */
export const QUIET_STOP_MS = 1_800;

export function parseEvents(json: string): TinyasrEvent[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as TinyasrEvent[]) : [];
  } catch {
    return [];
  }
}

const joined = (parts: readonly { text: string }[]) => parts.map((w) => w.text).join(' ');
const glue = (a: string, b: string) => (a === '' ? b : b === '' ? a : `${a} ${b}`);

export function applyEvents(heard: Heard, events: readonly TinyasrEvent[]): Heard {
  return events.reduce<Heard>((current, event) => {
    if (event.type === 'commit') return { done: glue(current.done, joined(event.words)), open: '' };
    if (event.type === 'partial') return { ...current, open: joined([...event.open, ...event.tail]) };
    return current;
  }, heard);
}

/** The uz-Latn model writes oʻ, gʻ, ch, sh as ö, ğ, ç, ş: shown in Uzbek spelling (the parser folds both). */
const UZ_SPELLING: readonly (readonly [RegExp, string])[] = [
  [/ö/g, 'oʻ'], [/Ö/g, 'Oʻ'], [/ğ/g, 'gʻ'], [/Ğ/g, 'Gʻ'], [/ç/g, 'ch'], [/Ç/g, 'Ch'], [/ş/g, 'sh'], [/Ş/g, 'Sh'],
];

export function toUzbekSpelling(text: string): string {
  return UZ_SPELLING.reduce((out, [pattern, spelled]) => out.replace(pattern, spelled), text);
}

/** Everything heard so far, as the waiter reads it. */
export const heardText = (heard: Heard): string => toUzbekSpelling(glue(heard.done, heard.open)).trim();

/** Listening ends by itself at the cap, or once the waiter said something, all of it is final and it stayed quiet. */
export function shouldStop(heard: Heard, startedAt: number, lastChangeAt: number, now: number): boolean {
  if (now - startedAt >= MAX_LISTEN_MS) return true;
  return heard.done !== '' && heard.open === '' && now - lastChangeAt >= QUIET_STOP_MS;
}
