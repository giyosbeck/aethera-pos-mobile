/**
 * The colour tokens, light and dark, as "R G B" triplets. `global.css` declares the same values as CSS variables
 * (`--color-<name>`), which the Tailwind theme maps to classes (`bg-surface`, `text-label`...). This file is for the few
 * places a class cannot reach (navigation theme, status bar, placeholder colour, symbol tint); a test keeps the two in
 * sync. Every text/background pair meets WCAG AA (4.5:1) — also checked by a test.
 */
export const TOKENS = [
  'background',
  'surface',
  'surface-sunken',
  'surface-raised',
  'label',
  'label-secondary',
  'label-tertiary',
  'separator',
  'accent',
  'accent-foreground',
  'success',
  'warning',
  'danger',
  'info',
  'lead',
  'lead-foreground',
  'scrim',
  'chat',
  'bubble',
  'media',
  'on-media',
] as const;

export type Token = (typeof TOKENS)[number];
export type Scheme = 'light' | 'dark';

export const PALETTE: Record<Scheme, Record<Token, string>> = {
  light: {
    background: '243 242 238',
    surface: '255 255 255',
    'surface-sunken': '232 230 224',
    'surface-raised': '255 255 255',
    label: '20 22 28',
    'label-secondary': '78 83 95',
    'label-tertiary': '94 99 110',
    separator: '221 220 214',
    accent: '31 63 168',
    'accent-foreground': '255 255 255',
    success: '22 112 68',
    warning: '140 80 0',
    danger: '186 42 35',
    info: '16 100 156',
    lead: '241 230 211',
    'lead-foreground': '110 78 36',
    scrim: '20 22 28',
    chat: '233 230 222',
    bubble: '255 255 255',
    media: '0 0 0',
    'on-media': '255 255 255',
  },
  dark: {
    background: '9 10 13',
    surface: '24 26 32',
    'surface-sunken': '36 39 47',
    'surface-raised': '52 56 66',
    label: '243 243 240',
    'label-secondary': '168 173 184',
    'label-tertiary': '138 144 156',
    separator: '48 52 62',
    accent: '128 154 248',
    'accent-foreground': '9 14 38',
    success: '96 208 146',
    warning: '244 186 86',
    danger: '255 128 118',
    info: '110 186 244',
    lead: '62 52 36',
    'lead-foreground': '232 202 150',
    scrim: '0 0 0',
    chat: '14 15 19',
    bubble: '33 36 45',
    media: '0 0 0',
    'on-media': '255 255 255',
  },
};

/** "rgb(r, g, b)" for a token, or with alpha for a tinted fill. */
export const rgb = (triplet: string, alpha = 1): string => {
  const [r, g, b] = triplet.split(' ');
  return alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/**
 * The Android glass tab bar's layers, from the palette: a translucent surface over the blur, a light rim along the
 * top edge, and the selected-tab lens in the accent. Alpha values only; no new colours.
 */
export const GLASS: Record<Scheme, { tint: [Token, number]; rim: [Token, number]; lens: [Token, number]; lensEdge: [Token, number] }> = {
  light: { tint: ['surface', 0.72], rim: ['surface', 0.9], lens: ['accent', 0.14], lensEdge: ['accent', 0.22] },
  dark: { tint: ['surface', 0.68], rim: ['label', 0.16], lens: ['accent', 0.24], lensEdge: ['accent', 0.36] },
};
