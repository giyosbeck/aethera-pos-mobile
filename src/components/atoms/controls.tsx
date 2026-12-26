import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { useTap } from '@/theme/plain';

import { Icon, type IconName } from './icon';
import { Pressable } from './pressable';

export type ChipProps = { label: string; selected?: boolean; onPress: () => void; large?: boolean; icon?: IconName };

/** Tier 1: one filter / tab pill (menu categories, kitchen stations, hall zones). */
export function Chip({ label, selected, onPress, large, icon }: ChipProps) {
  const tap = useTap();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      className={`items-center justify-center rounded-full px-lg ${large ? 'min-h-kitchen-button px-xl' : tap.min} ${
        selected ? 'bg-accent' : 'bg-surface-sunken'
      }`}
    >
      <Row gap="xs">
        {icon ? <Icon name={icon} size="sm" tone={selected ? 'onAccent' : 'default'} /> : null}
        <Text variant={large ? 'kitchen-note' : 'section'} tone={selected ? 'onAccent' : 'default'} numberOfLines={1}>
          {label}
        </Text>
      </Row>
    </Pressable>
  );
}

export type StepperProps = {
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
  label: string;
  /** The number as shown, when it is not a plain integer (e.g. «1:30» for 90 minutes). */
  display?: string;
};

/** Tier 1: − n + for guests and quantities; 48-point targets. */
export function Stepper({ value, min = 1, max = 99, onChange, label, display }: StepperProps) {
  return (
    <Row gap="md" accessibilityLabel={label}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} −`}
        disabled={value <= min}
        onPress={() => onChange(value - 1)}
        className="h-control w-control items-center justify-center rounded-md bg-surface-sunken"
      >
        <Icon name="remove" size="lg" />
      </Pressable>
      <Text variant="hero" tabular className="min-w-tap" align="center">
        {display ?? value}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} +`}
        disabled={value >= max}
        onPress={() => onChange(value + 1)}
        className="h-control w-control items-center justify-center rounded-md bg-surface-sunken"
      >
        <Icon name="add" size="lg" />
      </Pressable>
    </Row>
  );
}

export type IconButtonProps = { icon: IconName; label: string; onPress: () => void; badge?: number };

/** Tier 1: a 44-point glyph button with an optional count bubble (ready dishes). */
export function IconButton({ icon, label, onPress, badge }: IconButtonProps) {
  const tap = useTap();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className={`${tap.high} flex-row items-center justify-center gap-xs rounded-full bg-surface-sunken px-sm`}
    >
      <Icon name={icon} size="md" />
      {badge ? (
        <Text variant="caption" tone="success" tabular>
          {badge}
        </Text>
      ) : null}
    </Pressable>
  );
}
