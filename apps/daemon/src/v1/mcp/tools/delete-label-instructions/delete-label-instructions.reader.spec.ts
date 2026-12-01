import { describe, expect, it } from 'vitest';

import { readDeleteLabelInstructionsArgs } from './delete-label-instructions.reader';

describe('readDeleteLabelInstructionsArgs', () => {
  const cases: [string, Record<string, unknown>, boolean][] = [
    ['accepts an id', { id: 'li-1' }, true],
    ['refuses a missing id', {}, false],
    ['refuses an unknown key', { id: 'li-1', label: 'bug' }, false],
  ];

  it.each(cases)('%s', (_title, args, ok) => {
    expect(readDeleteLabelInstructionsArgs(args).ok).toBe(ok);
  });
});
