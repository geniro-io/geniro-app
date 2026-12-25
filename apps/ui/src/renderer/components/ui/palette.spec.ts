import { describe, expect, it } from 'vitest';

import {
  contrast,
  rgbOf,
  shareOf,
  THEMES,
  washed,
} from '../../__tests__/theme-contrast';
import { PALETTE_ROW_CLASS } from './palette';

/** The token a row's text reads once the row's own class has reassigned it. */
function drawnToken(rowClass: string, token: string): string {
  const reassigned = new RegExp(`\\[${token}:var\\((--[a-z0-9-]+)\\)\\]`).exec(
    rowClass,
  );
  return reassigned?.[1] ?? token;
}

const COLORS = Object.keys(
  PALETTE_ROW_CLASS,
) as (keyof typeof PALETTE_ROW_CLASS)[];

describe('PALETTE_ROW_CLASS', () => {
  it.each(COLORS)(
    'tints a %s row through the theme shares, rest and hover',
    (color) => {
      expect(PALETTE_ROW_CLASS[color]).toContain(
        `bg-group-${color}/(--row-tint) hover:bg-group-${color}/(--row-tint-hover)`,
      );
    },
  );

  it.each(THEMES)(
    '%s makes the hover wash stronger than the rest wash',
    (theme) => {
      expect(shareOf(theme, '--row-tint-hover')).toBeGreaterThan(
        shareOf(theme, '--row-tint'),
      );
    },
  );

  it.each(THEMES)(
    '%s makes the rest wash strong enough to read as a colour',
    (theme) => {
      expect(shareOf(theme, '--row-tint')).toBeGreaterThanOrEqual(0.25);
    },
  );

  const cases = THEMES.flatMap((theme) =>
    COLORS.flatMap((color) =>
      (['--foreground', '--muted-foreground', '--hint'] as const).flatMap(
        (text) =>
          (['--sidebar', '--background'] as const).map(
            (ground) => [theme, color, text, ground] as const,
          ),
      ),
    ),
  );

  it.each(cases)(
    '%s: a %s row draws %s at 4.5:1 or more on %s, rest and hover',
    (theme, color, text, ground) => {
      const rowClass = PALETTE_ROW_CLASS[color];
      const ink = rgbOf(theme, drawnToken(rowClass, text));
      for (const share of ['--row-tint', '--row-tint-hover']) {
        const fill = washed(
          rgbOf(theme, `--group-${color}`),
          rgbOf(theme, ground),
          shareOf(theme, share),
        );
        expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
