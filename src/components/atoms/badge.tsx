import { View } from 'react-native';

import { TONE_FILL, TONE_TEXT } from '@/components/primitives/classes';
import { Text } from '@/components/primitives/text';
import type { Tone } from '@/theme';

export type BadgeProps = { label: string; tone?: Tone };

/** Tier 1: a status capsule (stage, task status, due day, audit priority): the tone's ink on its own tint. */
export function Badge({ label, tone = 'neutral' }: BadgeProps) {
  return (
    <View className={`self-start rounded-full px-sm py-xxs ${TONE_FILL[tone]}`}>
      <Text variant="caption" tone={TONE_TEXT[tone]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}
