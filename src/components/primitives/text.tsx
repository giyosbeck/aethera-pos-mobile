import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native';

import type { TextTone, TypeVariant } from '@/theme';
import { PLAIN_MAX_FONT_SCALE, usePlain } from '@/theme/plain';

import { TEXT_TONE, TYPE } from './classes';

const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right', auto: '', justify: 'text-justify' } as const;

/** Plain mode: nothing anyone has to read is under 16 points (a badge's word: 15, bold). Its size alone changes. */
const PLAIN_TYPE: Partial<Record<TypeVariant, TypeVariant>> = { subhead: 'callout', footnote: 'callout', section: 'headline', caption: 'section' };

export type TextProps = NativeTextProps & {
  variant?: TypeVariant;
  tone?: TextTone;
  align?: keyof typeof ALIGN;
  /** Digits line up in counts and numbers. */
  tabular?: boolean;
  /** Done tasks read as struck through. */
  strike?: boolean;
  /** Let a long value shrink inside a row. */
  shrink?: boolean;
  className?: string;
};

/** Tier 0: every string on screen. Size, weight and colour come from a type token and a tone. */
export function Text({ variant = 'body', tone = 'default', align, tabular, strike, shrink, className, ...rest }: TextProps) {
  const plain = usePlain();
  const classes = [
    TYPE[(plain && PLAIN_TYPE[variant]) || variant],
    TEXT_TONE[tone],
    align && ALIGN[align],
    tabular && 'tabular-nums',
    strike && 'line-through',
    shrink && 'shrink',
    className,
  ].filter(Boolean).join(' ');
  return <NativeText className={classes} maxFontSizeMultiplier={plain ? PLAIN_MAX_FONT_SCALE : undefined} {...rest} />;
}
