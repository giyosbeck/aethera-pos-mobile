import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, type ImageSourcePropType } from 'react-native';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Photo } from '@/components/atoms/photo';
import { Card } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { baseUrlOf } from '@/data/connect-link';
import type { Category, MenuItem } from '@/data/contract';
import { useSession } from '@/data/session';
import { useUpdateInfo } from '@/data/updates';
import { useT } from '@/i18n';
import { spacing } from '@/theme';

/**
 * Tier 3: one dish on a menu device (it is handed to guests): its photo when the kassa has one, the name and
 * every portion's price in large type (`large`: a tablet held at arm's length, the kitchen sizes). Read-only. A sold-out
 * dish stays, struck through with «Tugagan». A photo that does not load leaves the text card; give the card a key with
 * the photo's path so a new photo is tried again.
 */
export function DishCard({ item, photo, large }: { item: MenuItem; photo: ImageSourcePropType | null; large?: boolean }) {
  const { t, sum, nameOf } = useT();
  const [broken, setBroken] = useState(false);
  const stopped = item.stopped === true;
  const name = nameOf(item);
  return (
    <Card accessibilityLabel={stopped ? `${name} — ${t('menu.stopped')}` : name}>
      {photo && !broken ? <Photo source={photo} label={name} onError={() => setBroken(true)} /> : null}
      <Row gap="sm" align="flex-start">
        <Text variant={large ? 'kitchen-title' : 'title'} strike={stopped} shrink className="flex-1">
          {name}
        </Text>
        {stopped ? <Badge label={t('menu.stopped')} tone="danger" /> : null}
      </Row>
      {item.portions.map((portion) => (
        <Row key={portion.id} gap="md" justify="space-between">
          <Text variant={large ? 'kitchen-note' : 'callout'} tone="muted" shrink>
            {portion.label}
          </Text>
          <Text variant={large ? 'kitchen-body' : 'title'} tone={stopped ? 'muted' : 'accent'} tabular>
            {sum(portion.price)}
          </Text>
        </Row>
      ))}
    </Card>
  );
}

/** Tier 3: a wide screen's category rail (a tablet): the categories one under another, the shown one filled. */
export function MenuRail({ categories, current, onPick }: { categories: Category[]; current: string | undefined; onPick: (id: string) => void }) {
  const { nameOf } = useT();
  return (
    <Box className="w-menu-rail">
      <ScrollView contentContainerStyle={styles.rail} showsVerticalScrollIndicator={false}>
        {categories.map((c) => (
          <Chip key={c.id} large label={nameOf(c)} selected={c.id === current} onPress={() => onPick(c.id)} />
        ))}
      </ScrollView>
    </Box>
  );
}

/**
 * Tier 3: a wide screen's dishes in columns (dealt left to right, each column keeps its cards' heights, so a text-only
 * card is never stretched to a photo card's height), scrolling on their own with pull-to-refresh. `top`: banners.
 */
export function DishGrid({ columns, top, refreshing, onRefresh, children }: {
  columns: MenuItem[][];
  top?: ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
  children: (item: MenuItem) => ReactNode;
}) {
  return (
    <ScrollView className="flex-1" contentContainerStyle={styles.grid} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      {top}
      <Row gap="lg" align="flex-start">
        {columns.map((column, i) => (
          <Stack key={i} gap="lg" flex>
            {column.map(children)}
          </Stack>
        ))}
      </Row>
    </ScrollView>
  );
}

/**
 * Tier 3: the menu device's own sheet (opened by holding the restaurant's name, not by a button a guest would tap):
 * which kassa, which version, and «Qurilmani uzish» — forgets the pairing here, back to the code screen. The kassa's
 * «Uzish» in Qurilmalar does the same from the other side (the next call answers 401).
 */
export function MenuDeviceSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useT();
  const { saved, forgetServer } = useSession();
  const update = useUpdateInfo();
  const kassa = saved.demo ? t('common.demo') : saved.server ? baseUrlOf(saved.server) : '—';
  return (
    <Sheet
      visible={visible}
      title={t('menuBoard.device')}
      onClose={onClose}
      footer={<Button title={t('menuBoard.unpair')} icon="block" variant="destructive" block onPress={() => void forgetServer()} />}
    >
      <Row justify="space-between" gap="md">
        <Text variant="callout" tone="muted">
          {t('settings.server')}
        </Text>
        <Text variant="callout" shrink numberOfLines={1}>
          {kassa}
        </Text>
      </Row>
      <Row justify="space-between" gap="md">
        <Text variant="callout" tone="muted">
          {t('settings.version')}
        </Text>
        <Text variant="callout" shrink numberOfLines={1}>
          {`${update.runtime} · ${update.channel || 'dev'} · ${update.label}`}
        </Text>
      </Row>
      <Text variant="body">{t('menuBoard.unpairText')}</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  rail: { paddingLeft: spacing.lg, paddingVertical: spacing.lg, gap: spacing.md },
  grid: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxxl },
});
