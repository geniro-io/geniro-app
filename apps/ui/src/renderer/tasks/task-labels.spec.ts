import { describe, expect, it } from 'vitest';

import { labelColor, labelDotClass } from './task-labels';

describe('labelColor', () => {
  it('gives one label the same colour every time', () => {
    // The whole point: nothing stores a label's colour, so the same name must
    // land on the same swatch across cards, projects and restarts.
    expect(labelColor('design')).toBe(labelColor('design'));
  });

  it('survives an empty label rather than indexing off the palette', () => {
    expect(labelDotClass('')).toMatch(/^bg-group-[a-z]+$/);
  });
});
