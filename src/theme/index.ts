import { useColorScheme } from 'react-native';

import { GLASS, PALETTE, rgb, TOKENS, type Scheme, type Token } from './palette';

export { GLASS, PALETTE, rgb, TOKENS } from './palette';
export type { Scheme, Token } from './palette';
export { chatMetrics, iconSizes, motion, radius, sizes, spacing } from './metrics';
export type { IconSize, Space, TypeVariant } from './metrics';

export type Colors = Record<Token, string>;

export type Glass = { tint: string; rim: string; rimClear: string; lens: string; lensEdge: string };

const resolved: Record<Scheme, Colors> = {
  light: Object.fromEntries(TOKENS.map((t) => [t, rgb(PALETTE.light[t])])) as Colors,
  dark: Object.fromEntries(TOKENS.map((t) => [t, rgb(PALETTE.dark[t])])) as Colors,
};

const glassOf = (scheme: Scheme): Glass => {
  const layer = ([token, alpha]: [Token, number]) => rgb(PALETTE[scheme][token], alpha);
  const g = GLASS[scheme];
  return { tint: layer(g.tint), rim: layer(g.rim), rimClear: rgb(PALETTE[scheme][g.rim[0]], 0), lens: layer(g.lens), lensEdge: layer(g.lensEdge) };
};
const glass: Record<Scheme, Glass> = { light: glassOf('light'), dark: glassOf('dark') };

/**
 * The token colours as strings for the places a class cannot reach (navigation theme, status bar, placeholder,
 * symbol tint, spinners). Follows the system appearance, like the classes do.
 */
export function useTheme(): { colors: Colors; glass: Glass; scheme: Scheme } {
  const scheme: Scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { colors: resolved[scheme], glass: glass[scheme], scheme };
}

/**
 * The colours an avatar can take (a lead's chat, a teammate in the group): each a tone already checked readable on its
 * own tint, plus the lead's warm paper. Picked by id (`hueOf`), so the same person keeps the same colour.
 */
export const HUES = ['accent', 'success', 'warning', 'lead'] as const;
export type Hue = (typeof HUES)[number];

/** Semantic tones for badges, tiles and text. */
export type Tone = 'accent' | 'danger' | 'success' | 'warning' | 'neutral';
/** Text colours by role. */
export type TextTone = 'default' | 'muted' | 'faint' | 'accent' | 'danger' | 'success' | 'warning' | 'onAccent' | 'onLead' | 'onMedia';
