import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PALETTE_ROW_CLASS } from './palette';

const THEMES_DIR = join(__dirname, '../../styles/themes');
const THEMES = ['light.css', 'dark.css'] as const;

function declarations(theme: string): Map<string, string> {
  const css = readFileSync(join(THEMES_DIR, theme), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  return new Map(
    [...css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map(
      (match) => [match[1]!, match[2]!.trim()] as const,
    ),
  );
}

function valueOf(theme: string, token: string): string {
  const value = declarations(theme).get(token);
  if (value === undefined) {
    throw new Error(`${token} is not declared in ${theme}`);
  }
  const alias = /^var\((--[a-z0-9-]+)\)$/.exec(value);
  return alias === null ? value : valueOf(theme, alias[1]!);
}

function shareOf(theme: string, token: string): number {
  const match = /^(\d+)%$/.exec(valueOf(theme, token));
  if (match?.[1] === undefined) {
    throw new Error(`${token} in ${theme} is not a percentage`);
  }
  return Number(match[1]) / 100;
}

type Rgb = readonly [number, number, number];

function rgbOf(theme: string, token: string): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(valueOf(theme, token))?.[1];
  if (hex === undefined) {
    throw new Error(`${token} in ${theme} is not a six-digit hex colour`);
  }
  return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

function washed(hue: Rgb, ground: Rgb, share: number): Rgb {
  return hue.map((c, i) => c * share + ground[i]! * (1 - share)) as [
    number,
    number,
    number,
  ];
}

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
