import * as Haptics from 'expo-haptics';
import {
  Pressable as NativePressable,
  type GestureResponderEvent,
  type PressableProps as NativePressableProps,
} from 'react-native';


export type Feedback = 'selection' | 'light' | 'none';

export type PressableProps = NativePressableProps & {
  /** The haptic played on press. Default: a light selection tick. */
  feedback?: Feedback;
  className?: string;
};

/** Plays the press haptic; failures (no engine, simulator) are not the user's problem. */
export function playHaptic(feedback: Feedback): void {
  if (feedback === 'none') return;
  const played = feedback === 'selection' ? Haptics.selectionAsync() : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  played.catch(() => undefined);
}

/** A confirmed action (saved, sent, copied). */
export function playSuccess(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

/**
 * Tier 1: the only pressable in the app. Every tap gives haptic and visual (dimmed while pressed) feedback; a disabled
 * one is announced as such.
 */
export function Pressable({ feedback = 'selection', onPress, disabled, accessibilityState, className, ...rest }: PressableProps) {
  const handlePress = (event: GestureResponderEvent) => {
    playHaptic(feedback);
    onPress?.(event);
  };
  return (
    <NativePressable
      onPress={onPress ? handlePress : undefined}
      disabled={disabled}
      accessibilityState={{ ...accessibilityState, disabled: Boolean(disabled) }}
      className={`${className ?? ''} ${disabled ? 'opacity-40' : 'active:opacity-60'}`}
      {...rest}
    />
  );
}
