import {
  FILE_LINES_MAX,
  type FileLines,
  type GitChange,
  type ReadFileLinesRequest,
} from '../../shared/contracts';
import {
  anchorComment,
  type ParsedFileDiff,
  parseFileDiff,
  quoteMatches,
} from './review-diff-model';
import type { ReviewComment } from './use-review-comments';

export type ReadFileLines = (
  request: ReadFileLinesRequest,
) => Promise<FileLines>;

/**
 * What is known of a comment's lines. `unchecked` is a line in no hunk with no
 * file to read, as on a paired device: it may well be untouched, so it is never
 * said to be outdated.
 */
export type Standing = 'stands' | 'outdated' | 'unchecked';

/** Starts the folder of a comment made on a file its host sent, whose lines were all in the diff. */
export const PULL_REQUEST_PLACE = 'pull-request:';

export function standingInDiff(
  comment: ReviewComment,
  change: GitChange,
  { hunks, truncatedLines }: ParsedFileDiff,
): Standing {
  if (anchorComment(comment, hunks).kind !== 'outdated') {
    return 'stands';
  }
  if (comment.side === 'new' && change.status === 'deleted') {
    return 'outdated';
  }
  const quoted = comment.quote.split('\n');
  const otherTextThere = hunks.some((hunk) =>
    hunk.rows.some((row) => {
      const line =
        comment.side !== 'new' ||
        comment.startLine === null ||
        row.kind === 'removed' ||
        row.newLine === null
          ? undefined
          : quoted[row.newLine - comment.startLine];
      return line !== undefined && !quoteMatches([row.text], line);
    }),
  );
  if (otherTextThere) {
    return 'outdated';
  }
  if (change.diff === null || truncatedLines !== null) {
    return 'unchecked';
  }
  return comment.side === 'old' || comment.folder.startsWith(PULL_REQUEST_PLACE)
    ? 'outdated'
    : 'unchecked';
}

/** Where the file itself puts a comment {@link standingInDiff} left unchecked. */
export async function standingOnDisk(
  comment: ReviewComment,
  folder: string,
  path: string,
  readFileLines: ReadFileLines,
): Promise<Standing> {
  if (comment.side !== 'new' || comment.startLine === null) {
    return 'unchecked';
  }
  const from = comment.startLine;
  const read = await readFileLines({
    dir: folder,
    path,
    at: 'worktree',
    from,
    to: Math.min(comment.endLine ?? from, from + FILE_LINES_MAX - 1),
  }).catch(() => null);
  if (read === null || read.unavailableReason !== null) {
    return 'unchecked';
  }
  return quoteMatches(read.lines, comment.quote) ? 'stands' : 'outdated';
}

/** Whether a comment is known to be outdated in a file the review lists, as its card shows it. */
export async function isOutdated(
  comment: ReviewComment,
  file: { folder: string; change: GitChange },
  readFileLines: ReadFileLines | undefined,
): Promise<boolean> {
  const inDiff = standingInDiff(
    comment,
    file.change,
    parseFileDiff(file.change.diff ?? null),
  );
  const standing =
    inDiff === 'unchecked' && readFileLines !== undefined
      ? await standingOnDisk(
          comment,
          file.folder,
          file.change.path,
          readFileLines,
        )
      : inDiff;
  return standing === 'outdated';
}
