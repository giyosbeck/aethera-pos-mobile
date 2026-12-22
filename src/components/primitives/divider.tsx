import { StyleSheet, View } from 'react-native';

import type { Space } from '@/theme';

import { PL } from './classes';

/** Where a hairline starts: a space token, or the text of a row after a 40-point avatar (`avatar`) or a chat avatar (`chat`). */
export type DividerInset = Space | 'avatar' | 'chat';

const INSET: Record<'avatar' | 'chat', string> = { avatar: 'pl-avatar-inset', chat: 'pl-chat-inset' };

/** A hairline between rows; `inset` lines it up with the row text after a leading avatar or icon. */
export function Divider({ inset }: { inset?: DividerInset }) {
  return (
    <View className={inset === 'avatar' || inset === 'chat' ? INSET[inset] : inset ? PL[inset] : ''}>
      <View className="bg-separator" style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { height: StyleSheet.hairlineWidth },
});
