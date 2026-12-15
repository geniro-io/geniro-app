import { realpathSync } from 'node:fs';
import { join } from 'node:path';

import { MANAGER_DIR_NAME } from '../../command-center/utils/manager-folder';
import { SYSTEM_ANALYSIS_DIR_NAME } from '../../system-analysis/utils/system-analysis-folder';
import { TASK_WORKTREES_DIR_NAME } from '../../tasks/utils/task-worktree';
import { TEAMS_DIR_NAME } from '../../teams/utils/team-library-paths';
import { isWithinDirectory } from './path-within';

/**
 * TWIN: `PRACTICE_DIR_NAME` and `PRACTICE_SAMPLE_FOLDER_NAME` in
 * `apps/ui/src/main/practice-folder.ts`, which makes the sample folder.
 */
export const PRACTICE_DIR_NAME = 'practice';
export const PRACTICE_SAMPLE_FOLDER_NAME = 'shop-website';

/** Folders geniro makes for agents to work in, by their path under the data folder. */
const WORK_FOLDERS: readonly string[] = [
  MANAGER_DIR_NAME,
  SYSTEM_ANALYSIS_DIR_NAME,
  TEAMS_DIR_NAME,
  join(PRACTICE_DIR_NAME, PRACTICE_SAMPLE_FOLDER_NAME),
];

/** Folders that hold one work folder per task or run and are not one themselves. */
const WORK_FOLDER_PARENTS: readonly string[] = [TASK_WORKTREES_DIR_NAME];

/**
 * Whether `cwd` is a folder geniro made for agents to work in, or one inside
 * it. Both paths are read through links, so a link counts as what it leads to.
 */
export function isOwnWorkFolder(cwd: string, userDataDir: string): boolean {
  let folder: string;
  let data: string;
  try {
    folder = realpathSync.native(cwd);
    data = realpathSync.native(userDataDir);
  } catch {
    return false;
  }
  return (
    WORK_FOLDERS.some((name) => isWithinDirectory(folder, join(data, name))) ||
    WORK_FOLDER_PARENTS.some((name) => {
      const parent = join(data, name);
      return folder !== parent && isWithinDirectory(folder, parent);
    })
  );
}
