import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useWindowDimensions } from 'react-native';

import { iconSizes, useTheme, type Colors, type IconSize, type TextTone } from '@/theme';
import { PLAIN_MAX_FONT_SCALE, usePlain } from '@/theme/plain';

/**
 * Every glyph in the app, by meaning: an SF Symbol on iOS, a Material Symbol on Android. One family per platform,
 * never emoji. Add a name here before using it.
 */
const GLYPHS = {
  add: { ios: 'plus', android: 'add' },
  remove: { ios: 'minus', android: 'remove' },
  close: { ios: 'xmark', android: 'close' },
  check: { ios: 'checkmark', android: 'check' },
  back: { ios: 'chevron.left', android: 'arrow_back' },
  chevron: { ios: 'chevron.right', android: 'chevron_right' },
  alert: { ios: 'exclamationmark.triangle', android: 'warning' },
  wifiOff: { ios: 'wifi.slash', android: 'wifi_off' },
  search: { ios: 'magnifyingglass', android: 'search' },
  qr: { ios: 'qrcode.viewfinder', android: 'qr_code_scanner' },
  settings: { ios: 'gearshape', android: 'settings' },
  table: { ios: 'table.furniture', android: 'table_restaurant' },
  receipt: { ios: 'list.bullet.rectangle', android: 'receipt_long' },
  kitchen: { ios: 'flame', android: 'skillet' },
  person: { ios: 'person', android: 'person' },
  people: { ios: 'person.2', android: 'group' },
  cart: { ios: 'cart', android: 'shopping_cart' },
  send: { ios: 'paperplane', android: 'send' },
  bell: { ios: 'bell', android: 'notifications_active' },
  bellOff: { ios: 'bell.slash', android: 'notifications_off' },
  timer: { ios: 'timer', android: 'timer' },
  calendar: { ios: 'calendar', android: 'event' },
  play: { ios: 'play.fill', android: 'play_arrow' },
  done: { ios: 'checkmark.circle.fill', android: 'check_circle' },
  serve: { ios: 'hand.raised', android: 'room_service' },
  comment: { ios: 'text.bubble', android: 'sticky_note_2' },
  logout: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout' },
  language: { ios: 'globe', android: 'language' },
  backspace: { ios: 'delete.left', android: 'backspace' },
  download: { ios: 'arrow.down.circle', android: 'system_update' },
  mic: { ios: 'mic.fill', android: 'mic' },
  block: { ios: 'nosign', android: 'block' },
  sales: { ios: 'bag', android: 'shopping_bag' },
  batch: { ios: 'shippingbox', android: 'inventory_2' },
  control: { ios: 'video', android: 'videocam' },
  star: { ios: 'star.fill', android: 'star' },
  dish: { ios: 'fork.knife', android: 'restaurant' },
} as const satisfies Record<string, Extract<SymbolViewProps['name'], object>>;

export type IconName = keyof typeof GLYPHS;

/** A text tone as the token colour a symbol is tinted with (symbols take a colour, not a class). */
export const toneColor = (colors: Colors, tone: TextTone): string => {
  switch (tone) {
    case 'default':
      return colors.label;
    case 'muted':
      return colors['label-secondary'];
    case 'faint':
      return colors['label-tertiary'];
    case 'onAccent':
      return colors['accent-foreground'];
    case 'onLead':
      return colors['lead-foreground'];
    case 'onMedia':
      return colors['on-media'];
    default:
      return colors[tone];
  }
};

export type IconProps = { name: IconName; size?: IconSize; tone?: TextTone };

/** Tier 1: a decorative glyph (hidden from screen readers; the control around it carries the label). */
export function Icon({ name, size = 'md', tone = 'default' }: IconProps) {
  const { colors } = useTheme();
  // Plain mode: a glyph grows with the words beside it, up to the same limit.
  const { fontScale } = useWindowDimensions();
  const grow = usePlain() ? Math.min(Math.max(fontScale, 1), PLAIN_MAX_FONT_SCALE) : 1;
  return (
    <SymbolView
      name={GLYPHS[name]}
      size={iconSizes[size] * grow}
      tintColor={toneColor(colors, tone)}
      resizeMode="scaleAspectFit"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
