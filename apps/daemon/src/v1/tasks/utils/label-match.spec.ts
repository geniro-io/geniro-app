import { describe, expect, it } from 'vitest';

import { labelKey, toExistingLabels } from './label-match';

describe('toExistingLabels', () => {
  const inUse = new Map([
    ['Bug', 12],
    ['bug', 2],
    ['Investigation', 4],
    ['ui', 3],
  ]);

  it('writes bug, BUG and bugs as the Bug most cards wear, and says so', () => {
    expect(toExistingLabels(['bug', 'BUG', 'bugs'], inUse)).toEqual({
      labels: ['Bug'],
      taken: [
        { asked: 'bug', existing: 'Bug' },
        { asked: 'BUG', existing: 'Bug' },
        { asked: 'bugs', existing: 'Bug' },
      ],
    });
  });

  it('keeps a label the board does not have, and one already written as it stands', () => {
    expect(toExistingLabels(['Bug', 'performance'], inUse)).toEqual({
      labels: ['Bug', 'performance'],
      taken: [],
    });
  });

  it('treats only a trailing plural s as the same word, never a short word or a double s', () => {
    expect(labelKey('Investigations')).toBe('investigation');
    expect(labelKey('ios')).toBe('ios');
    expect(labelKey('access')).toBe('access');
  });
});
