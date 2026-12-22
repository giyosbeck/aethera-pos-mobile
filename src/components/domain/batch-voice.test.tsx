import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Button } from '@/components/atoms/button';
import { Text } from '@/components/primitives/text';
import type { Product } from '@/data/contract';
import type { TinyasrEvent, TinyasrPayload } from '@/data/voice/engine';
import { I18nProvider, translate } from '@/i18n';

import { BatchPieces, BatchVoiceView, useBatchVoice } from './batch-voice';

// The first test of this file renders the whole voice sheet on a cold Jest cache: on a loaded Mac that alone took over
// the default 5 s (PM 2026-12-20, first of six runs failed, the next five passed). A slow machine, not a logic race.
jest.setTimeout(30_000);

/**
 * Zagotovka by voice (owner 2026-12-10), as the cook meets it: speak, check what came back, pick between look-alikes;
 * then say the portions. A guess never reaches the batch: a tie waits for the cook, a count that is not one number
 * fills nothing.
 */

const payload = (events: TinyasrEvent[]): TinyasrPayload => ({ json: JSON.stringify(events), final: false, audio: 0, compute: 0 });
const commit = (...texts: string[]): TinyasrEvent => ({
  type: 'commit',
  words: texts.map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.3 })),
});

/** A stand-in for the phone's engine: starts at once, gives back nothing more on stop. */
function fakeEngine() {
  const listeners = new Set<(p: TinyasrPayload) => void>();
  const engine = {
    isAvailable: () => true,
    loadModel: jest.fn(),
    addListener: jest.fn((_event: string, listener: (p: TinyasrPayload) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    }),
    start: jest.fn(() => Promise.resolve()),
    stop: jest.fn(() => Promise.resolve(payload([]))),
  };
  return { engine, emit: (events: TinyasrEvent[]) => listeners.forEach((listener) => listener(payload(events))) };
}

let mockEngine: ReturnType<typeof fakeEngine>['engine'] | null = null;
let mockMicAllowed = true;
jest.mock('@/data/voice/engine', () => ({
  VOICE_LANG: 'uz-Latn',
  LOW_CPU: true,
  speechEngine: () => mockEngine,
  micAllowed: () => Promise.resolve(mockMicAllowed),
}));

let fake: ReturnType<typeof fakeEngine>;
beforeEach(() => {
  fake = fakeEngine();
  mockEngine = fake.engine;
  mockMicAllowed = true;
});

const uz = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate('uz', key, params);
const products: Product[] = [
  { id: 'p1', name: 'Mol goʻshti', unit: 'kg' },
  { id: 'p2', name: 'Qoʻy goʻshti', unit: 'kg' },
  { id: 'p3', name: 'Kartoshka', unit: 'kg' },
];
const metrics = { frame: { x: 0, y: 0, width: 400, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (node: React.ReactNode) => (
  <SafeAreaProvider initialMetrics={metrics}>
    <I18nProvider>{node}</I18nProvider>
  </SafeAreaProvider>
);

/** The voice step, and what «Roʻyxatga qoʻshish» would put into the form. */
function VoiceStep() {
  const voice = useBatchVoice(products);
  return (
    <>
      <BatchVoiceView voice={voice} products={products} />
      <Text variant="body">{`confirmed: ${voice.confirmed.map((l) => `${l.name} ${l.qty}`).join(' | ')}`}</Text>
      {/* What the screen does each time «Gapirib qoʻshish» opens the step. */}
      <Button title="reopen" onPress={voice.reset} />
    </>
  );
}

function PiecesStep() {
  const [pieces, setPieces] = useState('');
  return (
    <>
      <BatchPieces value={pieces} invalid={false} onChange={setPieces} />
      <Text variant="body">{`pieces: ${pieces}`}</Text>
    </>
  );
}

/** Opens the mic, says the words, stops: what the phone would hand over after the quiet pause. */
async function say(button: string, ...words: string[]) {
  await fireEvent.press(screen.getByText(button));
  await waitFor(() => expect(screen.getByText(uz('voice.stop', { s: 0 }))).toBeTruthy());
  await act(() => fake.emit([commit(...words)]));
  await fireEvent.press(screen.getByText(uz('voice.stop', { s: 0 })));
  await waitFor(() => expect(screen.queryByText(uz('voice.stop', { s: 0 }))).toBeNull());
}

describe('Zagotovka voice step', () => {
  it('adds a clear product at once and holds «goʻsht» (two meats) until the cook picks one, with the amount said', async () => {
    await render(wrap(<VoiceStep />));
    await say(uz('voice.speak'), 'Besh', 'kilo', 'goʻsht,', 'ikki', 'kilo', 'kartoshka.');
    expect(screen.getByText('confirmed: Kartoshka 2')).toBeTruthy();
    expect(screen.getByText(uz('voice.ambiguous', { text: 'gosht' }))).toBeTruthy();
    await fireEvent.press(screen.getByText('Mol goʻshti'));
    expect(screen.getByText('confirmed: Mol goʻshti 5 | Kartoshka 2')).toBeTruthy();
  });

  it('nothing on the list heard: «Tushunmadim», no lines, the mic is offered again', async () => {
    await render(wrap(<VoiceStep />));
    await say(uz('voice.speak'), 'Tulini', 'tez', 'zona.');
    expect(screen.getByText(uz('voice.failed'))).toBeTruthy();
    expect(screen.getByText('confirmed: ')).toBeTruthy();
    expect(screen.getByText(uz('voice.speak'))).toBeTruthy();
  });

  it('a refused mic says so, and the next time the step opens the mic is offered again (never a dead end)', async () => {
    mockMicAllowed = false;
    await render(wrap(<VoiceStep />));
    await fireEvent.press(screen.getByText(uz('voice.speak')));
    await waitFor(() => expect(screen.getByText(uz('voice.micDenied'))).toBeTruthy());
    expect(screen.queryByText(uz('voice.speak'))).toBeNull();
    await fireEvent.press(screen.getByText('reopen'));
    expect(screen.getByText(uz('voice.speak'))).toBeTruthy();
    expect(screen.queryByText(uz('voice.micDenied'))).toBeNull();
  });

  it('a second go adds to the list; a removed line is gone', async () => {
    await render(wrap(<VoiceStep />));
    await say(uz('voice.speak'), 'Ikki', 'kilo', 'kartoshka.');
    await say(uz('batch.speakMore'), 'Mol', 'goʻshti', 'uch', 'kilo.');
    expect(screen.getByText('confirmed: Kartoshka 2 | Mol goʻshti 3')).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText(uz('batch.removeLine'))[0]!);
    expect(screen.getByText('confirmed: Mol goʻshti 3')).toBeTruthy();
  });
});

describe('«Necha porsiya chiqdi?» by voice', () => {
  it('fills the field with the number said, and with nothing when it was not one number', async () => {
    await render(wrap(<PiecesStep />));
    await say(uz('batch.sayPieces'), '120.');
    expect(screen.getByText('pieces: 120')).toBeTruthy();
    await say(uz('batch.sayPieces'), 'Yuz', 'yigirma,', 'yoʻq,', 'yuz', 'oʻttiz.');
    expect(screen.getByText(uz('voice.failed'))).toBeTruthy();
    expect(screen.getByText('pieces: 120')).toBeTruthy();
  });
});
