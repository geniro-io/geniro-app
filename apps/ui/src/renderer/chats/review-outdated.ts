import {
  FILE_LINES_MAX,
  type FileLines,
  type GitChange,
  type ReadFileLinesRequest,
} from '../../shared/contracts';
import { hashText } from '../../shared/hash-text';
import {
  anchorComment,
  draftStartIn,
  lineHash,
  type LinePins,
  linesOfSide,
  type ParsedFileDiff,
  parseFileDiff,
  pinnedStarts,
  quoteMatches,
  quoteStarts,
  sameBlob,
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

export interface Placement {
  standing: Standing;
  /** Its first line while the diff can tell it, else null. */
  start: number | null;
  /** Whether a hunk shows the lines there. */
  inHunks: boolean;
}

/** Whether every line a comment kept beside its quote still stands beside the one at `start`. */
function neighboursStand(
  {
    above,
    below,
  }: Pick<NonNullable<ReviewComment['context']>, 'above' | 'below'>,
  start: number,
  height: number,
  lines: ReadonlyMap<number, string>,
): boolean {
  const matches = (hash: number, at: number): boolean => {
    const line = lines.get(at);
    return line !== undefined && lineHash(line) === hash;
  };
  return (
    above.every((hash, at) => matches(hash, start - 1 - at)) &&
    below.every((hash, at) => matches(hash, start + height + at))
  );
}

/** Whether the file on disk may yet tell the lines: no place has all its neighbours, and the hunks do not show all of the stored one. */
function diskMayTell(
  comment: PlacedLines,
  context: NonNullable<ReviewComment['context']>,
  starts: readonly number[],
  lines: ReadonlyMap<number, string>,
): boolean {
  if (comment.side !== 'new' || comment.folder.startsWith(PULL_REQUEST_PLACE)) {
    return false;
  }
  const height = comment.quote.split('\n').length;
  const whole = starts.some((start) =>
    neighboursStand(context, start, height, lines),
  );
  if (whole || comment.startLine === null) {
    return false;
  }
  const last = comment.startLine + height - 1 + context.below.length;
  for (let at = comment.startLine - context.above.length; at <= last; at += 1) {
    if (!lines.has(at)) {
      return true;
    }
  }
  return false;
}

/** What the diff says of a comment whose lines no hunk shows. */
function standingWithout(
  comment: PlacedLines,
  change: GitChange,
  { hunks, truncatedLines }: ParsedFileDiff,
): Standing {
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

/** A comment, or a field being written, as far as its lines go. */
export type PlacedLines = Pick<
  ReviewComment,
  'side' | 'folder' | 'startLine' | 'endLine' | 'quote' | 'context'
>;

/** A removed line keeps its base number, so only that number will do. */
function removedStart(
  { quote, startLine }: PlacedLines,
  { hunks }: ParsedFileDiff,
): number | null {
  if (startLine === null) {
    return null;
  }
  const removed = new Set(
    hunks.flatMap((hunk) =>
      hunk.rows.flatMap((row) => (row.kind === 'removed' ? [row.oldLine] : [])),
    ),
  );
  return removed.has(startLine) &&
    removed.has(startLine + quote.split('\n').length - 1) &&
    quoteStarts(quote, 'old', hunks).includes(startLine)
    ? startLine
    : null;
}

/**
 * The place in a changed diff that the base file's own numbering confirms:
 * one the neighbours single out has to be pinned there too, so a lone copy of
 * the lines is never taken for them.
 */
function pinnedStart(
  quote: string,
  context: NonNullable<ReviewComment['context']>,
  pins: LinePins,
  single: number | null,
  { hunks }: ParsedFileDiff,
  lines: ReadonlyMap<number, string>,
): number | null {
  const height = quote.split('\n').length;
  const [over, under] = pinnedStarts(hunks, pins, height);
  if (single !== null && (single === over || single === under)) {
    return single;
  }
  if (over === null || over !== under) {
    return null;
  }
  const there = Array.from({ length: height }, (_, at) => lines.get(over + at));
  // Lines the base has and no hunk shows are the same lines still.
  if (pins.above.gap === 0) {
    return there.every((line) => line === undefined) ? over : null;
  }
  return there.every((line) => line !== undefined) &&
    quoteMatches(there, quote) &&
    neighboursStand(context, over, height, lines)
    ? over
    : null;
}

/**
 * Where the diff's own hunks put a comment — the one answer the card, the send
 * and an open field read. In a changed diff a comment that kept its neighbours
 * moves only where its place is proven; an older one takes the line nearest its
 * old number.
 */
export function placeInDiff(
  comment: PlacedLines,
  change: GitChange,
  parsed: ParsedFileDiff,
): Placement {
  const { hunks } = parsed;
  if (comment.side === 'file') {
    return { standing: 'stands', start: null, inHunks: true };
  }
  const { context, side } = comment;
  if (context === null) {
    const where = anchorComment(comment, hunks);
    if (where.kind === 'line') {
      return { standing: 'stands', start: where.startLine, inHunks: true };
    }
  } else {
    const starts = quoteStarts(comment.quote, side, hunks);
    if (
      comment.startLine !== null &&
      context.diff === hashText(change.diff ?? '')
    ) {
      return {
        standing: 'stands',
        start: comment.startLine,
        inHunks: starts.includes(comment.startLine),
      };
    }
    const lines = linesOfSide(hunks, side);
    const single =
      starts.length === 0
        ? null
        : draftStartIn(
            {
              side,
              quote: comment.quote,
              above: context.above,
              below: context.below,
            },
            hunks,
            lines,
          );
    const { pins } = context;
    if (
      pins !== null &&
      parsed.base !== null &&
      parsed.truncatedLines === null &&
      sameBlob(pins.base, parsed.base)
    ) {
      const start =
        side === 'old'
          ? removedStart(comment, parsed)
          : pinnedStart(comment.quote, context, pins, single, parsed, lines);
      return start === null
        ? { standing: 'outdated', start: null, inHunks: false }
        : { standing: 'stands', start, inHunks: lines.has(start) };
    }
    // With nothing to pin by, only the stored line can be confirmed, a removed one only while it still is.
    if (
      single !== null &&
      single === comment.startLine &&
      (side === 'new' || removedStart(comment, parsed) !== null)
    ) {
      return { standing: 'stands', start: single, inHunks: true };
    }
    if (starts.length > 0) {
      return {
        standing: diskMayTell(comment, context, starts, lines)
          ? 'unchecked'
          : 'outdated',
        start: null,
        inHunks: false,
      };
    }
  }
  return {
    standing: standingWithout(comment, change, parsed),
    start: null,
    inHunks: false,
  };
}

export function standingInDiff(
  comment: ReviewComment,
  change: GitChange,
  parsed: ParsedFileDiff,
): Standing {
  return placeInDiff(comment, change, parsed).standing;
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
  const above = comment.context?.above ?? [];
  const below = comment.context?.below ?? [];
  const end = comment.endLine ?? comment.startLine;
  const height = end - comment.startLine + 1;
  const from = comment.startLine - above.length;
  // A window read short of its neighbours could not tell a copy from the lines.
  if (
    height <= FILE_LINES_MAX &&
    height + above.length + below.length > FILE_LINES_MAX
  ) {
    return 'unchecked';
  }
  if (from < 1) {
    return 'outdated';
  }
  const read = await readFileLines({
    dir: folder,
    path,
    at: 'worktree',
    from,
    to: Math.min(end + below.length, from + FILE_LINES_MAX - 1),
  }).catch(() => null);
  if (read === null || read.unavailableReason !== null) {
    return 'unchecked';
  }
  const quoted = read.lines.slice(above.length, above.length + height);
  const lines = new Map(read.lines.map((line, at) => [from + at, line]));
  return quoteMatches(quoted, comment.quote) &&
    neighboursStand({ above, below }, comment.startLine, height, lines)
    ? 'stands'
    : 'outdated';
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
    parseFileDiff(file.change.diff),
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
