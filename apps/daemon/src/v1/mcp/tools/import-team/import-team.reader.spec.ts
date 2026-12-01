import { describe, expect, it } from 'vitest';

import { readImportTeamArgs } from './import-team.reader';

describe('readImportTeamArgs', () => {
  const cases: [string, Record<string, unknown>, boolean][] = [
    ['accepts an absolute yaml path', { path: '/Users/me/crew.yaml' }, true],
    ['refuses a relative path', { path: 'crew.yaml' }, false],
    ['refuses a json file', { path: '/Users/me/crew.json' }, false],
  ];

  it.each(cases)('%s', (_title, args, ok) => {
    expect(readImportTeamArgs(args).ok).toBe(ok);
  });
});
