import { describe, expect, it } from 'vitest';

import { readDeleteGroupArgs } from './delete-group.reader';

describe('readDeleteGroupArgs', () => {
  const cases: [string, Record<string, unknown>, boolean][] = [
    ['accepts an id', { id: 'g-1' }, true],
    ['refuses a missing id', {}, false],
  ];

  it.each(cases)('%s', (_title, args, ok) => {
    expect(readDeleteGroupArgs(args).ok).toBe(ok);
  });
});
