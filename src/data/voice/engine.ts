import { requireOptionalNativeModule, type NativeModule } from 'expo';
import { requestRecordingPermissionsAsync } from 'expo-audio';

/**
 * On-device speech recognition: tinyasr inside the app (modules/tinyasr, GPL-3.0-or-later; Uzbek model only). Audio
 * never leaves the phone and no internet is needed. APKs up to 1.0.2 and iPhone apps before 1.0.5 have no engine, and a
 * phone whose CPU the library does not cover has none either: then there is no mic button and the waiter types.
 */

export type TinyasrWord = { text: string; start: number; end: number };

/** Events tinyasr returns from push / finish (modules/tinyasr/vendor/tinyasr/include/tinyasr.h). */
export type TinyasrEvent =
  | { type: 'commit'; words: TinyasrWord[] }
  | { type: 'partial'; open: TinyasrWord[]; tail: TinyasrWord[] }
  | { type: 'language'; lang: string }
  | { type: 'eou'; at: number; p: number };

/** What the native side sends: raw event JSON plus timing of the session so far (seconds). */
export type TinyasrPayload = { json: string; final: boolean; audio: number; compute: number; finishMs?: number };

declare class TinyasrModule extends NativeModule<{ onEvents: (payload: TinyasrPayload) => void }> {
  isAvailable(): boolean;
  loadModel(): Promise<{ ms: number; threads: number; langs: string[] }>;
  /** Live session from the microphone (loads the model first if needed). */
  start(langs: string, lowCpu: boolean): Promise<void>;
  /** Ends the session: its last events. */
  stop(): Promise<TinyasrPayload>;
}

export type SpeechEngine = TinyasrModule;

/** Uzbek in Latin script only: one full-context pass, and the parser reads Latin. The model's other codes (en,
 * uz-Latin-Russian, uz-Cyrl) would each add a pass and may switch the script mid-order. */
export const VOICE_LANG = 'uz-Latn';
/** Waiters' phones are often cheap: live re-decodes greedy, the end of a sentence with the full beam. */
export const LOW_CPU = true;

/** The engine, or null when this binary has none. */
export function speechEngine(): SpeechEngine | null {
  const engine = requireOptionalNativeModule<SpeechEngine>('Tinyasr');
  try {
    return engine?.isAvailable() ? engine : null;
  } catch {
    return null;
  }
}

/** Asks for the microphone. False when the waiter says no: the waiter types. */
export async function micAllowed(): Promise<boolean> {
  try {
    return (await requestRecordingPermissionsAsync()).granted;
  } catch {
    return false;
  }
}
