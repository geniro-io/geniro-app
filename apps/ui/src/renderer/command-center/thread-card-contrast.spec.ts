import { describe, expect, it } from 'vitest';

import { contrast, rgbOf, THEMES } from '../__tests__/theme-contrast';
import { INACTIVE_CARD_CLASS } from './thread-card';

describe('a card idle for over a day', () => {
  it('fades no text: only its face takes an opacity', () => {
    const faded = INACTIVE_CARD_CLASS.split(' ').filter((name) =>
      /(^|:)opacity-/.test(name),
    );
    expect(faded.length).toBeGreaterThan(0);
    for (const name of faded) {
      expect(name).toMatch(/^\[&_\[data-slot=thread-card-face\]\]:/);
    }
  });

  it.each(THEMES)(
    '%s: its dimmed title reads at 4.5:1 or more on the card',
    (theme) => {
      expect(
        contrast(rgbOf(theme, '--muted-foreground'), rgbOf(theme, '--card')),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );
});
