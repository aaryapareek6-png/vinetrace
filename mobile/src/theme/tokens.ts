// Design tokens.
//
// 2026-12-15, second pass: matched to the company website (the company website).
// The site's own CSS variables are --primary-color #B0CB1F (lime),
// --secondary-color #2B2A29 (charcoal), fonts Lexend (headings, buttons) and
// Jost (body). Flat style from the first pass is unchanged: hairline dividers,
// small radii, no shadows, glows, gradients or translucency.
//
// Lime is used two ways, because it is too light to read on white:
//  - `fill`  : lime background with charcoal text (buttons, selected options,
//              progress). Same as the site's buttons. ~7.7:1 contrast.
//  - `primary`: "ink" for text, outlines and focus borders. On light surfaces
//              that is a dark olive from the same hue (#5A6A00, ~5.9:1 on
//              white); on dark surfaces it is the lime itself.
// Deliberately NOT taken from the site: its pale yellow section background
// (#FAFFDE, reads as cream), its light-grey body text (#A7A8B4, ~2.4:1, too
// faint outdoors) and its script display font (Pattaya).
// Status colours stay traffic-light and are never lime, so "approved" can't be
// confused with a brand accent.

export const BRAND_LIME = '#B0CB1F';
export const BRAND_CHARCOAL = '#2B2A29';
const LIME_PRESSED = '#9AB318';
const OLIVE_INK = '#5A6A00';
const OLIVE_INK_PRESSED = '#46530A';
const WHITE = '#FFFFFF';

export const STATUS_PASSED = '#2E7D32';
export const STATUS_PENDING = '#F57F17';
export const STATUS_REJECTED = '#C62828';
// Spec amber is ~2.9:1 on white: too faint for status *text* on light themes.
const STATUS_PENDING_TEXT_LIGHT = '#A85500';

// Keys are kept from the earlier theme names so saved preferences still load.
export type ThemeName = 'lightGreen' | 'darkGreen' | 'white' | 'black';

export interface ThemeColors {
  /** Page background behind lists and forms. */
  background: string;
  /** Rows, inputs. */
  surface: string;
  /** Header and bottom tab bar. */
  headerBackground: string;
  headerText: string;
  /** Secondary line in the header, inactive tabs. */
  headerTextMuted: string;
  /** Active tab on the header/tab-bar colour. */
  headerAccent: string;
  headerBorder: string;
  /** Which logo artwork reads on headerBackground. */
  headerLogo: 'onDark' | 'onLight';
  text: string;
  textMuted: string;
  /** Hairline dividers between rows. */
  border: string;
  /** Input and outline-button borders: needs more contrast than a divider. */
  borderStrong: string;
  /** Ink: text-variant buttons, outlines, focus borders, links. */
  primary: string;
  primaryPressed: string;
  /** Lime fill for solid buttons, selected options, progress. */
  fill: string;
  fillPressed: string;
  /** Text and icons on `fill`. */
  onFill: string;
  /** Pressed background for rows and outline buttons. */
  pressed: string;
  statusPassed: string;
  statusPending: string;
  /** Amber dark enough to read as text on this theme's surface. */
  statusPendingText: string;
  statusRejected: string;
}

const LIGHT_SHARED = {
  surface: WHITE,
  text: '#1F1E1D',
  textMuted: '#5C5C57',
  borderStrong: '#9A9A94',
  primary: OLIVE_INK,
  primaryPressed: OLIVE_INK_PRESSED,
  fill: BRAND_LIME,
  fillPressed: LIME_PRESSED,
  onFill: BRAND_CHARCOAL,
  statusPassed: STATUS_PASSED,
  statusPending: STATUS_PENDING,
  statusPendingText: STATUS_PENDING_TEXT_LIGHT,
  statusRejected: STATUS_REJECTED,
};

const DARK_SHARED = {
  primary: BRAND_LIME,
  primaryPressed: LIME_PRESSED,
  fill: BRAND_LIME,
  fillPressed: LIME_PRESSED,
  onFill: BRAND_CHARCOAL,
  headerAccent: BRAND_LIME,
  headerLogo: 'onDark' as const,
  statusPassed: '#66C26A',
  statusPending: '#FFB74D',
  statusPendingText: '#FFB74D',
  statusRejected: '#EF6B68',
};

export const THEMES: Record<ThemeName, ThemeColors> = {
  // Default: charcoal header and tab bar, light page. Closest to the website.
  lightGreen: {
    ...LIGHT_SHARED,
    background: '#F3F3F1',
    headerBackground: BRAND_CHARCOAL,
    headerText: WHITE,
    headerTextMuted: '#BDBDB7',
    headerAccent: BRAND_LIME,
    headerBorder: BRAND_CHARCOAL,
    headerLogo: 'onDark',
    border: '#E2E2DE',
    pressed: '#ECECE8',
  },
  // White header with the full-colour logo, as on the website's own header.
  white: {
    ...LIGHT_SHARED,
    background: '#F5F5F5',
    headerBackground: WHITE,
    headerText: BRAND_CHARCOAL,
    headerTextMuted: '#5C5C57',
    headerAccent: OLIVE_INK,
    headerBorder: '#E3E3E3',
    headerLogo: 'onLight',
    border: '#E3E3E3',
    pressed: '#EEEEEE',
  },
  // Charcoal throughout, like the website's dark sections.
  darkGreen: {
    ...DARK_SHARED,
    background: '#1E1D1C',
    surface: BRAND_CHARCOAL,
    headerBackground: '#171716',
    headerText: '#F2F2EF',
    headerTextMuted: '#AEAEA8',
    headerBorder: '#383735',
    text: '#F2F2EF',
    textMuted: '#B4B4AE',
    border: '#3B3A38',
    borderStrong: '#6E6D69',
    pressed: '#363533',
  },
  black: {
    ...DARK_SHARED,
    background: '#000000',
    surface: '#121212',
    headerBackground: '#121212',
    headerText: '#F5F5F5',
    headerTextMuted: '#A6A6A6',
    headerBorder: '#2A2A2A',
    text: '#F5F5F5',
    textMuted: '#A6A6A6',
    border: '#2A2A2A',
    borderStrong: '#5E5E5E',
    pressed: '#1E1E1E',
  },
};

// Section 3.3: minimum 52dp tap target on every interactive element, no exceptions.
export const MIN_TAP_TARGET = 52;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

// The website's buttons use 5px.
export const RADIUS = {
  sm: 4,
  md: 5,
};

// ---------------------------------------------------------------------------
// Fonts. English uses the website's fonts; Marathi uses the system font,
// because Lexend and Jost have no Devanagari glyphs (Marathi would fall back
// to the system font anyway, but without the right weights). The I18n
// provider calls setFontScript() whenever the language changes.

export type FontFace = 'displayBold' | 'display' | 'regular' | 'medium' | 'strong';

/** Font files to load at startup, keyed by the family name used in styles. */
export const LATIN_FONT_FAMILY: Record<FontFace, string> = {
  displayBold: 'Lexend_700Bold',
  display: 'Lexend_600SemiBold',
  regular: 'Jost_400Regular',
  medium: 'Jost_500Medium',
  strong: 'Jost_600SemiBold',
};

const SYSTEM_WEIGHT: Record<FontFace, '400' | '500' | '600' | '700'> = {
  displayBold: '700',
  display: '600',
  regular: '400',
  medium: '500',
  strong: '600',
};

let useLatinFonts = true;

export function setFontScript(lang: string) {
  useLatinFonts = lang !== 'mr';
}

/** Font style for a face. Custom font files carry their own weight, so no fontWeight with them. */
export function font(face: FontFace): { fontFamily?: string; fontWeight?: '400' | '500' | '600' | '700' } {
  return useLatinFonts ? { fontFamily: LATIN_FONT_FAMILY[face] } : { fontWeight: SYSTEM_WEIGHT[face] };
}

// One type scale for the whole app. Getters so the current language's fonts
// are read at render time.
export const TYPE = {
  get title() {
    return { fontSize: 22, lineHeight: 28, ...font('displayBold') };
  },
  get heading() {
    return { fontSize: 17, lineHeight: 22, ...font('display') };
  },
  get body() {
    return { fontSize: 16, lineHeight: 22, ...font('regular') };
  },
  get bodyStrong() {
    return { fontSize: 16, lineHeight: 22, ...font('strong') };
  },
  get label() {
    return { fontSize: 14, lineHeight: 20, ...font('strong') };
  },
  get small() {
    return { fontSize: 13, lineHeight: 18, ...font('regular') };
  },
  /** Button labels: Lexend, as on the website's buttons. */
  get button() {
    return { fontSize: 16, lineHeight: 20, ...font('display') };
  },
};

/** Numbers that line up in columns (counts, weights, temperatures). */
export const TABULAR = { fontVariant: ['tabular-nums' as const] };

/** Max content width so forms don't stretch across a laptop screen. */
export const CONTENT_MAX_WIDTH = 680;
