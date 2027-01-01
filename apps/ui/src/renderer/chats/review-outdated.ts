import {
  FILE_LINES_MAX,
  type FileLines,
  type GitChange,
  type ReadFileLinesRequest,
} from '../../shared/contracts';
import { parseFileDiff, quoteMatches } from './review-diff-model';
import {
  type LinePlace,
  type PlacedLines,
  placeInDiff,
  type Standing,
} from './review-line-place';

export type ReadFileLines = (
  request: ReadFileLinesRequest,
) => Promise<FileLines>;

/** Whether the file itself has the quoted lines at the place the diff left unchecked. */
export async function standingOnDisk(
  quote: string,
  from: number,
  folder: string,
  path: string,
  readFileLines: ReadFileLines,
): Promise<Standing> {
  const height = quote.split('\n').length;
  const read = await readFileLines({
    dir: folder,
    path,
    at: 'worktree',
    from,
    to: from + Math.min(height, FILE_LINES_MAX) - 1,
  }).catch(() => null);
  if (read === null || read.unavailableReason !== null) {
    return 'unchecked';
  }
  return quoteMatches(read.lines, quote) ? 'stands' : 'outdated';
}

/** Where a comment stands in a file the review lists, as its card shows it. */
export async function placeNow(
  comment: PlacedLines,
  file: { folder: string; change: GitChange },
  readFileLines: ReadFileLines | undefined,
): Promise<LinePlace> {
  const { change, folder } = file;
  const place = placeInDiff(
    comment,
    change,
    parseFileDiff(change.diff ?? null),
  );
  const { standing, start } = place;
  if (
    standing !== 'unchecked' ||
    start === null ||
    readFileLines === undefined
  ) {
    return place;
  }
  return settled(
    place,
    await standingOnDisk(
      comment.quote,
      start,
      folder,
      change.path,
      readFileLines,
    ),
  );
}

/** A place the diff left unchecked, with what the file said of it. */
export function settled(place: LinePlace, onDisk: Standing): LinePlace {
  return onDisk === 'outdated'
    ? { standing: 'outdated', start: null }
    : { standing: onDisk, start: place.start };
}
