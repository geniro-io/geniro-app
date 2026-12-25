import { hashText } from '../../shared/hash-text';
import {
  changedSpans,
  type DiffLineKind,
  type WordSpan,
} from './diff-word-spans';

export type { WordSpan } from './diff-word-spans';

export type DiffRowKind = 'context' | 'added' | 'removed' | 'note';

export interface DiffRow {
  kind: DiffRowKind;
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  context: string;
  rows: DiffRow[];
}

export interface ParsedFileDiff {
  hunks: DiffHunk[];
  notes: string[];
  binary: boolean;
  truncatedLines: number | null;
  /** The blob of the file the diff is from, all zeros for a new one; null when git named none. */
  base: string | null;
}

/** What picked lines hang on in the base file, whose numbers no later edit moves. */
export interface LinePins {
  base: string;
  /** The base line over the picked ones, 0 for the file's start, and how far it is. */
  above: { line: number; gap: number };
  /** The one under them, its line null for the end of a new file; null when the diff shows neither. */
  below: { line: number | null; gap: number } | null;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;
const TRUNCATION_NOTICE =
  /^… (\d+) more lines — open the file to read the rest\.$/;
const BINARY_NOTICE = /^Binary files .+ differ$/;
const BINARY_PATCH = 'GIT binary patch';
const BLOBS = /^index ([0-9a-f]+)\.\./;

const SIGN: Record<DiffRowKind, string> = {
  context: ' ',
  added: '+',
  removed: '-',
  note: ' ',
};

export function parseFileDiff(diff: string | null): ParsedFileDiff {
  if (diff === null) {
    return {
      hunks: [],
      notes: [],
      binary: false,
      truncatedLines: null,
      base: null,
    };
  }
  const lines = diff.split('\n');
  let end = lines.length;
  while (end > 0 && lines[end - 1] === '') {
    end -= 1;
  }
  let truncatedLines: number | null = null;
  const notice = end > 0 ? TRUNCATION_NOTICE.exec(lines[end - 1]!) : null;
  if (notice !== null) {
    truncatedLines = Number(notice[1]);
    end -= 1;
    while (end > 0 && lines[end - 1] === '') {
      end -= 1;
    }
  }

  const notes: string[] = [];
  const hunks: DiffHunk[] = [];
  let binary = false;
  let current: DiffHunk | null = null;
  let oldLeft = 0;
  let newLeft = 0;
  let oldNumber = 0;
  let newNumber = 0;
  let oldMode: string | null = null;
  let base: string | null = null;
  for (let index = 0; index < end; index += 1) {
    const line = lines[index]!;
    const header = HUNK_HEADER.exec(line);
    if (header !== null && oldLeft <= 0 && newLeft <= 0) {
      current = hunkOf(header);
      hunks.push(current);
      oldLeft = current.oldLines;
      newLeft = current.newLines;
      oldNumber = current.oldStart;
      newNumber = current.newStart;
      continue;
    }
    if (current === null) {
      if (line.startsWith('index ')) {
        base = BLOBS.exec(line)?.[1] ?? null;
      } else if (line.startsWith('rename from ')) {
        notes.push(`Renamed from ${line.slice('rename from '.length)}`);
      } else if (line.startsWith('copy from ')) {
        notes.push(`Copied from ${line.slice('copy from '.length)}`);
      } else if (line.startsWith('old mode ')) {
        oldMode = line.slice('old mode '.length);
      } else if (line.startsWith('new mode ')) {
        if (oldMode !== null) {
          notes.push(
            `Mode changed ${oldMode} → ${line.slice('new mode '.length)}`,
          );
        }
        oldMode = null;
      } else if (BINARY_NOTICE.test(line) || line === BINARY_PATCH) {
        binary = true;
        break;
      }
      continue;
    }
    if (line.startsWith('\\')) {
      current.rows.push({
        kind: 'note',
        oldLine: null,
        newLine: null,
        text: line,
      });
      continue;
    }
    if (oldLeft <= 0 && newLeft <= 0) {
      continue;
    }
    if (line.startsWith('+')) {
      current.rows.push({
        kind: 'added',
        oldLine: null,
        newLine: newNumber,
        text: line.slice(1),
      });
      newNumber += 1;
      newLeft -= 1;
    } else if (line.startsWith('-')) {
      current.rows.push({
        kind: 'removed',
        oldLine: oldNumber,
        newLine: null,
        text: line.slice(1),
      });
      oldNumber += 1;
      oldLeft -= 1;
    } else {
      current.rows.push({
        kind: 'context',
        oldLine: oldNumber,
        newLine: newNumber,
        text: line.startsWith(' ') ? line.slice(1) : line,
      });
      oldNumber += 1;
      newNumber += 1;
      oldLeft -= 1;
      newLeft -= 1;
    }
  }
  return { hunks: binary ? [] : hunks, notes, binary, truncatedLines, base };
}

/** Whether two abbreviations name one blob: git lengthens them as a repository grows. */
export function sameBlob(a: string, b: string): boolean {
  return a.startsWith(b) || b.startsWith(a);
}

const EMPTY_BLOB = /^0+$/;

/** The first and last line a hunk covers on one side; an empty side starts after the line it names. */
function rangeOf(start: number, count: number): [number, number] {
  const first = count === 0 ? start + 1 : start;
  return [first, first + count - 1];
}

/** The base line behind new-side line `line`, or null for an added one. */
export function oldLineOf(
  hunks: readonly DiffHunk[],
  line: number,
): number | null {
  let shift = 0;
  for (const hunk of hunks) {
    const [first, last] = rangeOf(hunk.newStart, hunk.newLines);
    if (line < first) {
      break;
    }
    if (line <= last) {
      return hunk.rows.find((row) => row.newLine === line)?.oldLine ?? null;
    }
    shift += hunk.newLines - hunk.oldLines;
  }
  return line - shift;
}

/** Where base line `line` stands in the new file, or null once a hunk removes it. */
export function newLineOf(
  hunks: readonly DiffHunk[],
  line: number,
): number | null {
  let shift = 0;
  for (const hunk of hunks) {
    const [first, last] = rangeOf(hunk.oldStart, hunk.oldLines);
    if (line < first) {
      break;
    }
    if (line <= last) {
      return hunk.rows.find((row) => row.oldLine === line)?.newLine ?? null;
    }
    shift += hunk.newLines - hunk.oldLines;
  }
  return line + shift;
}

/** The last new-side line the diff shows. */
function lastShown(hunks: readonly DiffHunk[]): number {
  const last = hunks.at(-1);
  return last === undefined ? 0 : rangeOf(last.newStart, last.newLines)[1];
}

/** The pins of the lines `start`–`end`; null where the diff does not say what its base is. */
export function pinsOf(
  { hunks, base, truncatedLines }: ParsedFileDiff,
  side: 'new' | 'old',
  start: number,
  end: number,
): LinePins | null {
  if (base === null || truncatedLines !== null) {
    return null;
  }
  const unchanged = Array.from({ length: end - start + 1 }, (_, at) =>
    side === 'old' ? start + at : oldLineOf(hunks, start + at),
  );
  if (unchanged.every((line) => line !== null)) {
    return {
      base,
      above: { line: unchanged[0]!, gap: 0 },
      below: { line: unchanged.at(-1)!, gap: 0 },
    };
  }
  let over = start - 1;
  while (over > 0 && oldLineOf(hunks, over) === null) {
    over -= 1;
  }
  let below: LinePins['below'] = null;
  for (let line = end + 1; line <= lastShown(hunks); line += 1) {
    const old = oldLineOf(hunks, line);
    if (old !== null) {
      below = { line: old, gap: line - end };
      break;
    }
  }
  if (below === null && EMPTY_BLOB.test(base)) {
    below = { line: null, gap: lastShown(hunks) - end };
  }
  return {
    base,
    above: {
      line: over > 0 ? oldLineOf(hunks, over)! : 0,
      gap: start - over,
    },
    below,
  };
}

/** Where the pins put the first of `height` picked lines in this diff, by the one above and the one below. */
export function pinnedStarts(
  hunks: readonly DiffHunk[],
  { above, below }: LinePins,
  height: number,
): [number | null, number | null] {
  const over = newLineOf(hunks, above.line);
  const under =
    below === null
      ? null
      : below.line === null
        ? lastShown(hunks)
        : newLineOf(hunks, below.line);
  return [
    over === null ? null : over + above.gap,
    under === null ? null : under - below!.gap - height + 1,
  ];
}

function hunkOf(header: RegExpExecArray): DiffHunk {
  return {
    oldStart: Number(header[1]),
    oldLines: header[2] === undefined ? 1 : Number(header[2]),
    newStart: Number(header[3]),
    newLines: header[4] === undefined ? 1 : Number(header[4]),
    context: (header[5] ?? '').trim(),
    rows: [],
  };
}

export function pairedWordSpans(hunk: DiffHunk): Map<number, WordSpan[]> {
  const lines = hunk.rows.map((row) => SIGN[row.kind] + row.text);
  const kinds = hunk.rows.map((row): DiffLineKind => {
    if (row.kind === 'removed') {
      return 'removed';
    }
    return row.kind === 'added' ? 'added' : 'other';
  });
  const spans = new Map<number, WordSpan[]>();
  for (const [index, span] of changedSpans(lines, kinds)) {
    if (span.end > span.start) {
      spans.set(index, [{ start: span.start - 1, end: span.end - 1 }]);
    }
  }
  return spans;
}

export interface CommentAnchorInput {
  side: 'new' | 'old' | 'file';
  startLine: number | null;
  endLine: number | null;
  quote: string;
}

export type CommentAnchor =
  | { kind: 'file' }
  | { kind: 'line'; side: 'new' | 'old'; startLine: number; endLine: number }
  | { kind: 'outdated' };

interface SideRow {
  number: number;
  text: string;
}

/** TWIN of the daemon's `hidden-text.ts`: a stored quote has these taken out, so a line is compared without them. */
const HIDDEN_TEXT =
  /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/u;
const EMOJI_JOINER =
  /(?<=\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F]?)\u200D(?=\p{Extended_Pictographic})/gu;
const EMOJI_PRESENTATION = /(?<=\p{Emoji}\p{Emoji_Modifier}?)[\uFE0E\uFE0F]/gu;
const HIDDEN_TEXT_EVERYWHERE = new RegExp(HIDDEN_TEXT.source, 'gu');
const EMOJI_MARKS = new RegExp(
  `${EMOJI_JOINER.source}|${EMOJI_PRESENTATION.source}`,
  'gu',
);

/** `value` as the daemon stores a quote: hidden characters out, tabs and line breaks kept. */
export function withoutHiddenText(value: string): string {
  const clean = (part: string): string =>
    part.replace(HIDDEN_TEXT_EVERYWHERE, (hidden) =>
      /[\t\n\r]/.test(hidden) ? hidden : '',
    );
  let kept = '';
  let from = 0;
  for (const mark of value.matchAll(EMOJI_MARKS)) {
    kept += clean(value.slice(from, mark.index)) + mark[0];
    from = mark.index + mark[0].length;
  }
  return kept + clean(value.slice(from));
}

function comparable(line: string): string {
  return withoutHiddenText(line).trimEnd();
}

/** A neighbouring line as a comment keeps it. */
export function lineHash(text: string): number {
  return hashText(comparable(text));
}

/** Whether `lines`, read from the file, are the lines a comment quoted. */
export function quoteMatches(lines: readonly string[], quote: string): boolean {
  const wanted = quote.split('\n');
  return (
    lines.length === wanted.length &&
    lines.every(
      (line, index) => comparable(line) === comparable(wanted[index]!),
    )
  );
}

export function anchorComment(
  comment: CommentAnchorInput,
  hunks: readonly DiffHunk[],
): CommentAnchor {
  if (comment.side === 'file') {
    return { kind: 'file' };
  }
  const starts = quoteStarts(comment.quote, comment.side, hunks);
  if (starts.length === 0) {
    return { kind: 'outdated' };
  }
  const chosen = nearestLine(starts, comment.startLine);
  return {
    kind: 'line',
    side: comment.side,
    startLine: chosen,
    endLine: chosen + comment.quote.split('\n').length - 1,
  };
}

/** The line numbers at which the lines of `quote` stand on `side`, in file order. */
export function quoteStarts(
  quote: string,
  side: 'new' | 'old',
  hunks: readonly DiffHunk[],
): number[] {
  const rows = sideRows(hunks, side);
  const wanted = quote.split('\n').map(comparable);
  return rows.flatMap((row, index) =>
    matchesAt(rows, index, wanted) ? [row.number] : [],
  );
}

/** The lines of `side` the hunks show, by their number. */
export function linesOfSide(
  hunks: readonly DiffHunk[],
  side: 'new' | 'old',
): ReadonlyMap<number, string> {
  return new Map(
    sideRows(hunks, side).map(({ number, text }) => [number, text]),
  );
}

/**
 * Where quoted lines stand in a diff that changed since they were picked; null
 * unless the lines `above` or `below` them, hashed, then single out one place.
 */
export function draftStartIn(
  draft: {
    side: 'new' | 'old';
    quote: string;
    above: readonly number[];
    below: readonly number[];
  },
  hunks: readonly DiffHunk[],
  lines: ReadonlyMap<number, string>,
): number | null {
  const { side, quote, above, below } = draft;
  const height = quote.split('\n').length;
  const stillThere = (
    saved: readonly number[],
    from: number,
    step: 1 | -1,
  ): boolean =>
    saved.length > 0 &&
    saved.every((hash, at) => {
      const now = lines.get(from + at * step);
      return now !== undefined && lineHash(now) === hash;
    });
  const starts = quoteStarts(quote, side, hunks);
  const vouched = starts.flatMap((start) => {
    const sides =
      Number(stillThere(above, start - 1, -1)) +
      Number(stillThere(below, start + height, 1));
    return sides === 0 ? [] : [{ start, sides }];
  });
  const [one] = vouched;
  // Among copies, one side is not enough: the other copy may be the line that was picked.
  return vouched.length === 1 && (one!.sides === 2 || starts.length === 1)
    ? one!.start
    : null;
}

/** Of `lines`, never empty, the one nearest `target`. */
export function nearestLine(
  lines: readonly number[],
  target: number | null,
): number {
  if (target === null) {
    return lines[0]!;
  }
  return lines.reduce((best, line) =>
    Math.abs(line - target) < Math.abs(best - target) ? line : best,
  );
}

function sideRows(hunks: readonly DiffHunk[], side: 'new' | 'old'): SideRow[] {
  const byNumber = new Map<number, string>();
  for (const hunk of hunks) {
    for (const row of hunk.rows) {
      const number = side === 'new' ? row.newLine : row.oldLine;
      if (number !== null && !byNumber.has(number)) {
        byNumber.set(number, comparable(row.text));
      }
    }
  }
  return [...byNumber]
    .sort(([a], [b]) => a - b)
    .map(([number, text]) => ({ number, text }));
}

function matchesAt(
  rows: readonly SideRow[],
  start: number,
  wanted: readonly string[],
): boolean {
  const first = rows[start]!.number;
  return wanted.every((text, offset) => {
    const row = rows[start + offset];
    return (
      row !== undefined && row.number === first + offset && row.text === text
    );
  });
}
