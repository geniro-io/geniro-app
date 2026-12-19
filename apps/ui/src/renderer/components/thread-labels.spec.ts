import { describe, expect, it } from 'vitest';

import {
  contrast,
  fillOver,
  rgbOf,
  THEMES,
  washed,
} from '../__tests__/theme-contrast';
import {
  type ThreadAttention,
  threadStatusChipVariants,
} from './thread-labels';
import { cn } from './ui/utils';

const ATTENTIONS: readonly ThreadAttention[] = [
  'blocked',
  'working',
  'monitoring',
  'question',
  'quiet',
  'inactive',
  'done',
];

/** The last class of a kind the chip draws, its `/N` opacity split off. */
function lastOf(
  classes: string,
  prefix: 'bg' | 'text',
): { token: string; share: number | null } {
  const match = classes
    .split(' ')
    .filter((name) => new RegExp(`^${prefix}-[a-z-]+(/\\d+)?$`).test(name))
    .at(-1);
  if (match === undefined) {
    throw new Error(`the chip draws no ${prefix} colour: ${classes}`);
  }
  const [name, share] = match.slice(prefix.length + 1).split('/');
  return {
    token: `--${name!}`,
    share: share === undefined ? null : Number(share) / 100,
  };
}

const cases = THEMES.flatMap((theme) =>
  ATTENTIONS.flatMap((attention) =>
    [false, true].flatMap((flagAlone) =>
      (['--card', '--background'] as const).map(
        (ground) => [theme, attention, flagAlone, ground] as const,
      ),
    ),
  ),
);

describe('threadStatusChipVariants', () => {
  it.each(cases)(
    '%s: a %s chip (flag alone: %s) reads at 4.5:1 or more on %s',
    (theme, attention, flagAlone, ground) => {
      const classes = cn(threadStatusChipVariants({ attention, flagAlone }));
      const under = rgbOf(theme, ground);
      const bg = lastOf(classes, 'bg');
      const fill =
        bg.share === null
          ? fillOver(theme, bg.token, under)
          : washed(rgbOf(theme, bg.token), under, bg.share);
      const text = lastOf(classes, 'text');
      const ink =
        text.share === null
          ? rgbOf(theme, text.token)
          : washed(rgbOf(theme, text.token), fill, text.share);
      expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
    },
  );
});
