import { View, type ViewProps, type ViewStyle } from 'react-native';

import type { Space } from '@/theme';

import { GAP, P, PB, PL, PR, PT, PX, PY } from './classes';

type Surface = 'background' | 'surface' | 'sunken' | 'accent' | 'bubble';

const SURFACE: Record<Surface, string> = {
  background: 'bg-background',
  surface: 'bg-surface',
  sunken: 'bg-surface-sunken',
  accent: 'bg-accent',
  /** A Telegram chat's incoming bubble and day pill, on the chat wallpaper. */
  bubble: 'bg-bubble',
};

const ALIGN: Record<NonNullable<ViewStyle['alignItems']>, string> = {
  'flex-start': 'items-start',
  'flex-end': 'items-end',
  center: 'items-center',
  stretch: 'items-stretch',
  baseline: 'items-baseline',
};

const JUSTIFY: Record<NonNullable<ViewStyle['justifyContent']>, string> = {
  'flex-start': 'justify-start',
  'flex-end': 'justify-end',
  center: 'justify-center',
  'space-between': 'justify-between',
  'space-around': 'justify-around',
  'space-evenly': 'justify-evenly',
};

const RADIUS = { sm: 'rounded-sm', md: 'rounded-md', lg: 'rounded-lg', xl: 'rounded-xl', full: 'rounded-full' } as const;

export type BoxProps = ViewProps & {
  p?: Space;
  px?: Space;
  py?: Space;
  pt?: Space;
  pb?: Space;
  pl?: Space;
  pr?: Space;
  gap?: Space | 'none';
  direction?: 'row' | 'column';
  align?: NonNullable<ViewStyle['alignItems']>;
  justify?: NonNullable<ViewStyle['justifyContent']>;
  wrap?: boolean;
  /** Take the remaining space. */
  flex?: boolean;
  /** Let a row's middle column shrink so long text wraps instead of pushing trailing items out. */
  shrink?: boolean;
  bg?: Surface;
  radius?: keyof typeof RADIUS;
  /** Extra token classes (layout only); never colours or arbitrary values. */
  className?: string;
};

/** Tier 0: a View whose spacing, colour and corners come only from token classes. */
export function Box({
  p, px, py, pt, pb, pl, pr, gap, direction, align, justify, wrap, flex, shrink, bg, radius, className, style, ...rest
}: BoxProps) {
  const classes = [
    p && P[p], px && PX[px], py && PY[py], pt && PT[pt], pb && PB[pb], pl && PL[pl], pr && PR[pr],
    gap && gap !== 'none' && GAP[gap],
    direction === 'row' && 'flex-row',
    align && ALIGN[align],
    justify && JUSTIFY[justify],
    wrap && 'flex-wrap',
    flex && 'flex-1',
    shrink && 'shrink min-w-0',
    bg && SURFACE[bg],
    radius && RADIUS[radius],
    className,
  ].filter(Boolean).join(' ');
  return <View className={classes} style={style} {...rest} />;
}

/** A vertical stack with a token gap. */
export function Stack({ gap = 'sm', ...rest }: Omit<BoxProps, 'direction'>) {
  return <Box gap={gap} {...rest} />;
}

/**
 * A row's trailing slot (a badge, a short value, a count): it never grows and never takes more than `max-w-trailing`
 * (40%) of the row, so a long trailing text wraps inside it instead of squeezing the main column to nothing.
 */
export function Trailing({ className, ...rest }: Omit<BoxProps, 'flex' | 'shrink'>) {
  return <Box className={['max-w-trailing shrink-0', className].filter(Boolean).join(' ')} {...rest} />;
}

/** A horizontal row, centred on the cross axis by default. */
export function Row({ gap = 'sm', align = 'center', ...rest }: Omit<BoxProps, 'direction'>) {
  return <Box direction="row" gap={gap} align={align} {...rest} />;
}
