/**
 * Literal class maps for the token props of Box and Text. Tailwind only generates classes it finds written out in the
 * source, so every combination is spelled here instead of built from a template string.
 */
import type { Hue, Space, TextTone, Tone, TypeVariant } from '@/theme';

export const P: Record<Space, string> = {
  xxs: 'p-xxs',
  xs: 'p-xs',
  sm: 'p-sm',
  md: 'p-md',
  lg: 'p-lg',
  xl: 'p-xl',
  xxl: 'p-xxl',
  xxxl: 'p-xxxl',
};
export const PX: Record<Space, string> = {
  xxs: 'px-xxs',
  xs: 'px-xs',
  sm: 'px-sm',
  md: 'px-md',
  lg: 'px-lg',
  xl: 'px-xl',
  xxl: 'px-xxl',
  xxxl: 'px-xxxl',
};
export const PY: Record<Space, string> = {
  xxs: 'py-xxs',
  xs: 'py-xs',
  sm: 'py-sm',
  md: 'py-md',
  lg: 'py-lg',
  xl: 'py-xl',
  xxl: 'py-xxl',
  xxxl: 'py-xxxl',
};
export const PT: Record<Space, string> = {
  xxs: 'pt-xxs',
  xs: 'pt-xs',
  sm: 'pt-sm',
  md: 'pt-md',
  lg: 'pt-lg',
  xl: 'pt-xl',
  xxl: 'pt-xxl',
  xxxl: 'pt-xxxl',
};
export const PB: Record<Space, string> = {
  xxs: 'pb-xxs',
  xs: 'pb-xs',
  sm: 'pb-sm',
  md: 'pb-md',
  lg: 'pb-lg',
  xl: 'pb-xl',
  xxl: 'pb-xxl',
  xxxl: 'pb-xxxl',
};
export const PL: Record<Space, string> = {
  xxs: 'pl-xxs',
  xs: 'pl-xs',
  sm: 'pl-sm',
  md: 'pl-md',
  lg: 'pl-lg',
  xl: 'pl-xl',
  xxl: 'pl-xxl',
  xxxl: 'pl-xxxl',
};
export const PR: Record<Space, string> = {
  xxs: 'pr-xxs',
  xs: 'pr-xs',
  sm: 'pr-sm',
  md: 'pr-md',
  lg: 'pr-lg',
  xl: 'pr-xl',
  xxl: 'pr-xxl',
  xxxl: 'pr-xxxl',
};
export const GAP: Record<Space, string> = {
  xxs: 'gap-xxs',
  xs: 'gap-xs',
  sm: 'gap-sm',
  md: 'gap-md',
  lg: 'gap-lg',
  xl: 'gap-xl',
  xxl: 'gap-xxl',
  xxxl: 'gap-xxxl',
};

export const TYPE: Record<TypeVariant, string> = {
  'kitchen-hero': 'text-kitchen-hero',
  'kitchen-title': 'text-kitchen-title',
  'kitchen-body': 'text-kitchen-body',
  'kitchen-note': 'text-kitchen-note',
  hero: 'text-hero',
  title: 'text-title',
  input: 'text-input',
  headline: 'text-headline',
  body: 'text-body',
  callout: 'text-callout',
  subhead: 'text-subhead',
  section: 'text-section',
  footnote: 'text-footnote',
  caption: 'text-caption',
  tab: 'text-tab',
};

export const TEXT_TONE: Record<TextTone, string> = {
  default: 'text-label',
  muted: 'text-label-secondary',
  faint: 'text-label-tertiary',
  accent: 'text-accent',
  danger: 'text-danger',
  success: 'text-success',
  warning: 'text-warning',
  onAccent: 'text-accent-foreground',
  onLead: 'text-lead-foreground',
  onMedia: 'text-on-media',
};

/** A tone as ink on its own 15% tint (badges, tiles). */
export const TONE_FILL: Record<Tone, string> = {
  accent: 'bg-accent/15',
  danger: 'bg-danger/15',
  success: 'bg-success/15',
  warning: 'bg-warning/15',
  neutral: 'bg-label-secondary/15',
};

export const TONE_TEXT: Record<Tone, TextTone> = {
  accent: 'accent',
  danger: 'danger',
  success: 'success',
  warning: 'warning',
  neutral: 'muted',
};

/** An avatar's hue as its fill and the ink on it (a lead's warm paper keeps its own pair). */
export const HUE_FILL: Record<Hue, string> = {
  accent: 'bg-accent/15',
  success: 'bg-success/15',
  warning: 'bg-warning/15',
  lead: 'bg-lead',
};

export const HUE_INK: Record<Hue, TextTone> = {
  accent: 'accent',
  success: 'success',
  warning: 'warning',
  lead: 'onLead',
};
