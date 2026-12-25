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
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;
const TRUNCATION_NOTICE =
  /^… (\d+) more lines — open the file to read the rest\.$/;
const BINARY_NOTICE = /^Binary files .+ differ$/;
const BINARY_PATCH = 'GIT binary patch';

const SIGN: Record<DiffRowKind, string> = {
  context: ' ',
  added: '+',
  removed: '-',
  note: ' ',
};

export function parseFileDiff(diff: string | null): ParsedFileDiff {
  if (diff === null) {
    return { hunks: [], notes: [], binary: false, truncatedLines: null };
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
      if (line.startsWith('rename from ')) {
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
  return { hunks: binary ? [] : hunks, notes, binary, truncatedLines };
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
