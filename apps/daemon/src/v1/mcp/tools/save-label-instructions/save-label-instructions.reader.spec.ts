import { describe, expect, it } from 'vitest';

import { readSaveLabelInstructionsArgs } from './save-label-instructions.reader';

describe('readSaveLabelInstructionsArgs', () => {
  const cases: [string, Record<string, unknown>, boolean][] = [
    [
      'accepts a global label',
      { label: 'bug', instructions: 'Check the logs first.' },
      true,
    ],
    [
      'accepts a project scope and an id',
      {
        id: 'li-1',
        label: 'bug',
        projectId: 'p-1',
        instructions: 'Use the staging db.',
      },
      true,
    ],
    [
      'refuses a control character in the label',
      { label: 'bu\u0000g', instructions: 'x' },
      false,
    ],
    [
      'refuses blank instructions',
      { label: 'bug', instructions: '   ' },
      false,
    ],
    [
      'refuses an unknown key',
      { label: 'bug', instructions: 'x', colour: 'red' },
      false,
    ],
  ];

  it.each(cases)('%s', (_title, args, ok) => {
    expect(readSaveLabelInstructionsArgs(args).ok).toBe(ok);
  });
});
