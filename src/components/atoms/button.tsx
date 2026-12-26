import { ActivityIndicator, StyleSheet } from 'react-native';

import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { useTheme, type TextTone } from '@/theme';
import { usePlain } from '@/theme/plain';

import { Icon, toneColor, type IconName } from './icon';
import { Pressable } from './pressable';

export type ButtonVariant = 'primary' | 'secondary' | 'tinted' | 'ghost' | 'destructive' | 'success' | 'warning';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'kitchen';

const FILL: Record<ButtonVariant, string> = {
  primary: 'bg-accent',
  secondary: 'bg-surface-sunken',
  tinted: 'bg-accent/15',
  ghost: 'bg-transparent',
  destructive: 'bg-danger/15',
  success: 'bg-success',
  warning: 'bg-warning',
};
const INK: Record<ButtonVariant, TextTone> = {
  primary: 'onAccent',
  secondary: 'default',
  tinted: 'accent',
  ghost: 'accent',
  destructive: 'danger',
  success: 'onAccent',
  warning: 'onAccent',
};
const SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-tap px-md py-xs',
  md: 'min-h-control px-lg py-sm',
  lg: 'min-h-control px-xl py-md',
  kitchen: 'min-h-kitchen-button px-xl py-md',
};

export type ButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the container's width. */
  block?: boolean;
  accessibilityLabel?: string;
  testID?: string;
};

/** Tier 1: a labelled button. While loading it keeps its label for screen readers and blocks repeat presses. */
export function Button({
  title, onPress, variant = 'primary', size = 'md', icon, loading, disabled, block, accessibilityLabel, testID,
}: ButtonProps) {
  const { colors } = useTheme();
  const plain = usePlain();
  // Plain mode has no small buttons: every one is the 52-point control.
  const height = SIZE[size === 'sm' && plain ? 'md' : size];
  const ink = INK[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ busy: Boolean(loading) }}
      disabled={disabled || loading}
      onPress={onPress}
      feedback={variant === 'primary' ? 'light' : 'selection'}
      className={`items-center justify-center rounded-md ${FILL[variant]} ${height} ${block ? 'self-stretch' : ''}`}
      style={styles.curve}
    >
      <Row gap="sm" justify="center">
        {loading ? <ActivityIndicator color={toneColor(colors, ink)} /> : icon ? <Icon name={icon} size={size === 'kitchen' ? 'lg' : 'sm'} tone={ink} /> : null}
        <Text
          variant={size === 'kitchen' ? 'kitchen-body' : size === 'sm' ? 'subhead' : 'headline'}
          tone={ink}
          numberOfLines={2}
          align="center"
          // Plain mode: a long label at a large text size gives way to its glyph instead of pushing it to the edge.
          className={plain ? 'shrink' : undefined}
        >
          {title}
        </Text>
      </Row>
    </Pressable>
  );
}

const styles = StyleSheet.create({ curve: { borderCurve: 'continuous' } });
