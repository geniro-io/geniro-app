import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PALETTE_ROW_CLASS } from './palette';

const THEMES_DIR = join(__dirname, '../../styles/themes');

function shareOf(theme: string, token: string): number {
  const css = readFileSync(join(THEMES_DIR, theme), 'utf8');
  const match = new RegExp(`${token}:\\s*(\\d+)%`).exec(css);
  if (match?.[1] === undefined) {
    throw new Error(`${token} is not declared in ${theme}`);
  }
  return Number(match[1]);
}

describe('PALETTE_ROW_CLASS', () => {
  it.each(Object.keys(PALETTE_ROW_CLASS))(
    'tints a %s row through the theme shares, rest and hover',
    (color) => {
      expect(PALETTE_ROW_CLASS[color as keyof typeof PALETTE_ROW_CLASS]).toBe(
        `bg-group-${color}/(--row-tint) hover:bg-group-${color}/(--row-tint-hover)`,
      );
    },
  );

  it.each(['light.css', 'dark.css'])(
    '%s makes the hover wash stronger than the rest wash',
    (theme) => {
      expect(shareOf(theme, '--row-tint-hover')).toBeGreaterThan(
        shareOf(theme, '--row-tint'),
      );
    },
  );

  it.each(['light.css', 'dark.css'])(
    '%s makes the rest wash strong enough to read as a colour',
    (theme) => {
      expect(shareOf(theme, '--row-tint')).toBeGreaterThanOrEqual(25);
    },
  );
});
