import { describe, expect, it } from 'vitest';

import { readDeleteTeamArgs } from './delete-team.reader';

describe('readDeleteTeamArgs', () => {
  const cases: [string, Record<string, unknown>, boolean][] = [
    ['accepts a slug', { slug: 'release-crew' }, true],
    ['refuses an empty slug', { slug: '' }, false],
    ['refuses an unknown key', { slug: 'release-crew', force: true }, false],
  ];

  it.each(cases)('%s', (_title, args, ok) => {
    expect(readDeleteTeamArgs(args).ok).toBe(ok);
  });
});
