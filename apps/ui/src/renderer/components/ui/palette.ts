import { type ProfileColor } from '../../../shared/contracts';

/**
 * The app's ONE colour palette, as classes — the eight `--color-group-*` tokens
 * the sidebar's groups have always used, now shared with the named agent
 * configurations in Settings.
 *
 * It lives here rather than in either feature because it belongs to NEITHER:
 * the tokens are the app's, and two features happen to pick from them. Left in
 * `chats/run-group.ts` (where it started) a second caller would have had to
 * import a chats module from Settings or write the eight class names again —
 * and a second copy is how one palette comes to have a colour the other lacks.
 *
 * In `components/ui/` and not `components/`, because `menu.tsx` reads it: a
 * PRIMITIVE may not depend on the app-level layer above it (see
 * `.claude/rules/renderer-components.md`), and token classes are exactly what
 * that layer is for.
 *
 * A LOOKUP rather than `bg-group-${color}`: Tailwind scans source text for
 * whole class names, so an interpolated one is never emitted and every swatch
 * would render transparent.
 */
export const PALETTE_DOT_CLASS: Record<ProfileColor, string> = {
  blue: 'bg-group-blue',
  purple: 'bg-group-purple',
  green: 'bg-group-green',
  orange: 'bg-group-orange',
  pink: 'bg-group-pink',
  indigo: 'bg-group-indigo',
  teal: 'bg-group-teal',
  red: 'bg-group-red',
};

/** The same palette as the ink of a glyph. */
export const PALETTE_TEXT_CLASS: Record<ProfileColor, string> = {
  blue: 'text-group-blue',
  purple: 'text-group-purple',
  green: 'text-group-green',
  orange: 'text-group-orange',
  pink: 'text-group-pink',
  indigo: 'text-group-indigo',
  teal: 'text-group-teal',
  red: 'text-group-red',
};

/** Human labels for a colour picker, in the order the palette lists them. */
export const PALETTE_LABEL: Record<ProfileColor, string> = {
  blue: 'Blue',
  purple: 'Purple',
  green: 'Green',
  orange: 'Orange',
  pink: 'Pink',
  indigo: 'Indigo',
  teal: 'Teal',
  red: 'Red',
};

/**
 * The same palette as a LEFT BORDER — a colour worn by a row rather than by a
 * dot beside it.
 *
 * Spelled out rather than interpolated for the reason the dots are: Tailwind
 * scans source text for whole class names, so `border-l-group-${color}` is
 * never emitted and every row would take the default border colour.
 */
export const PALETTE_BORDER_CLASS: Record<ProfileColor, string> = {
  blue: 'border-l-group-blue',
  purple: 'border-l-group-purple',
  green: 'border-l-group-green',
  orange: 'border-l-group-orange',
  pink: 'border-l-group-pink',
  indigo: 'border-l-group-indigo',
  teal: 'border-l-group-teal',
  red: 'border-l-group-red',
};

/**
 * The text colours a tinted row redraws its contents in: its title, its
 * secondary line and its hints take the theme's `--row-tint-*` text tokens,
 * which hold 4.5:1 on every wash of the palette.
 */
export const ON_ROW_TINT_CLASS =
  '[--foreground:var(--row-tint-foreground)] [--muted-foreground:var(--row-tint-muted)] [--hint:var(--row-tint-muted)]';

/**
 * The same palette as a ROW WASH — the whole background of a list row the
 * user tinted, its share the theme's `--row-tint` (`--row-tint-hover` on
 * hover) — with the row's text in {@link ON_ROW_TINT_CLASS}.
 */
export const PALETTE_ROW_CLASS: Record<ProfileColor, string> = {
  blue: `bg-group-blue/(--row-tint) hover:bg-group-blue/(--row-tint-hover) ${ON_ROW_TINT_CLASS}`,
  purple: `bg-group-purple/(--row-tint) hover:bg-group-purple/(--row-tint-hover) ${ON_ROW_TINT_CLASS}`,
  green: `bg-group-green/(--row-tint) hover:bg-group-green/(--row-tint-hover) ${ON_ROW_TINT_CLASS}`,
  orange: `bg-group-orange/(--row-tint) hover:bg-group-orange/(--row-tint-hover) ${ON_ROW_TINT_CLASS}`,
  pink: `bg-group-pink/(--row-tint) hover:bg-group-pink/(--row-tint-hover) ${ON_ROW_TINT_CLASS}`,
  indigo: `bg-group-indigo/(--row-tint) hover:bg-group-indigo/(--row-tint-hover) ${ON_ROW_TINT_CLASS}`,
  teal: `bg-group-teal/(--row-tint) hover:bg-group-teal/(--row-tint-hover) ${ON_ROW_TINT_CLASS}`,
  red: `bg-group-red/(--row-tint) hover:bg-group-red/(--row-tint-hover) ${ON_ROW_TINT_CLASS}`,
};
