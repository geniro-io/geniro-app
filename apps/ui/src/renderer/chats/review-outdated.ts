import {
  FILE_LINES_MAX,
  type FileLines,
  type GitChange,
  type ReadFileLinesRequest,
} from '../../shared/contracts';
import { comparable, parseFileDiff, quoteMatches } from './review-diff-model';
import {
  type LinePlace,
  type PlacedLines,
  placeInDiff,
  type Standing,
  TWIN,
} from './review-line-place';

export type ReadFileLines = (
  request: ReadFileLinesRequest,
) => Promise<FileLines>;

/**
 * Whether the file has more to say of a place than the diff: one the diff left
 * unchecked, or one without `context`, whose copy may stand in no hunk.
 */
export function asksFile(
  { side, context }: PlacedLines,
  { standing, start }: LinePlace,
): boolean {
  return (
    start !== null &&
    (standing === 'unchecked' ||
      (standing === 'stands' && side === 'new' && !context))
  );
}

/** Every line of the file; null where it cannot be read. */
async function wholeFile(
  folder: string,
  path: string,
  readFileLines: ReadFileLines,
): Promise<string[] | null> {
  const lines: string[] = [];
  for (;;) {
    const read = await readFileLines({
      dir: folder,
      path,
      at: 'worktree',
      from: lines.length + 1,
      to: lines.length + FILE_LINES_MAX,
    }).catch(() => null);
    if (read === null || read.unavailableReason !== null) {
      return null;
    }
    lines.push(...read.lines);
    if (read.lines.length === 0 || lines.length >= read.total) {
      return lines;
    }
  }
}

/** Whether the file itself has the quoted lines at `from`, and there alone where no `context` tells them from a copy. */
export async function standingOnDisk(
  { quote, context }: PlacedLines,
  from: number,
  folder: string,
  path: string,
  readFileLines: ReadFileLines,
): Promise<Standing | 'twin'> {
  const height = quote.split('\n').length;
  if (!context) {
    const lines = await wholeFile(folder, path, readFileLines);
    if (lines === null) {
      return 'unchecked';
    }
    const all = lines.map(comparable);
    const wanted = quote.split('\n').map(comparable);
    const starts = all.flatMap((_, at) =>
      wanted.every((line, offset) => line === all[at + offset]) ? [at + 1] : [],
    );
    if (starts.length > 1) {
      return 'twin';
    }
    return starts[0] === from ? 'stands' : 'outdated';
  }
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
  if (readFileLines === undefined || !asksFile(comment, place)) {
    return place;
  }
  return settled(
    place,
    await standingOnDisk(
      comment,
      place.start!,
      folder,
      change.path,
      readFileLines,
    ),
  );
}

/** A place the file was asked about, with what it said; the diff's own answer where it said nothing. */
export function settled(
  place: LinePlace,
  onDisk: Standing | 'twin',
): LinePlace {
  if (onDisk === 'twin') {
    return TWIN;
  }
  if (onDisk === 'unchecked') {
    return place;
  }
  return { standing: onDisk, start: onDisk === 'stands' ? place.start : null };
}
