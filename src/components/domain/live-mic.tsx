import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { Button } from '@/components/atoms/button';
import { Box, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { LOW_CPU, VOICE_LANG, type SpeechEngine } from '@/data/voice/engine';
import { applyEvents, heardText, NOTHING_HEARD, parseEvents, shouldStop, type Heard } from '@/data/voice/live';
import { useT, type Key } from '@/i18n';

type Phase = 'starting' | 'listening' | 'finishing';

const permissionMissing = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ERR_TINYASR_PERMISSION';

/**
 * Listens from mount, on the phone: the words show while the person speaks and what they give fills in under them.
 * «Toʻxtatish», a quiet pause after the last sentence, or the 30 s cap ends it and hands the text to the sheet.
 */
export function LiveMic({
  engine,
  preview,
  onText,
  onFail,
}: {
  engine: SpeechEngine;
  /** What the words heard so far already give (the dishes found, the products found, the number read). */
  preview: (text: string) => ReactNode;
  onText: (text: string) => void;
  onFail: (problem: Key) => void;
}) {
  const { t } = useT();
  const [phase, setPhase] = useState<Phase>('starting');
  const [heard, setHeard] = useState<Heard>(NOTHING_HEARD);
  const [seconds, setSeconds] = useState(0);
  const latest = useRef<Heard>(NOTHING_HEARD);
  const startedAt = useRef(0);
  const changedAt = useRef(0);
  const ended = useRef(false);
  /** Cleared when the sheet drops the mic: a stop that ends after that must not fill the next voice order. */
  const mounted = useRef(true);
  /** Set once this mic's own start is done: the words of a mic closed just before can still be on their way. */
  const listening = useRef(false);
  /** The timer and the app-state listener keep the first render's finish(); it reaches the newest callbacks here. */
  const report = useRef({ onText, onFail });
  useEffect(() => {
    report.current = { onText, onFail };
  });

  const finish = async () => {
    if (ended.current) return;
    ended.current = true;
    setPhase('finishing');
    let text = '';
    try {
      const last = await engine.stop();
      text = heardText(applyEvents(latest.current, parseEvents(last.json)));
    } catch {
      text = '';
    }
    if (!mounted.current) return;
    if (text === '') report.current.onFail('voice.failed');
    else report.current.onText(text);
  };

  useEffect(() => {
    // Every event counts, also those that arrive while stopping: the audio already heard is decoded before the end.
    const subscription = engine.addListener('onEvents', (payload) => {
      if (!listening.current) return;
      latest.current = applyEvents(latest.current, parseEvents(payload.json));
      changedAt.current = Date.now();
      setHeard(latest.current);
    });
    // A locked phone or another app in front pauses JS timers (no quiet stop, no 30 s cap) while the mic would stay
    // on: stop now and keep what was heard.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'background') void finish();
    });
    engine
      .start(VOICE_LANG, LOW_CPU)
      .then(() => {
        if (ended.current) return;
        listening.current = true;
        startedAt.current = Date.now();
        changedAt.current = startedAt.current;
        setPhase('listening');
      })
      .catch((error: unknown) => {
        ended.current = true;
        if (mounted.current) report.current.onFail(permissionMissing(error) ? 'voice.micDenied' : 'voice.failed');
      });
    return () => {
      mounted.current = false;
      subscription.remove();
      appState.remove();
      if (!ended.current) {
        ended.current = true;
        engine.stop().catch(() => undefined);
      }
    };
    // Start once, when the mic appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== 'listening') return undefined;
    const timer = setInterval(() => {
      const at = Date.now();
      setSeconds(Math.floor((at - startedAt.current) / 1000));
      if (shouldStop(latest.current, startedAt.current, changedAt.current, at)) void finish();
    }, 250);
    return () => clearInterval(timer);
    // finish() reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const text = heardText(heard);
  return (
    <Stack gap="sm">
      <Button
        title={phase === 'starting' ? t('voice.starting') : phase === 'finishing' ? t('voice.recognizing') : t('voice.stop', { s: seconds })}
        icon="mic"
        size="lg"
        variant="destructive"
        loading={phase !== 'listening'}
        onPress={() => void finish()}
        block
      />
      <Box radius="lg" p="md" gap="xs" bg="sunken" accessibilityLiveRegion="polite">
        <Text variant="body" tone={text === '' ? 'muted' : 'default'}>
          {text === '' ? t('voice.listening') : text}
        </Text>
      </Box>
      {preview(text)}
    </Stack>
  );
}
