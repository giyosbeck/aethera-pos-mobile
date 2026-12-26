import { type ReactNode, useState } from 'react';
import { KeyboardAvoidingView, Modal, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/atoms/icon';
import { Pressable } from '@/components/atoms/pressable';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { spacing } from '@/theme';
import { useTap } from '@/theme/plain';

export type SheetProps = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Change it when the sheet swaps its content (a picker over a form): the new content starts at the top. */
  scrollKey?: string;
  /** false: a step the person must finish (mandatory PIN change): no ✕, the scrim and the back key do nothing. */
  dismissable?: boolean;
};

/** Tier 2: a bottom sheet for a secondary job (open table, pick portion, cart, void reason) without leaving the screen. */
export function Sheet({ visible, title, onClose, children, footer, scrollKey, dismissable = true }: SheetProps) {
  const insets = useSafeAreaInsets();
  const tap = useTap();
  // Android can drop the native dialog on the back / Esc key even when `visible` stays true (seen 2026-12-20 on the
  // mandatory PIN change): a sheet that must not close mounts its Modal again, so it is back at once.
  const [shown, setShown] = useState(0);
  const dismiss = dismissable ? onClose : () => setShown((n) => n + 1);
  return (
    <Modal key={shown} visible={visible} transparent animationType="slide" onRequestClose={dismiss} statusBarTranslucent>
      {/* Edge-to-edge Android does not resize the window for the keyboard: pad the sheet up so the field stays visible. */}
      {/* A tall sheet stops below the status bar (the window is drawn under it), so its title and close stay clear. */}
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end" style={{ paddingTop: insets.top }}>
        <Pressable feedback="none" accessibilityLabel={title} onPress={dismissable ? onClose : undefined} className="absolute inset-0 bg-scrim/40" />
        <Box bg="surface" className="max-h-full rounded-t-xl" style={{ paddingBottom: insets.bottom + spacing.lg }}>
          <Box align="center" pt="sm">
            <Box className="h-xs w-xxxl rounded-full bg-separator" />
          </Box>
          <Row justify="space-between" px="lg" pt="sm" pb="md">
            <Text variant="title" shrink className="flex-1">
              {title}
            </Text>
            {dismissable ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="close"
                onPress={onClose}
                className={`${tap.square} items-center justify-center rounded-full bg-surface-sunken`}
              >
                <Icon name="close" size="md" />
              </Pressable>
            ) : null}
          </Row>
          <ScrollView key={scrollKey} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {children}
          </ScrollView>
          {footer ? <Box px="lg" pt="md">{footer}</Box> : null}
        </Box>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({ body: { paddingHorizontal: spacing.lg, gap: spacing.lg } });
