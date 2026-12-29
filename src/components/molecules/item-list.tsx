import type { ReactElement, ReactNode } from 'react';
import { FlatList, StyleSheet } from 'react-native';

import { Stack } from '@/components/primitives/box';
import { sizes, spacing } from '@/theme';

type ItemListProps<T> = {
  items: readonly T[];
  keyOf: (item: T) => string;
  /** Above the rows, scrolling with them (an error banner, an empty state); null = nothing. */
  top?: ReactNode;
  /** A `Fab` stands over the list: the last row can be scrolled clear of it. */
  underFab?: boolean;
  children: (item: T) => ReactElement;
};

/**
 * Tier 2: a long list as a screen's body (`Screen scroll={false}`), with the screen's own padding and gaps, that mounts
 * only the rows near what is on screen — so a row's photo is fetched only when the row comes close (the waiter's menu:
 * about 150 dishes, 50–65 photos). Rows can be tapped while the keyboard is up (the menu's search).
 */
export function ItemList<T>({ items, keyOf, top, underFab, children }: ItemListProps<T>) {
  return (
    <FlatList
      data={items}
      keyExtractor={keyOf}
      renderItem={({ item }) => children(item)}
      ListHeaderComponent={top ? <Stack gap="lg">{top}</Stack> : undefined}
      style={styles.list}
      contentContainerStyle={underFab ? [styles.content, styles.underFab] : styles.content}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={12}
      maxToRenderPerBatch={8}
      windowSize={5}
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxxl },
  underFab: { paddingBottom: sizes.fab + spacing.lg * 2 },
});
