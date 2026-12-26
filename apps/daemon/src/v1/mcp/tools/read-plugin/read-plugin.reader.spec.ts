import { describe, expect, it } from 'vitest';

import { readReadPluginArgs } from './read-plugin.reader';

describe('readReadPluginArgs', () => {
  it('takes no arguments and a slug, and refuses a path in its place', () => {
    expect(readReadPluginArgs({})).toEqual({ ok: true, query: {} });
    expect(readReadPluginArgs({ slug: 'deploys' })).toEqual({
      ok: true,
      query: { slug: 'deploys' },
    });
    expect(readReadPluginArgs({ slug: '../deploys' }).ok).toBe(false);
  });
});
