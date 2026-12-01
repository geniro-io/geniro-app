import { describe, expect, it } from 'vitest';

import { readSaveGroupArgs } from './save-group.reader';

describe('readSaveGroupArgs', () => {
  const cases: [string, Record<string, unknown>, boolean][] = [
    ['accepts a new group', { name: 'Work' }, true],
    [
      'accepts a change that clears the folder rule',
      { id: 'g-1', name: 'Work', autoCwd: null },
      true,
    ],
    ['refuses a blank name', { name: '   ' }, false],
    ['refuses an unknown key', { name: 'Work', pinned: true }, false],
  ];

  it.each(cases)('%s', (_title, args, ok) => {
    expect(readSaveGroupArgs(args).ok).toBe(ok);
  });
});
