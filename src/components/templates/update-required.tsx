import { useEffect, useState } from 'react';
import { BackHandler, Linking, Platform, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/atoms/app-icon';
import { Button } from '@/components/atoms/button';
import { Box } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { useApkUpdate } from '@/data/apk-update';
import { useT } from '@/i18n';
import { spacing } from '@/theme';
import { INSTALLED } from '@/update/use-version-gate';
import type { Release } from '@/update/version-gate';

const STORE = Platform.OS === 'ios' ? 'App Store' : 'Google Play';

/**
 * Tier 4: replaces the whole app when the store has a newer version. The update is the only way on: no close, no back.
 * A phone with our own APK updates with the file `ApkUpdateProvider` has already downloaded; until that is there (or
 * when it fails) the button opens the APK's link.
 */
export function UpdateRequired({ release }: { release: Release }) {
  const { top, bottom } = useSafeAreaInsets();
  const { t } = useT();
  const apk = useApkUpdate();
  const [failed, setFailed] = useState(false);
  const site = INSTALLED?.platform === 'android-site';

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);

  const update = () => {
    setFailed(false);
    const opened = apk.state.phase === 'ready' ? apk.install() : Linking.openURL(release.storeUrl);
    opened.catch(() => setFailed(true));
  };

  const problem = apk.state.phase === 'failed'
    ? t('apk.failed', { reason: apk.state.reason })
    : failed ? t(site ? 'update.linkFailed' : 'update.storeFailed', { store: STORE }) : null;
  return (
    <Box flex bg="background" testID="update-required">
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: top + spacing.lg, paddingBottom: bottom + spacing.lg }]}>
        <Box align="center" justify="center" gap="md" className="grow">
          <AppIcon />
          <Text variant="hero" align="center" accessibilityRole="header">
            {t('update.title')}
          </Text>
          <Text tone="muted" align="center">
            {t('update.body')}
          </Text>
          <Text variant="subhead" tone="muted" align="center" tabular>
            {t('update.versions', { installed: INSTALLED?.version ?? '', newer: release.version })}
          </Text>
        </Box>
        <Box gap="sm">
          {problem ? (
            <Text variant="subhead" tone="danger" align="center" accessibilityLiveRegion="polite">
              {problem}
            </Text>
          ) : null}
          <Button title={t('update.open')} size="lg" block loading={apk.state.phase === 'downloading'} onPress={update} />
        </Box>
      </ScrollView>
    </Box>
  );
}

const styles = StyleSheet.create({ content: { flexGrow: 1, paddingHorizontal: spacing.lg, gap: spacing.xl } });
