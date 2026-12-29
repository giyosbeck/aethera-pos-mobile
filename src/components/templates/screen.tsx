import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/atoms/icon';
import { Pressable } from '@/components/atoms/pressable';
import { Banner } from '@/components/molecules/banner';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { useApkUpdate } from '@/data/apk-update';
import { useLive } from '@/data/live';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { spacing } from '@/theme';
import { usePlain, useTap } from '@/theme/plain';

export type ScreenProps = {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  /** Header buttons on the right. */
  actions?: ReactNode;
  /** Pinned under the header, above the content (chips, search). */
  toolbar?: ReactNode;
  /** Pinned at the bottom (cart bar, primary action). */
  footer?: ReactNode;
  /** false: the content lays itself out (grids that scroll on their own). */
  scroll?: boolean;
  /** A `Fab` over the bottom right of the content, above the footer. Only with `scroll={false}`; the list leaves room
   * for it at its end (`ItemList underFab`). */
  floating?: ReactNode;
  /** Kitchen tablet: bigger header and banners. */
  large?: boolean;
  /** A hidden way in (the menu device handed to guests): holding the title opens it; no visible button. */
  onTitleLongPress?: () => void;
  /** Pull down to ask the kassa again (screens that must not poll, e.g. «Nazorat»). */
  onRefresh?: () => void;
  refreshing?: boolean;
  children: ReactNode;
};

/**
 * Tier 4: every screen's frame — safe area, header, the offline banner (always at the very top when the kassa is
 * unreachable) and the DEMO strip, then the content.
 */
export function Screen({ title, subtitle, onBack, actions, toolbar, footer, scroll = true, floating, large, onTitleLongPress, onRefresh, refreshing = false, children }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const { online } = useLive();
  const { saved } = useSession();
  const { t } = useT();
  const apk = useApkUpdate();
  const tap = useTap();
  const plain = usePlain();
  const heading = (
    <>
      {/* Plain mode: a page named after a table shows the whole name («Stol raqamsiz 13-kamera»), on two lines if need be. */}
      <Text variant={large ? 'kitchen-title' : 'title'} numberOfLines={plain ? 2 : 1}>
        {title}
      </Text>
      {subtitle ? (
        <Text variant={large ? 'kitchen-note' : 'footnote'} tone="muted" numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </>
  );
  return (
    <Box flex bg="background" style={{ paddingTop: insets.top }}>
      {!online ? <Banner tone="danger" icon="wifiOff" message={t('offline.banner')} large={large} /> : null}
      {apk.state.phase === 'ready' ? (
        <Banner
          tone="success"
          icon="download"
          message={t('apk.ready', { version: apk.state.release.version })}
          action={{ title: t('apk.install'), onPress: () => void apk.install() }}
          large={large}
        />
      ) : null}
      {apk.state.phase === 'failed' ? <Banner tone="danger" message={t('apk.failed', { reason: apk.state.reason })} large={large} /> : null}
      {saved.demo ? <Banner tone="warning" icon="alert" message={t('demo.banner')} large={large} /> : null}
      <Row gap="sm" px="lg" py="sm" className="min-h-control">
        {onBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="back" onPress={onBack} className={`${tap.square} items-center justify-center rounded-full`}>
            <Icon name="back" size="lg" />
          </Pressable>
        ) : null}
        {onTitleLongPress ? (
          <Pressable feedback="none" onLongPress={onTitleLongPress} delayLongPress={TITLE_HOLD_MS} className="flex-1 shrink">
            {heading}
          </Pressable>
        ) : (
          <Box flex shrink>
            {heading}
          </Box>
        )}
        {actions ? <Row gap="sm">{actions}</Row> : null}
      </Row>
      {toolbar}
      {scroll ? (
        <ScrollView
          className="flex-1"
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <Box flex>
          {children}
          {floating ? <Box className="absolute bottom-lg right-lg">{floating}</Box> : null}
        </Box>
      )}
      {footer ? (
        <Box px="lg" pt="sm" bg="background" style={{ paddingBottom: insets.bottom + spacing.sm }}>
          {footer}
        </Box>
      ) : (
        <Box style={{ height: insets.bottom }} />
      )}
    </Box>
  );
}

/** How long the title is held before `onTitleLongPress` (long enough that a guest does not open it by chance). */
const TITLE_HOLD_MS = 1500;

const styles = StyleSheet.create({ content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxxl } });
