/**
 * The numeric scales — spacing, radius, fixed sizes and type — in one place. tailwind.config.js builds the classes
 * from it (`p-lg`, `rounded-md`, `h-control`, `text-headline`); src/theme/metrics.ts re-exports it for the few
 * places that need a number (symbol size, avatar radius). CommonJS so the Tailwind config can require it.
 */

/** 4-point spacing, named by size. */
const spacing = { 0: 0, px: 1, xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };

/** `bubble`: a Telegram message's corners; `bubble-tight`: the inner corners inside one sender's run. */
const radius = { none: 0, sm: 8, md: 12, lg: 16, xl: 22, bubble: 18, 'bubble-tight': 6, full: 9999 };

/** Fixed sizes: touch target, form control, avatars, tiles, the floating tab bar. */
const sizes = {
  tap: 44,
  /** Kitchen tablet: the Boshladi / Tayyor buttons are hit with wet hands from arm's length. */
  'kitchen-button': 72,
  /** Kitchen tablet: a queue card's width on a 10" landscape screen (three columns). */
  'kitchen-card': 360,
  /** Menu device on a wide screen (a tablet): the categories' side rail, and a dish card's least width (kitchen type fits). */
  'menu-rail': 260,
  'dish-card': 320,
  /** A dish's photo beside its name in a list (waiter's menu, bill, stop-list, voice): one control's height plus a little. */
  'dish-thumb': 56,
  /** A table tile in the waiter's hall grid. */
  'table-tile': 104,
  /** The same tile where long table names need the room: two in a row on a phone, not three. */
  'table-tile-wide': 156,
  /** The widest a page's content gets on a wide screen (a desktop browser): a readable column, centred. */
  page: 720,
  control: 52,
  /** The one big round button over a list (the menu's mic): found without looking, hit with a thumb while walking. */
  fab: 72,
  'avatar-sm': 28,
  'avatar-md': 40,
  'avatar-lg': 60,
  'tile-md': 40,
  'tile-lg': 60,
  brand: 64,
  'tab-bar': 64,
  'tab-side': 20,
  'tab-lift': 8,
  /** Gap between the floating bar's edge and the selected-tab lens. */
  'lens-inset': 6,
  /** A tab bar glyph. */
  'icon-tab': 24,
  /** Where row text starts after a leading avatar: row padding 16 + avatar 40 + gap 12. */
  'avatar-inset': 68,
  /** A chat's avatar in the Telegram tab and the group's topics (a messenger's list, roomier than a record row). */
  'avatar-chat': 52,
  /** Where a chat row's text starts: row padding 16 + chat avatar 52 + gap 12. */
  'chat-inset': 80,
  /** The person's photo beside the name in a chat's header. */
  'avatar-header': 36,
  /**
   * The widest a chat's header title (photo, name, status) is drawn: a native header gives its title its own width, so a
   * long lead name ran past the screen edge (owner's phone, 2026-11-30). Fits a 360-point phone beside the back button.
   */
  'header-title': 240,
  /** The app's own icon on the «update required» screen. */
  'app-icon': 88,
  message: 320,
  /** The widest a photo, an animation or a video's thumbnail is drawn in a chat. */
  media: 260,
  /** A sticker, drawn without a bubble. */
  sticker: 150,
  /** A round video message. */
  'video-note': 200,
};

/**
 * Caps given as a share of the row, not points: a row's trailing slot (a badge, a short value) never takes more than
 * this, so the main column keeps its width however long the trailing text is. Only `max-w-*` uses them.
 */
const fractions = { trailing: '40%' };

/** Picture shapes (width / height): a dish photo on a menu device. Only `aspect-*` uses them. */
const ratios = { dish: '4 / 3', clip: '16 / 9' };

const icon = { sm: 15, md: 20, lg: 26, xl: 34 };

/** Type ramp: [size, lineHeight, weight, letterSpacing]. Body follows iOS's 17 pt. */
const type = {
  /** Kitchen tablet, read from two metres: table number, dish names, buttons. */
  'kitchen-hero': [40, 46, '800', -0.4],
  'kitchen-title': [30, 36, '800', -0.2],
  'kitchen-body': [24, 30, '600', 0],
  'kitchen-note': [20, 26, '500', 0],
  hero: [26, 32, '700', -0.3],
  title: [20, 25, '700', -0.2],
  input: [22, 28, '600', 0],
  headline: [17, 22, '600', 0],
  body: [17, 22, '400', 0],
  callout: [16, 21, '400', 0],
  subhead: [15, 20, '400', 0],
  section: [15, 20, '600', 0],
  footnote: [13, 18, '400', 0],
  caption: [12, 16, '600', 0],
  tab: [11, 13, '600', 0],
};

const motion = {
  fast: 150,
  base: 250,
  slow: 400,
  pressedOpacity: 0.6,
  disabledOpacity: 0.4,
  /** The tab lens: a quick, damped slide (no bounce past the tab) and a soft settle after its stretch. */
  lensSpring: { damping: 22, stiffness: 260, mass: 0.9 },
  settleSpring: { damping: 18, stiffness: 300 },
  lensStretch: 1.12,
};

/**
 * A Telegram chat's drawing numbers (owner 2026-11-30: "chatga o'xshatib ber"): the bubble's tail, the photo box, a
 * voice message's waveform and the read ticks. Points, except the shares.
 */
const chat = {
  tailWidth: 8,
  tailHeight: 14,
  /** A photo's box keeps the server's width / height, but never wider than this times its height, nor narrower. */
  aspectMin: 0.6,
  aspectMax: 1.8,
  /** A photo takes at most this share of the screen's width (and never more than `sizes.media`). */
  mediaShare: 0.72,
  waveBar: 3,
  waveGap: 2,
  waveHeight: 24,
  waveMin: 3,
  /** A longer waveform is folded to this many bars (the loudest of each stretch), so it fits the bubble. */
  waveBars: 40,
  /** A playing voice message's bars still ahead are drawn this faint; the part heard so far is full. */
  waveAhead: 0.4,
  tickHeight: 11,
  /** The ring round a download's button that fills as the file arrives. */
  ringStroke: 2.5,
};

module.exports = { spacing, radius, sizes, fractions, ratios, icon, type, motion, chat };
