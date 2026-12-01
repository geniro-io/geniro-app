import { describe, expect, it } from 'vitest';

import { readSaveProjectArgs } from './save-project.reader';

describe('readSaveProjectArgs', () => {
  it('reads a create, and a change by its projectId', () => {
    expect(
      readSaveProjectArgs({
        name: 'Atlas',
        folder: '/work/atlas',
        approval: 'auto',
      }),
    ).toEqual({
      ok: true,
      query: { name: 'Atlas', folder: '/work/atlas', approval: 'auto' },
    });
    expect(
      readSaveProjectArgs({
        projectId: 'p1',
        name: 'Atlas',
        folder: '/work/atlas',
        model: null,
      }),
    ).toEqual({
      ok: true,
      query: { projectId: 'p1', name: 'Atlas', folder: '/work/atlas' },
    });
  });

  it('refuses a misspelt field instead of dropping it', () => {
    expect(
      readSaveProjectArgs({
        name: 'Atlas',
        folder: '/work/atlas',
        run_id: 'r1',
      }),
    ).toMatchObject({ ok: false });
  });

  it('refuses a blank name and a concurrency past the ceiling', () => {
    expect(
      readSaveProjectArgs({ name: '   ', folder: '/work/atlas' }),
    ).toMatchObject({ ok: false });
    expect(
      readSaveProjectArgs({
        name: 'Atlas',
        folder: '/work/atlas',
        autopilotMaxConcurrent: 99,
      }),
    ).toMatchObject({ ok: false });
  });
});
