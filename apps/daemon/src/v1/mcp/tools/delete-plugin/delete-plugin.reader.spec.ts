import { describe, expect, it } from 'vitest';

import { readDeletePluginArgs } from './delete-plugin.reader';

describe('readDeletePluginArgs', () => {
  const cases: [string, Record<string, unknown>, boolean][] = [
    ['accepts a slug', { slug: 'prod-deploys' }, true],
    ['refuses a slug with spaces', { slug: 'Prod deploys!' }, false],
  ];

  it.each(cases)('%s', (_title, args, ok) => {
    expect(readDeletePluginArgs(args).ok).toBe(ok);
  });
});
