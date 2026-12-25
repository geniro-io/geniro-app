import {
  FILE_LINES_MAX,
  type FileLines,
  type GitChange,
  type ReadFileLinesRequest,
} from '../../shared/contracts';
import {
  anchorComment,
  parseFileDiff,
  quoteMatches,
} from './review-diff-model';
import type { ReviewComment } from './use-review-comments';

export type ReadFileLines = (
  request: ReadFileLinesRequest,
) => Promise<FileLines>;

/** Whether the lines a comment quoted still stand in the file itself: a line shown around a hunk is in no diff. */
export async function standsOnDisk(
  comment: ReviewComment,
  folder: string,
  path: string,
  readFileLines: ReadFileLines,
): Promise<boolean> {
  if (comment.side !== 'new' || comment.startLine === null) {
    return false;
  }
  const from = comment.startLine;
  const read = await readFileLines({
    dir: folder,
    path,
    at: 'worktree',
    from,
    to: Math.min(comment.endLine ?? from, from + FILE_LINES_MAX - 1),
  });
  return (
    read.unavailableReason === null && quoteMatches(read.lines, comment.quote)
  );
}

/** Whether a comment is outdated in a file the review lists, as its card shows it. */
export async function isOutdated(
  comment: ReviewComment,
  file: { folder: string; change: GitChange },
  readFileLines: ReadFileLines | undefined,
): Promise<boolean> {
  if (
    anchorComment(comment, parseFileDiff(file.change.diff).hunks).kind !==
    'outdated'
  ) {
    return false;
  }
  if (readFileLines === undefined) {
    return true;
  }
  return !(await standsOnDisk(
    comment,
    file.folder,
    file.change.path,
    readFileLines,
  ).catch(() => false));
}
