import { describe, expect, it } from 'vitest';

import { readDeleteProjectArgs } from './delete-project.reader';

describe('readDeleteProjectArgs', () => {
  it('reads the projectId and refuses anything else', () => {
    expect(readDeleteProjectArgs({ projectId: 'p1' })).toEqual({
      ok: true,
      query: { projectId: 'p1' },
    });
    expect(readDeleteProjectArgs({})).toMatchObject({ ok: false });
    expect(
      readDeleteProjectArgs({ projectId: 'p1', force: true }),
    ).toMatchObject({ ok: false });
  });
});
