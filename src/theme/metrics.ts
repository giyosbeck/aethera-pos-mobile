import scale from './scale';

/** The numeric scales (from scale.js, shared with the Tailwind theme) for places that need a number. */
export const spacing = scale.spacing;
export const radius = scale.radius;
export const sizes = scale.sizes;
export const iconSizes = scale.icon;
export const motion = scale.motion;
export const chatMetrics = scale.chat;

export type Space = Exclude<keyof typeof scale.spacing, 0 | 'px'>;
export type IconSize = keyof typeof scale.icon;
export type TypeVariant = keyof typeof scale.type;
