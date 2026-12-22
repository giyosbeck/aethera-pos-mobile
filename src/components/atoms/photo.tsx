import { useState } from 'react';
import { Image, type ImageSourcePropType } from 'react-native';

import { Icon } from '@/components/atoms/icon';
import { Box } from '@/components/primitives/box';

type PhotoProps = { source: ImageSourcePropType; label: string; onError?: () => void };

/**
 * Tier 1: a picture across its card (a dish on the «Menyu» phone), shape `aspect-dish`, cropped to fill. The frame
 * takes the card's width and the shape; the picture fills the frame (React Native sizes a bundled picture by its pixels
 * as points, which ran past the card when the picture itself carried the size). A picture that fails to load calls
 * `onError`: the caller drops it and shows the text alone, never an empty box.
 */
export function Photo({ source, label, onError }: PhotoProps) {
  return (
    <Box radius="md" bg="sunken" className="aspect-dish self-stretch overflow-hidden">
      <Image
        source={source}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        resizeMode="cover"
        onError={onError}
        className="h-full w-full"
      />
    </Box>
  );
}

/** What tells two photos apart: the address (its `?v=` changes with the photo), or a bundled picture's number. */
const keyOf = (source: ImageSourcePropType): string =>
  typeof source === 'number' ? String(source) : 'uri' in source ? (source.uri ?? '') : JSON.stringify(source);

/**
 * Tier 1: a dish's photo beside its name in a list (the waiter's menu, the bill, the stop-list, voice lines). No photo →
 * nothing at all, so the row is exactly as it was before photos. When the menu says there is one, the square is there
 * from the start, so the row never grows when the picture arrives; a picture that does not come (offline, 403, 404)
 * leaves the square with a dish sign — no message, no jump — and a new photo (another `?v=`) is tried again. The kassa
 * sends up to 1000 px: decoded at the square's size, not kept full-size in memory.
 */
export function DishThumb({ source, label }: { source: ImageSourcePropType | null; label: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!source) return null;
  const key = keyOf(source);
  return (
    <Box radius="md" bg="sunken" align="center" justify="center" className="h-dish-thumb w-dish-thumb overflow-hidden">
      {failed === key ? (
        <Icon name="dish" tone="faint" />
      ) : (
        <Image
          source={source}
          accessible
          accessibilityRole="image"
          accessibilityLabel={label}
          resizeMode="cover"
          resizeMethod="resize"
          onError={() => setFailed(key)}
          className="h-full w-full"
        />
      )}
    </Box>
  );
}
