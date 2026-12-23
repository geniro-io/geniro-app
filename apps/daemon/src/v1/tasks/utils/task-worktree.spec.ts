import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { environment } from '../../../environments';
import {
  TASK_WORKTREES_DIR_NAME,
  taskRunFolder,
  taskWorktreesRoot,
} from './task-worktree';

describe('taskRunFolder', () => {
  it("is the card's own folder among the worktrees", () => {
    expect(taskRunFolder('t1', '/data/worktrees')).toBe('/data/worktrees/t1');
  });
});

describe('taskWorktreesRoot', () => {
  it('is the worktrees folder under the userData folder Electron main makes worktrees in', () => {
    expect(taskWorktreesRoot()).toBe(
      join(environment.userDataDir, TASK_WORKTREES_DIR_NAME),
    );
  });
});
