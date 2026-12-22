/**
 * The design system's Tailwind theme (NativeWind v4). Colours are semantic tokens backed by CSS variables in
 * global.css, so `bg-surface text-label` switch with the system appearance by themselves. Scales come from
 * src/theme/scale.js and REPLACE Tailwind's defaults: only named tokens exist (`p-lg`, not `p-4`).
 */
const { spacing, radius, sizes, fractions, ratios, type } = require('./src/theme/scale');

const px = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, `${v}px`]));
const token = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;
const TOKENS = [
  'background', 'surface', 'surface-sunken', 'surface-raised', 'label', 'label-secondary', 'label-tertiary', 'separator', 'accent',
  'accent-foreground', 'success', 'warning', 'danger', 'info', 'lead', 'lead-foreground', 'scrim', 'chat', 'bubble', 'media',
  'on-media',
];

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    colors: {
      transparent: 'transparent',
      ...Object.fromEntries(TOKENS.map((name) => [name, token(name)])),
    },
    spacing: { ...px(spacing), ...px(sizes) },
    borderRadius: px(radius),
    fontSize: Object.fromEntries(
      Object.entries(type).map(([name, [size, lineHeight, fontWeight, letterSpacing]]) => [
        name,
        [`${size}px`, { lineHeight: `${lineHeight}px`, fontWeight, letterSpacing: `${letterSpacing}px` }],
      ]),
    ),
    extend: {
      // Tailwind 3.3 does not derive these from spacing: give them the same named sizes.
      minHeight: { ...px(spacing), ...px(sizes) },
      minWidth: { ...px(spacing), ...px(sizes) },
      // `max-w-trailing`: a share of the row, so it is not a point size.
      maxWidth: { ...px(sizes), ...fractions },
      // `aspect-dish`: a picture's shape, from the scale.
      aspectRatio: ratios,
      // The tint behind a tone's ink (badges, tiles, avatars): `bg-accent/15`. Tailwind 3.3 has no 15 step.
      opacity: { 15: '0.15' },
    },
  },
  plugins: [],
};
