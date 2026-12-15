import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { managerFolderPath } from '../../command-center/utils/manager-folder';
import { SYSTEM_ANALYSIS_DIR_NAME } from '../../system-analysis/utils/system-analysis-folder';
import {
  scheduleFireFolder,
  TASK_WORKTREES_DIR_NAME,
  taskRunFolder,
} from '../../tasks/utils/task-worktree';
import { TEAMS_DIR_NAME } from '../../teams/utils/team-library-paths';
import { isOwnWorkFolder } from './own-work-folders';

let root: string;
let data: string;
let project: string;

function made(path: string): string {
  mkdirSync(path, { recursive: true });
  return path;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'own-work-folders-'));
  data = made(join(root, 'Geniro'));
  project = made(join(root, 'Geniro-project'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('isOwnWorkFolder', () => {
  it('holds for every folder geniro makes for an agent, and a folder inside it', () => {
    const worktrees = join(data, TASK_WORKTREES_DIR_NAME);
    const kinds = [
      taskRunFolder(
        { id: 'task-1', folder: null },
        project,
        'geniro/task-1',
        worktrees,
      ),
      scheduleFireFolder(worktrees, 'fire-1'),
      managerFolderPath(data),
      join(data, SYSTEM_ANALYSIS_DIR_NAME),
      join(data, TEAMS_DIR_NAME),
      join(data, 'practice', 'shop-website'),
    ];
    for (const kind of kinds) {
      const inside = made(join(kind, 'apps'));
      expect([kind, isOwnWorkFolder(kind, data)]).toEqual([kind, true]);
      expect([inside, isOwnWorkFolder(inside, data)]).toEqual([inside, true]);
    }
  });

  it.each([
    ['the data folder itself', '.'],
    ['a folder somebody made in it', 'userput'],
    ['the folder the worktrees stand in', 'worktrees'],
    ['a name that only starts like the worktrees', 'worktreesX/a'],
    ['the folder the practice sample stands in', 'practice'],
    ['another folder beside the practice sample', 'practice/mine'],
    ['a name that only starts like the manager chat', 'command-center-2'],
    ['a work folder’s name further down', 'userput/worktrees/a'],
    ['another folder geniro keeps files in', 'attachments/run-1'],
  ])('is false for %s', (_what, path) => {
    expect(isOwnWorkFolder(made(join(data, path)), data)).toBe(false);
  });

  it('is false for a project, the folder above and a folder that is gone', () => {
    expect(isOwnWorkFolder(project, data)).toBe(false);
    expect(isOwnWorkFolder(root, data)).toBe(false);
    expect(isOwnWorkFolder(join(data, 'worktrees', 'gone'), data)).toBe(false);
  });

  it('reads a link as the folder it leads to', () => {
    const worktree = made(join(data, 'worktrees', 'task-1'));
    const outward = join(data, 'worktrees', 'link');
    symlinkSync(project, outward);
    const sideways = join(data, 'worktrees', 'sideways');
    symlinkSync(made(join(data, 'userput')), sideways);
    const inward = join(root, 'inward');
    symlinkSync(worktree, inward);
    const linkedData = join(root, 'linked-data');
    symlinkSync(data, linkedData);

    expect(isOwnWorkFolder(outward, data)).toBe(false);
    expect(isOwnWorkFolder(sideways, data)).toBe(false);
    expect(isOwnWorkFolder(inward, data)).toBe(true);
    expect(isOwnWorkFolder(realpathSync(worktree), linkedData)).toBe(true);
  });
});
