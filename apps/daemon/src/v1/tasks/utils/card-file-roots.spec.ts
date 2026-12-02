import { tmpdir } from 'node:os';

import { describe, expect, it } from 'vitest';

import { cardFileRoots } from './card-file-roots';

describe('cardFileRoots', () => {
  it("holds the temp folders, the run's folder, the project's and the card's own", () => {
    expect(
      cardFileRoots('/work/run', '/work/project', {
        folder: '/work/card',
        worktreePath: '/data/worktrees/task-1',
      }),
    ).toEqual([
      '/tmp',
      ...(tmpdir() === '/tmp' ? [] : [tmpdir()]),
      '/work/run',
      '/work/project',
      '/work/card',
      '/data/worktrees/task-1',
    ]);
  });

  it('leaves out what a card does not have and names each folder once', () => {
    expect(
      cardFileRoots(null, '/work/project', {
        folder: '/work/project',
        worktreePath: null,
      }),
    ).toEqual([
      '/tmp',
      ...(tmpdir() === '/tmp' ? [] : [tmpdir()]),
      '/work/project',
    ]);
  });
});
