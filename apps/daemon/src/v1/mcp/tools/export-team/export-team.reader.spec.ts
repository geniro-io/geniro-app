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
    ['refuses a missing slug', { path: '/Users/me/crew.yml' }, false],
  ];

  it.each(cases)('%s', (_title, args, ok) => {
    expect(readExportTeamArgs(args).ok).toBe(ok);
  });
});
