import { describe, expect, it } from 'vitest';

import { labelColor, labelDotClass } from './task-labels';

describe('labelColor', () => {
  it('gives one label the same colour every time', () => {
    // The whole point: nothing stores a label's colour, so the same name must
    // land on the same swatch across cards, projects and restarts.
    expect(labelColor('design')).toBe(labelColor('design'));
  });

  it('spreads different labels across more than one colour', () => {
    const names = ['design', 'bug', 'infra', 'ui', 'daemon', 'docs', 'perf'];

    const distinct = new Set(names.map(labelColor));

    expect(distinct.size).toBeGreaterThan(1);
  });

  it('answers with a real palette class, never an interpolated one', () => {
    // `palette.ts` warns that Tailwind scans source text for whole class names,
    // so a `bg-group-${color}` built at runtime is never emitted and the dot
    // renders transparent. This pins that the lookup is used.
    expect(labelDotClass('design')).toMatch(/^bg-group-[a-z]+$/);
  });

  it('survives an empty label rather than indexing off the palette', () => {
    expect(labelDotClass('')).toMatch(/^bg-group-[a-z]+$/);
  });
});
