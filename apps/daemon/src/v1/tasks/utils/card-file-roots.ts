import { localMediaRoots } from '../../agents/utils/local-media-roots';
import type { Task } from '../entity/task.entity';

/**
 * The folders a card's files may come from: those its run works in and writes
 * scratch files to, the card's project folder (`.geniro/` included) and the
 * card's own folder and worktree. Copying a file onto a card and reading a
 * card's picture back both draw on this one set.
 */
export function cardFileRoots(
  runFolder: string | null,
  projectFolder: string | null,
  card: Pick<Task, 'folder' | 'worktreePath'>,
): string[] {
  return [
    ...new Set(
      [
        ...localMediaRoots(runFolder),
        projectFolder,
        card.folder,
        card.worktreePath,
      ].filter((root): root is string => root !== null),
    ),
  ];
}
