import { describe, expect, it } from 'vitest';

import type { TaskRunPlace } from '../../runs/runs.types';
import { workplaceOf } from './run-workplace';

describe('workplaceOf', () => {
  it.each<[string, string | null, string, TaskRunPlace | null, unknown]>([
    [
      'a checkout run whose folder stands under a directory named worktrees',
      't1',
      '/dev/worktrees/normal-project',
      'checkout',
      'checkout',
    ],
    [
      'a run with its recorded worktree',
      't1',
      '/data/worktrees/t1',
      'worktree',
      'worktree',
    ],
    [
      'a run older than the record, in its worktree',
      't1',
      '/data/worktrees/t1',
      null,
      'worktree',
    ],
    [
      'a thread a card was attached to',
      't1',
      '/dev/worktrees/feature',
      null,
      null,
    ],
    ['a run whose card was deleted', null, '/dev/acme', 'checkout', null],
  ])('%s', (_, taskId, cwd, workplace, expected) => {
    expect(workplaceOf({ taskId, cwd, workplace })).toBe(expected);
  });
});
