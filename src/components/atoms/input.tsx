import { Platform, StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { Text } from '@/components/primitives/text';
import { useTheme } from '@/theme';
import { PLAIN_MAX_FONT_SCALE, usePlain } from '@/theme/plain';

import { Icon } from './icon';
import { Pressable } from './pressable';

export type InputProps = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  /** Required: placeholders vanish once typed and are not a label. */
  accessibilityLabel: string;
  /** The big entry style: phone numbers and codes (22 pt semibold, tabular digits). */
  large?: boolean;
  invalid?: boolean;
  /** No fill and no frame of its own: the field sits inside a control that draws them (the chat composer's pill). */
  bare?: boolean;
};

/**
 * Tier 1: the one text control: a single sunken field, control height (52), radius md with a continuous curve. No
 * card around it, no box inside a box.
 */
export function Input({ large, invalid, bare, multiline, ...rest }: InputProps) {
  const { colors, scheme } = useTheme();
  const plain = usePlain();
  return (
    <TextInput
      multiline={multiline}
      placeholderTextColor={colors['label-tertiary']}
      selectionColor={colors.accent}
      keyboardAppearance={scheme}
      className={[
        bare ? 'min-h-tap px-xs text-label' : 'min-h-control rounded-md bg-surface-sunken px-md text-label',
        // A browser draws its square focus ring inside the composer's pill; the caret already shows the focus there.
        bare && Platform.OS === 'web' ? 'outline-none' : '',
        large ? 'text-input tabular-nums' : 'text-body',
        multiline ? (bare ? 'py-sm' : 'py-md') : '',
        invalid ? 'border border-danger' : '',
      ].join(' ')}
      style={styles.curve}
      textAlignVertical={multiline ? 'top' : 'center'}
      maxFontSizeMultiplier={plain ? PLAIN_MAX_FONT_SCALE : undefined}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({ curve: { borderCurve: 'continuous' } });

export type SelectFieldProps = { accessibilityLabel: string; value: string; placeholder: string; onPress: () => void };

/** Tier 1: a field that opens a list instead of the keyboard (a value that must come from the kassa) — looks like Input. */
export function SelectField({ accessibilityLabel, value, placeholder, onPress }: SelectFieldProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className="min-h-control flex-row items-center gap-sm rounded-md bg-surface-sunken px-md"
    >
      <Text variant="body" tone={value ? 'default' : 'faint'} numberOfLines={1} className="flex-1">
        {value || placeholder}
      </Text>
      <Icon name="chevron" size="sm" tone="faint" />
    </Pressable>
  );
}
