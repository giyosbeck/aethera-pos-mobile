import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { Icon, type IconName } from '@/components/atoms/icon';
import { Pressable } from '@/components/atoms/pressable';
import { Box, Stack, type BoxProps } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { spacing } from '@/theme';

/** Tier 2: the grouping unit — surface, radius lg, padding lg. Tappable when `onPress` is given. */
export function Card({ children, onPress, accessibilityLabel, className, ...rest }: BoxProps & { onPress?: () => void }) {
  if (!onPress) {
    return (
      <Box bg="surface" radius="lg" p="lg" gap="sm" className={className} {...rest}>
        {children}
      </Box>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} className={`rounded-lg bg-surface p-lg gap-sm ${className ?? ''}`}>
      {children}
    </Pressable>
  );
}

/** Tier 2: never a blank screen — an icon, one line of what to do next, and optionally the action. */
export function EmptyState({ icon, message, action }: { icon: IconName; message: string; action?: ReactNode }) {
  return (
    <Stack align="center" justify="center" gap="lg" p="xxl" flex>
      <Icon name={icon} size="xl" tone="faint" />
      <Text variant="body" tone="muted" align="center">
        {message}
      </Text>
      {action}
    </Stack>
  );
}

/** Tier 2: a horizontal strip of chips (categories, stations, zones): scrolls sideways only. */
export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export type BarAction = { icon: IconName; label: string; onPress: () => void };

/**
 * Tier 2: a screen's few secondary actions as equal buttons, each an icon over its short name (a bare glyph in the
 * header left cooks guessing). Pinned under the header; the word shrinks rather than wraps on a narrow phone.
 */
export function ActionBar({ actions }: { actions: readonly BarAction[] }) {
  return (
    <Box direction="row" gap="sm" px="lg" py="xs">
      {actions.map((action) => (
        <Pressable
          key={action.label}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={action.onPress}
          className="min-h-control flex-1 items-center justify-center gap-xxs rounded-md bg-surface-sunken px-xs py-xs"
        >
          <Icon name={action.icon} size="md" />
          <Text variant="caption" align="center" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {action.label}
          </Text>
        </Pressable>
      ))}
    </Box>
  );
}

export type HubTileProps = { icon: IconName; title: string; note: string; onPress?: () => void };

/** Tier 2: one entry of a home hub — icon, name, one line of what it is. Without `onPress` it is shown inert (the note says why). */
export function HubTile({ icon, title, note, onPress }: HubTileProps) {
  return (
    <Card onPress={onPress} accessibilityLabel={title}>
      <Box direction="row" align="center" gap="md">
        <Box bg="sunken" radius="md" align="center" justify="center" className="h-tile-md w-tile-md">
          <Icon name={icon} size="md" tone={onPress ? 'default' : 'faint'} />
        </Box>
        <Box flex shrink>
          <Text variant="headline" tone={onPress ? 'default' : 'muted'}>
            {title}
          </Text>
          <Text variant="footnote" tone="muted">
            {note}
          </Text>
        </Box>
        {onPress ? <Icon name="chevron" size="sm" tone="faint" /> : null}
      </Box>
    </Card>
  );
}

/** Tier 2: a section title over a group of cards. */
export function SectionTitle({ title, trailing }: { title: string; trailing?: ReactNode }) {
  return (
    <Box direction="row" justify="space-between" align="center" px="xs">
      <Text variant="section" tone="muted">
        {title}
      </Text>
      {trailing}
    </Box>
  );
}

// A horizontal ScrollView grows to fill a column by default: the strip keeps only its chips' height.
const styles = StyleSheet.create({ strip: { flexGrow: 0, flexShrink: 0 }, chips: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm } });
