import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const THEMES_DIR = join(__dirname, '../styles/themes');

export const THEMES = ['light.css', 'dark.css'] as const;

export type Rgb = readonly [number, number, number];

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

/** A token's value in a theme, aliases followed. */
export function valueOf(theme: string, token: string): string {
  const value = declarations(theme).get(token);
  if (value === undefined) {
    throw new Error(`${token} is not declared in ${theme}`);
  }
  const alias = /^var\((--[a-z0-9-]+)\)$/.exec(value);
  return alias === null ? value : valueOf(theme, alias[1]!);
}

/** A token that holds a percentage, as a share of one. */
export function shareOf(theme: string, token: string): number {
  const match = /^(\d+)%$/.exec(valueOf(theme, token));
  if (match?.[1] === undefined) {
    throw new Error(`${token} in ${theme} is not a percentage`);
  }
  return Number(match[1]) / 100;
}

/** A token that holds a six-digit hex colour. */
export function rgbOf(theme: string, token: string): Rgb {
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

/** The WCAG contrast ratio of two colours. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/** `hue` laid over `ground` at `share`. */
export function washed(hue: Rgb, ground: Rgb, share: number): Rgb {
  return hue.map((c, i) => c * share + ground[i]! * (1 - share)) as [
    number,
    number,
    number,
  ];
}

/**
 * A fill token drawn over `ground`: a solid colour, or a soft fill
 * (`color-mix(in srgb, var(--hue) N%, transparent)`) laid over it.
 */
export function fillOver(theme: string, token: string, ground: Rgb): Rgb {
  const mix =
    /^color-mix\(in srgb, var\((--[a-z0-9-]+)\) (\d+)%, transparent\)$/.exec(
      valueOf(theme, token),
    );
  if (mix === null) {
    return rgbOf(theme, token);
  }
  return washed(rgbOf(theme, mix[1]!), ground, Number(mix[2]) / 100);
}
