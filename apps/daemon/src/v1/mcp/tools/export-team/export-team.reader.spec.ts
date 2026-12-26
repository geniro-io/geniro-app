import { describe, expect, it } from 'vitest';

import { readExportTeamArgs } from './export-team.reader';

describe('readExportTeamArgs', () => {
  const cases: [string, Record<string, unknown>, boolean][] = [
    [
      'accepts a slug and an absolute path',
      { slug: 'release-crew', path: '/Users/me/crew.yml' },
      true,
    ],
    [
      'refuses a relative path',
      { slug: 'release-crew', path: 'crew.yml' },
      false,
    ],
    [
      'accepts an agent instead of a team',
      { agent: 'iris', path: '/Users/me/iris.yml' },
      true,
    ],
    ['refuses a missing path', { slug: 'release-crew' }, false],
  ];

  it.each(cases)('%s', (_title, args, ok) => {
    expect(readExportTeamArgs(args).ok).toBe(ok);
  });
});
