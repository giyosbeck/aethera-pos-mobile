import { Button } from '@/components/atoms/button';
import { Icon, type IconName } from '@/components/atoms/icon';
import { Row, Stack } from '@/components/primitives/box';
import { TONE_FILL, TONE_TEXT } from '@/components/primitives/classes';
import { Text } from '@/components/primitives/text';
import type { Tone } from '@/theme';

export type BannerProps = {
  message: string;
  tone: Tone;
  icon?: IconName;
  large?: boolean;
  action?: { title: string; onPress: () => void };
  /** The action on its own line under the message: for a long title, which beside the text squeezes it to a column. */
  stacked?: boolean;
};

/** Tier 2: a full-width strip pinned under the header (offline, demo). Announced to screen readers when it appears. */
export function Banner({ message, tone, icon = 'alert', large, action, stacked }: BannerProps) {
  const button = action ? <Button title={action.title} size="sm" variant="primary" onPress={action.onPress} /> : null;
  return (
    <Stack gap="sm" px="lg" py={large ? 'md' : 'sm'} className={TONE_FILL[tone]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Row gap="sm" testID="banner-line">
        <Icon name={icon} size={large ? 'lg' : 'md'} tone={TONE_TEXT[tone]} />
        <Text variant={large ? 'kitchen-note' : 'section'} tone={TONE_TEXT[tone]} shrink className="flex-1">
          {message}
        </Text>
        {stacked ? null : button}
      </Row>
      {stacked ? button : null}
    </Stack>
  );
}
