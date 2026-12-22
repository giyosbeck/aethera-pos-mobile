import { useEffect, useRef, useState } from 'react';
import { Image } from 'react-native';

import { Box } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';

type ClipFrameProps = {
  uri: string;
  label: string;
  caption: string;
  failedText: string;
  loadingText: string;
  /** Remote (pos-cloud): the session's headers ride on the picture request. */
  headers?: Record<string, string>;
  /**
   * Remote: tries again this many times, a few seconds apart, before saying it failed — the cloud answers 429
   * `clip_busy` while it is still pulling the series off the camera (an Image error carries no status to tell).
   */
  retries?: number;
};

const RETRY_MS = 4000;

/**
 * Tier 2: a camera GIF across the screen. The frame keeps the camera's 16:9 shape from the start, so nothing jumps
 * when the picture arrives; the whole picture is shown (`contain`), never cropped — it is evidence. The APK's Fresco
 * plays GIFs (no new native module). A picture that does not come says so in the frame; a new address tries again.
 */
export function ClipFrame({ uri, label, caption, failedText, loadingText, headers, retries = 0 }: ClipFrameProps) {
  const [state, setState] = useState<{ uri: string; phase: 'loading' | 'shown' | 'failed'; attempt: number }>({ uri, phase: 'loading', attempt: 0 });
  const current = state.uri === uri ? state : { uri, phase: 'loading' as const, attempt: 0 };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const failed = () => {
    if (current.attempt >= retries) return setState({ uri, phase: 'failed', attempt: current.attempt });
    timer.current = setTimeout(() => setState({ uri, phase: 'loading', attempt: current.attempt + 1 }), RETRY_MS);
  };
  return (
    <Box gap="xs">
      <Box radius="md" bg="sunken" align="center" justify="center" className="aspect-clip self-stretch overflow-hidden">
        {current.phase === 'failed' ? (
          <Box p="lg">
            <Text variant="footnote" tone="muted" align="center">
              {failedText}
            </Text>
          </Box>
        ) : (
          <Image
            // A new attempt mounts a new picture, so the request is really sent again.
            key={current.attempt}
            source={headers ? { uri, headers } : { uri }}
            accessible
            accessibilityRole="image"
            accessibilityLabel={label}
            resizeMode="contain"
            onLoad={() => setState({ uri, phase: 'shown', attempt: current.attempt })}
            onError={failed}
            className="h-full w-full"
          />
        )}
        {current.phase === 'loading' ? (
          <Box className="absolute">
            <Text variant="footnote" tone="muted">
              {loadingText}
            </Text>
          </Box>
        ) : null}
      </Box>
      <Text variant="footnote" tone="muted" align="center">
        {caption}
      </Text>
    </Box>
  );
}
