import {
  ChevronsDown,
  ChevronsUp,
  MessageSquarePlus,
  Plus,
} from 'lucide-react';
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  FILE_LINES_MAX,
  type FileLines,
  type GitChange,
  type GitChangeStatus,
  type ReadFileLinesRequest,
} from '../../shared/contracts';
import { CopyButton } from '../components/copy-button';
import { DiffFigures } from '../components/diff-figures';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { languageForPath } from '../components/ui/code-language';
import { FoldChevron } from '../components/ui/fold-chevron';
import { highlightLines } from '../components/ui/highlight-lines';
import { cn } from '../components/ui/utils';
import { DIFF_ROW_LIMIT } from './diff-view';
import { foldOnPress } from './fold-press';
import { markHiddenChars } from './hidden-char-marks';
import {
  ReviewCommentEditor,
  ReviewCommentThread,
  reviewLineLabel,
} from './review-comment-thread';
import { countComments, ReviewCommentsMark } from './review-comments-mark';
import {
  anchorComment,
  type DiffHunk,
  type DiffRow,
  pairedWordSpans,
  parseFileDiff,
  quoteMatches,
  quoteStarts,
  type WordSpan,
} from './review-diff-model';
import { type ReviewTarget, useReviewEntries } from './review-memory';
import type {
  ReviewComment,
  ReviewCommentInput,
  ReviewController,
} from './use-review-comments';

export const STATUS_META: Record<
  GitChangeStatus,
  { label: string; className: string }
> = {
  added: { label: 'added', className: 'text-success' },
  modified: { label: 'modified', className: 'text-muted-foreground' },
  deleted: { label: 'deleted', className: 'text-destructive' },
  renamed: { label: 'renamed', className: 'text-warning' },
  copied: { label: 'copied', className: 'text-warning' },
  untracked: { label: 'new · not staged', className: 'text-success' },
};

const EXPAND_STEP = 20;

const ROW_GRID =
  'grid grid-cols-(--review-gutter) items-stretch font-mono text-xs leading-5';

const NUMBER_CELL =
  'px-[8px] text-right whitespace-nowrap text-muted-foreground tabular-nums select-none';

const GUTTER_TINT: Record<DiffRow['kind'], string> = {
  context: 'bg-muted/40',
  added: 'bg-success/20',
  removed: 'bg-destructive/20',
  note: 'bg-muted/40',
};

const BAND_ROW =
  'grid grid-cols-(--review-gutter) items-stretch bg-info/10 font-mono text-xs leading-5 text-muted-foreground';

const BAND_GUTTER =
  'col-span-(--review-numbers) flex items-center justify-center bg-info/20';

const BAND_BUTTON =
  'flex size-[20px] cursor-pointer items-center justify-center rounded-md text-[12px] text-info focus-outline is-hover:bg-info/20';

/** The number columns a file's rows need, each as wide as its longest number, and where the code starts: an added file has no old side, a deleted one no new side. */
export function gutterOf(
  hunks: readonly DiffHunk[],
  rows: readonly { oldLine: number | null; newLine: number | null }[],
): { old: boolean; new: boolean; style: CSSProperties } {
  const hasOld =
    hunks.some((hunk) => hunk.oldLines > 0) ||
    rows.some((row) => row.oldLine !== null);
  const hasNew =
    hunks.some((hunk) => hunk.newLines > 0) ||
    rows.some((row) => row.newLine !== null);
  const highest = Math.max(
    0,
    ...hunks.map((hunk) =>
      Math.max(hunk.oldStart + hunk.oldLines, hunk.newStart + hunk.newLines),
    ),
    ...rows.map((row) => Math.max(row.oldLine ?? 0, row.newLine ?? 0)),
  );
  const number = `calc(${Math.max(2, String(highest).length)}ch + 16px)`;
  const numbers = [hasOld, hasNew].filter(Boolean).length;
  return {
    old: hasOld,
    new: hasNew,
    style: {
      '--review-gutter': [
        ...Array.from({ length: numbers }, () => number),
        '1.25rem',
        'minmax(0,1fr)',
      ].join(' '),
      '--review-code-column': numbers + 2,
      '--review-numbers': Math.max(1, numbers),
    } as CSSProperties,
  };
}

const ROW_TINT: Record<DiffRow['kind'], string> = {
  context: '',
  added: 'bg-success/10',
  removed: 'bg-destructive/10',
  note: 'text-muted-foreground',
};

const SIGN: Record<DiffRow['kind'], string> = {
  context: ' ',
  added: '+',
  removed: '−',
  note: ' ',
};

type Side = 'new' | 'old';

interface PlacedRow {
  key: string;
  kind: DiffRow['kind'];
  oldLine: number | null;
  newLine: number | null;
  code: ReactNode;
}

function lineKey(side: Side, line: number): string {
  return `${side}:${line}`;
}

/** The line a comment being written now starts on; null where two lines, or none, could be meant. */
function draftStart(
  draft: Extract<ReviewTarget, { kind: 'lines' }>,
  hunks: readonly DiffHunk[],
): number | null {
  const starts = quoteStarts(draft.quote, draft.side, hunks);
  if (starts.includes(draft.start)) {
    return draft.start;
  }
  return starts.length === 1 ? starts[0]! : null;
}

function withMarks(
  text: string,
  spans: readonly WordSpan[],
  tone: string,
): ReactNode {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [index, span] of spans.entries()) {
    if (span.start > at) {
      parts.push(
        <Fragment key={`t${index}`}>
          {markHiddenChars(text.slice(at, span.start))}
        </Fragment>,
      );
    }
    parts.push(
      <span key={index} className={cn('rounded-sm', tone)}>
        {markHiddenChars(text.slice(span.start, span.end))}
      </span>,
    );
    at = span.end;
  }
  parts.push(<Fragment key="rest">{markHiddenChars(text.slice(at))}</Fragment>);
  return parts;
}

function highlightedHunk(hunk: DiffHunk, language: string | null): ReactNode[] {
  const spans = pairedWordSpans(hunk);
  const newSide = hunk.rows.flatMap((row, index) =>
    row.kind === 'context' || row.kind === 'added' ? [index] : [],
  );
  const oldSide = hunk.rows.flatMap((row, index) =>
    row.kind === 'removed' ? [index] : [],
  );
  const code: ReactNode[] = hunk.rows.map((row) => markHiddenChars(row.text));
  for (const indexes of [newSide, oldSide]) {
    const lit = highlightLines(
      indexes.map((index) => hunk.rows[index]!.text),
      language,
      markHiddenChars,
    );
    indexes.forEach((index, at) => {
      code[index] = lit[at];
    });
  }
  for (const [index, marks] of spans) {
    const row = hunk.rows[index]!;
    if (marks.length > 0) {
      code[index] = withMarks(
        row.text,
        marks,
        row.kind === 'removed' ? 'bg-destructive/25' : 'bg-success/25',
      );
    }
  }
  return code;
}

function newEnd(hunk: DiffHunk): number {
  return hunk.newStart + Math.max(hunk.newLines, 1) - 1;
}

/**
 * One changed file as a card: its header with Viewed and a whole-file comment,
 * and its unified diff with line numbers, highlighting, the comments made on it
 * and the arrows that read more of the file around each hunk.
 */
export function ReviewFileCard({
  folder,
  place,
  change,
  comments,
  review,
  readFileLines,
  host = null,
  commentable = true,
  open,
  onToggleOpen,
  viewed,
  changedSinceViewed,
  onViewedChange,
}: {
  folder: string;
  /** The worktree's name, for a file outside the thread's own folder. */
  place: string | null;
  change: GitChange;
  comments: readonly ReviewComment[];
  review: ReviewController;
  readFileLines?: (request: ReadFileLinesRequest) => Promise<FileLines>;
  host?: 'GitHub' | 'GitLab' | null;
  /** False where comments cannot be written, as in an archived thread. */
  commentable?: boolean;
  open: boolean;
  onToggleOpen: (open: boolean) => void;
  viewed: boolean;
  changedSinceViewed: boolean;
  onViewedChange: (viewed: boolean) => void;
}): React.JSX.Element {
  const meta = STATUS_META[change.status];
  const targets = useReviewEntries('targets');
  const fileKey = `${folder}\0${change.path}`;
  const [restored] = useState(() => targets.read(fileKey));
  const [target, setTargetState] = useState<ReviewTarget | null>(restored);
  const setTarget = (next: ReviewTarget | null): void => {
    setTargetState(next);
    targets.write(fileKey, next);
  };
  const [anchor, setAnchor] = useState<{ side: Side; line: number } | null>(
    null,
  );
  const add = async (input: Omit<ReviewCommentInput, 'folder' | 'path'>) => {
    await review.add({ folder, path: change.path, ...input });
  };

  return (
    <section
      data-slot="review-file-card"
      data-path={change.path}
      className="rounded-lg border border-border bg-card">
      <header
        data-slot="review-file-heading"
        onClick={foldOnPress(() => onToggleOpen(!open))}
        className={cn(
          'relative z-10 flex cursor-pointer flex-wrap items-center gap-2 rounded-lg bg-card px-3 py-2',
          open && 'rounded-b-none border-b border-border',
        )}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? `Fold ${change.path}` : `Unfold ${change.path}`}
          className="cursor-pointer text-muted-foreground"
          onClick={() => onToggleOpen(!open)}>
          <FoldChevron open={open} className="size-4" />
        </button>
        <span className="min-w-0 font-mono text-xs break-all text-foreground">
          {place === null ? null : (
            <span className="text-muted-foreground" title={folder}>
              {place}:{' '}
            </span>
          )}
          {change.oldPath === null ? null : (
            <span className="text-muted-foreground">{change.oldPath} → </span>
          )}
          {change.path}
        </span>
        <CopyButton text={change.path} label="Copy path" />
        <span className={cn('text-xs', meta.className)}>{meta.label}</span>
        <DiffFigures added={change.added} removed={change.removed} />
        <ReviewCommentsMark counts={countComments(comments)} size="header" />
        {changedSinceViewed ? (
          <span className="text-xs text-warning">
            Changed since you viewed it
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          {commentable ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="text-muted-foreground"
              aria-label={`Comment on ${change.path}`}
              title="Comment on the whole file"
              onClick={() => {
                onToggleOpen(true);
                setTarget({ kind: 'file' });
              }}>
              <MessageSquarePlus className="size-4" aria-hidden />
            </Button>
          ) : null}
          <Checkbox
            checked={viewed}
            onCheckedChange={onViewedChange}
            label="Viewed"
            aria-label={`Viewed ${change.path}`}
            compact
          />
        </span>
      </header>
      {open ? (
        <FileBody
          folder={folder}
          change={change}
          comments={comments}
          review={review}
          readFileLines={readFileLines}
          host={host}
          commentable={commentable}
          fileKey={fileKey}
          target={commentable ? target : null}
          autoFocus={target !== restored}
          setTarget={setTarget}
          anchor={anchor}
          setAnchor={setAnchor}
          add={add}
        />
      ) : null}
    </section>
  );
}

function FileBody({
  folder,
  change,
  comments,
  review,
  readFileLines,
  host,
  commentable,
  fileKey,
  target,
  autoFocus,
  setTarget,
  anchor,
  setAnchor,
  add,
}: {
  folder: string;
  change: GitChange;
  comments: readonly ReviewComment[];
  review: ReviewController;
  readFileLines?: (request: ReadFileLinesRequest) => Promise<FileLines>;
  host: 'GitHub' | 'GitLab' | null;
  commentable: boolean;
  fileKey: string;
  target: ReviewTarget | null;
  autoFocus: boolean;
  setTarget: (target: ReviewTarget | null) => void;
  anchor: { side: Side; line: number } | null;
  setAnchor: (anchor: { side: Side; line: number } | null) => void;
  add: (input: Omit<ReviewCommentInput, 'folder' | 'path'>) => Promise<void>;
}): React.JSX.Element {
  const parsed = useMemo(() => parseFileDiff(change.diff), [change.diff]);
  const language = languageForPath(change.path);
  const lit = useMemo(
    () => parsed.hunks.map((hunk) => highlightedHunk(hunk, language)),
    [parsed, language],
  );
  const [showAll, setShowAll] = useState(false);
  const [revealedAbove, setRevealedAbove] = useState<
    ReadonlyMap<number, number>
  >(new Map());
  const [revealedBelow, setRevealedBelow] = useState(0);
  const [extra, setExtra] = useState<ReadonlyMap<number, string>>(new Map());
  const [total, setTotal] = useState<number | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [onDisk, setOnDisk] = useState<ReadonlyMap<string, boolean>>(new Map());
  const asked = useRef(new Set<string>());
  const draft = target?.kind === 'lines' ? target : null;
  const draftId =
    draft === null
      ? ''
      : `draft:${draft.start}:${draft.quote}\0${change.diff ?? ''}`;
  const unanchored = useMemo(() => {
    const gone: Pick<
      ReviewComment,
      'id' | 'startLine' | 'endLine' | 'quote'
    >[] = comments.filter(
      (comment) =>
        comment.side === 'new' &&
        comment.startLine !== null &&
        anchorComment(comment, parsed.hunks).kind === 'outdated',
    );
    if (draft?.side === 'new' && draftStart(draft, parsed.hunks) === null) {
      gone.push({
        id: draftId,
        startLine: draft.start,
        endLine: draft.end,
        quote: draft.quote,
      });
    }
    return gone;
  }, [comments, parsed, draft, draftId]);
  useEffect(() => {
    if (readFileLines === undefined) {
      return;
    }
    for (const comment of unanchored) {
      const key = `${comment.id}:${comment.quote}`;
      if (asked.current.has(key) || comment.startLine === null) {
        continue;
      }
      asked.current.add(key);
      const from = comment.startLine;
      const to = Math.min(comment.endLine ?? from, from + FILE_LINES_MAX - 1);
      void readFileLines({
        dir: folder,
        path: change.path,
        at: 'worktree',
        from,
        to,
      })
        .then((read) => {
          const same =
            read.unavailableReason === null &&
            quoteMatches(read.lines, comment.quote);
          setOnDisk((current) => new Map(current).set(comment.id, same));
        })
        .catch(() => undefined);
    }
  }, [unanchored, readFileLines, folder, change.path]);
  const expandable =
    readFileLines !== undefined &&
    parsed.hunks.length > 0 &&
    (change.status === 'modified' ||
      change.status === 'renamed' ||
      change.status === 'copied');
  const lastHunk = parsed.hunks[parsed.hunks.length - 1];
  const lastLine =
    lastHunk === undefined ? null : Math.max(1, newEnd(lastHunk));
  const measured = useRef<string | null>(null);
  useEffect(() => {
    if (!expandable || lastLine === null || readFileLines === undefined) {
      return;
    }
    const key = `${lastLine}\0${change.diff ?? ''}`;
    if (measured.current === key) {
      return;
    }
    measured.current = key;
    void readFileLines({
      dir: folder,
      path: change.path,
      at: 'worktree',
      from: lastLine,
      to: lastLine,
    })
      .then((read) => {
        if (read.unavailableReason === null) {
          setTotal(read.total);
        }
      })
      .catch(() => undefined);
  }, [expandable, lastLine, readFileLines, folder, change.path, change.diff]);

  const reveal = async (
    from: number,
    to: number,
    apply: (count: number) => void,
  ): Promise<void> => {
    if (readFileLines === undefined || to < from) {
      return;
    }
    const read = await readFileLines({
      dir: folder,
      path: change.path,
      at: 'worktree',
      from,
      to,
    });
    if (read.unavailableReason !== null) {
      setReadError(read.unavailableReason);
      return;
    }
    setReadError(null);
    setTotal(read.total);
    setExtra((current) => {
      const next = new Map(current);
      read.lines.forEach((line, index) => next.set(from + index, line));
      return next;
    });
    apply(read.lines.length);
  };

  const lineText = useMemo(() => {
    const sides = {
      new: new Map<number, string>(),
      old: new Map<number, string>(),
    };
    for (const hunk of parsed.hunks) {
      for (const row of hunk.rows) {
        if (row.newLine !== null && row.kind !== 'removed') {
          sides.new.set(row.newLine, row.text);
        }
        if (row.oldLine !== null && row.kind !== 'added') {
          sides.old.set(row.oldLine, row.text);
        }
      }
    }
    for (const [line, text] of extra) {
      if (!sides.new.has(line)) {
        sides.new.set(line, text);
      }
    }
    return sides;
  }, [parsed, extra]);

  const quoteOf = (side: Side, start: number, end: number): string => {
    const lines: string[] = [];
    for (let line = start; line <= end; line += 1) {
      const text = lineText[side].get(line);
      if (text !== undefined) {
        lines.push(text);
      }
    }
    return lines.join('\n');
  };

  const lines = (side: Side, start: number, end: number): ReviewTarget => ({
    kind: 'lines',
    side,
    start,
    end,
    quote: quoteOf(side, start, end),
  });

  const rows: { hunkIndex: number; band: boolean; row: PlacedRow }[] = [];
  let budget = showAll ? Number.POSITIVE_INFINITY : DIFF_ROW_LIMIT;
  let hidden = 0;
  parsed.hunks.forEach((hunk, hunkIndex) => {
    rows.push({
      hunkIndex,
      band: true,
      row: {
        key: `band:${hunkIndex}`,
        kind: 'note',
        oldLine: null,
        newLine: null,
        code: null,
      },
    });
    const above = revealedAbove.get(hunkIndex) ?? 0;
    const offset = hunk.oldStart - hunk.newStart;
    for (let line = hunk.newStart - above; line < hunk.newStart; line += 1) {
      const text = extra.get(line);
      if (text !== undefined) {
        rows.push({
          hunkIndex,
          band: false,
          row: {
            key: `x:${line}`,
            kind: 'context',
            oldLine: line + offset,
            newLine: line,
            code: text,
          },
        });
      }
    }
    hunk.rows.forEach((row, index) => {
      if (budget <= 0) {
        hidden += 1;
        return;
      }
      budget -= 1;
      rows.push({
        hunkIndex,
        band: false,
        row: {
          key: `r:${hunkIndex}:${index}`,
          kind: row.kind,
          oldLine: row.kind === 'added' ? null : row.oldLine,
          newLine: row.kind === 'removed' ? null : row.newLine,
          code: lit[hunkIndex]![index],
        },
      });
    });
  });
  const last = parsed.hunks[parsed.hunks.length - 1];
  if (last !== undefined && hidden === 0) {
    const lastNew = newEnd(last);
    const offset = last.oldStart + last.oldLines - 1 - lastNew;
    for (let line = lastNew + 1; line <= lastNew + revealedBelow; line += 1) {
      const text = extra.get(line);
      if (text !== undefined) {
        rows.push({
          hunkIndex: parsed.hunks.length,
          band: false,
          row: {
            key: `x:${line}`,
            kind: 'context',
            oldLine: line + offset,
            newLine: line,
            code: text,
          },
        });
      }
    }
  }
  const revealedText = rows.filter((entry) => entry.row.key.startsWith('x:'));
  const revealedLit = highlightLines(
    revealedText.map((entry) => String(entry.row.code)),
    language,
    markHiddenChars,
  );
  revealedText.forEach((entry, index) => {
    entry.row.code = revealedLit[index];
  });

  const shown = new Set<string>();
  for (const { row } of rows) {
    if (row.newLine !== null) {
      shown.add(lineKey('new', row.newLine));
    }
    if (row.kind === 'removed' && row.oldLine !== null) {
      shown.add(lineKey('old', row.oldLine));
    }
  }
  const revealedHunk: DiffHunk = {
    oldStart: 0,
    oldLines: 0,
    newStart: 0,
    newLines: 0,
    context: '',
    rows: rows
      .filter((entry) => entry.row.key.startsWith('x:'))
      .map(({ row }) => ({
        kind: 'context',
        oldLine: row.oldLine,
        newLine: row.newLine,
        text: extra.get(row.newLine ?? 0) ?? '',
      })),
  };
  const anchorHunks = [...parsed.hunks, revealedHunk];
  const placed = new Map<
    string,
    { comment: ReviewComment; outdated: boolean }[]
  >();
  const loose: { comment: ReviewComment; outdated: boolean }[] = [];
  const standsAt = (
    comment: ReviewComment,
  ): { side: Side; end: number } | null => {
    const where = anchorComment(comment, anchorHunks);
    if (where.kind === 'line') {
      return { side: where.side, end: where.endLine };
    }
    return where.kind === 'outdated' &&
      onDisk.get(comment.id) === true &&
      comment.startLine !== null
      ? { side: 'new', end: comment.endLine ?? comment.startLine }
      : null;
  };
  for (const comment of comments) {
    const at = standsAt(comment);
    const key = at === null ? null : lineKey(at.side, at.end);
    if (key !== null && shown.has(key)) {
      placed.set(key, [
        ...(placed.get(key) ?? []),
        { comment, outdated: false },
      ]);
      continue;
    }
    loose.push({
      comment,
      outdated: at === null && comment.side !== 'file',
    });
  }

  // The lines a comment being written quoted, wherever they stand now; null once they cannot be told.
  const start =
    draft === null
      ? null
      : (draftStart(draft, anchorHunks) ??
        (onDisk.get(draftId) === true ? draft.start : null));
  const draftAt =
    draft === null || start === null
      ? null
      : { side: draft.side, start, end: start + draft.end - draft.start };

  const pick = (side: Side, line: number, extend: boolean): void => {
    if (extend && anchor !== null && anchor.side === side) {
      setTarget(
        lines(side, Math.min(anchor.line, line), Math.max(anchor.line, line)),
      );
      return;
    }
    setAnchor({ side, line });
    // The field already open on this line keeps what was typed in it.
    if (
      draftAt?.side !== side ||
      draftAt.start !== line ||
      draftAt.end !== line
    ) {
      setTarget(lines(side, line, line));
    }
  };

  const thread = ({
    comment,
    outdated,
  }: {
    comment: ReviewComment;
    outdated: boolean;
  }) => (
    <ReviewCommentThread
      key={comment.id}
      comment={comment}
      outdated={outdated}
      onEdit={(body) => review.edit(comment.id, body)}
      onDelete={() => review.remove(comment.id)}
      onStatus={(status) => review.setStatus(comment.id, status)}
    />
  );

  const lineEditor = (
    picked: Extract<ReviewTarget, { kind: 'lines' }>,
  ): ReactNode => {
    const { side, quote } = picked;
    const at = draftAt ?? picked;
    return (
      <ReviewCommentEditor
        key={`editor:${side}:${picked.start}:${picked.end}`}
        heading={reviewLineLabel(side, at.start, at.end)}
        outdatedQuote={draftAt === null ? quote : undefined}
        draftKey={`${fileKey}\0${side}:${picked.start}-${picked.end}\0${quote}`}
        autoFocus={autoFocus}
        onSubmit={(body) =>
          add({ side, startLine: at.start, endLine: at.end, quote, body })
        }
        onCancel={() => {
          setTarget(null);
          setAnchor(null);
        }}
      />
    );
  };

  const editorFor = (side: Side, line: number): ReactNode =>
    draft !== null && draftAt?.side === side && draftAt.end === line
      ? lineEditor(draft)
      : null;
  // Its line may not be drawn now: the diff moved, or it was one shown with "more lines".
  const orphan =
    draft !== null &&
    (draftAt === null || !shown.has(lineKey(draftAt.side, draftAt.end)))
      ? draft
      : null;

  const [touched, setTouched] = useState<string | null>(null);

  const addButton = (row: PlacedRow, shown: boolean): ReactNode => {
    const side: Side | null =
      row.kind === 'removed'
        ? 'old'
        : row.kind !== 'note' && row.newLine !== null
          ? 'new'
          : null;
    const line = side === 'old' ? row.oldLine : row.newLine;
    if (!commentable || side === null || line === null) {
      return null;
    }
    return (
      <button
        type="button"
        tabIndex={-1}
        data-slot="review-line-add"
        aria-label={`Add a comment on ${side} line ${line}`}
        title="Add a comment — Shift-click another line to cover a range"
        className={cn(
          'absolute top-[0.625rem] -left-[6px] z-[1] flex size-[20px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-md bg-info text-info-foreground opacity-0 transition-opacity duration-fast focus-outline group-focus-within/line:opacity-100 group-hover/line:opacity-100',
          shown && 'opacity-100',
        )}
        onClick={(event) => pick(side, line, event.shiftKey)}>
        <Plus className="size-[14px]" aria-hidden />
      </button>
    );
  };

  const numberCell = (
    side: Side,
    line: number | null,
    allowed: boolean,
    kind: DiffRow['kind'],
  ): ReactNode => {
    if (line === null) {
      return <span className={GUTTER_TINT[kind]} />;
    }
    if (!allowed || !commentable) {
      return <span className={cn(NUMBER_CELL, GUTTER_TINT[kind])}>{line}</span>;
    }
    const picked =
      draftAt?.side === side && line >= draftAt.start && line <= draftAt.end;
    return (
      <button
        type="button"
        aria-label={`Comment on ${side} line ${line}`}
        title="Comment on this line — Shift-click another to cover a range"
        className={cn(
          NUMBER_CELL,
          GUTTER_TINT[kind],
          'flex cursor-pointer items-start justify-end text-[length:inherit] leading-[inherit] font-normal focus-outline-inset hover:text-primary focus-visible:text-primary',
          picked && 'bg-primary/15 text-primary',
        )}
        onClick={(event) => pick(side, line, event.shiftKey)}>
        {line}
      </button>
    );
  };

  const bandButton = (hunkIndex: number): ReactNode => {
    const hunk = parsed.hunks[hunkIndex]!;
    if (!expandable) {
      return null;
    }
    const previous = parsed.hunks[hunkIndex - 1];
    const floor = previous === undefined ? 0 : newEnd(previous);
    const above = revealedAbove.get(hunkIndex) ?? 0;
    const remaining = hunk.newStart - 1 - floor - above;
    if (remaining <= 0) {
      return null;
    }
    const count = Math.min(EXPAND_STEP, remaining);
    const to = hunk.newStart - above - 1;
    return (
      <button
        type="button"
        aria-label={`Show ${count} more lines above`}
        title={`Show ${count} more lines above`}
        className={BAND_BUTTON}
        onClick={() =>
          void reveal(to - count + 1, to, (got) =>
            setRevealedAbove((current) =>
              new Map(current).set(hunkIndex, above + got),
            ),
          )
        }>
        <ChevronsUp className="size-[14px]" aria-hidden />
      </button>
    );
  };

  const belowButton = (): ReactNode => {
    if (!expandable || last === undefined || hidden > 0 || total === null) {
      return null;
    }
    const from = newEnd(last) + 1 + revealedBelow;
    if (from > total) {
      return null;
    }
    const count = Math.min(EXPAND_STEP, total - from + 1);
    return (
      <div data-slot="review-diff-band" className={BAND_ROW}>
        <span className={cn(BAND_GUTTER, 'py-[2px]')}>
          <button
            type="button"
            aria-label={`Show ${count} more lines below`}
            title={`Show ${count} more lines below`}
            className={BAND_BUTTON}
            onClick={() =>
              void reveal(from, from + count - 1, (got) => {
                setRevealedBelow((current) => current + got);
                if (got < count) {
                  setTotal(from + got - 1);
                }
              })
            }>
            <ChevronsDown className="size-[14px]" aria-hidden />
          </button>
        </span>
        <span className="col-span-2 border-l border-border" />
      </div>
    );
  };

  const gutter = gutterOf(
    parsed.hunks,
    rows.filter((entry) => !entry.band).map((entry) => entry.row),
  );
  const fileComments = loose.filter((entry) => entry.comment.side === 'file');
  const otherLoose = loose.filter((entry) => entry.comment.side !== 'file');
  const message = bodyMessage(change, parsed, host);

  return (
    <div data-slot="review-diff" className="flex flex-col">
      {parsed.notes.length > 0 ? (
        <ul className="m-0 list-none border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
          {parsed.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      {fileComments.length > 0 ||
      otherLoose.length > 0 ||
      orphan !== null ||
      target?.kind === 'file' ? (
        <div className="flex flex-col gap-2 border-b border-border p-3">
          {[...fileComments, ...otherLoose].map(thread)}
          {orphan === null ? null : lineEditor(orphan)}
          {target?.kind === 'file' ? (
            <ReviewCommentEditor
              draftKey={`${fileKey}\0file`}
              autoFocus={autoFocus}
              heading="Whole file"
              onSubmit={(body) =>
                add({
                  side: 'file',
                  startLine: null,
                  endLine: null,
                  quote: '',
                  body,
                })
              }
              onCancel={() => setTarget(null)}
            />
          ) : null}
        </div>
      ) : null}
      {message === null ? null : (
        <p className="px-3 py-3 text-sm text-muted-foreground">{message}</p>
      )}
      {parsed.hunks.length > 0 ? (
        <div
          data-slot="review-diff-rows"
          className="min-w-0"
          style={gutter.style}>
          {rows.map(({ hunkIndex, band, row }) => {
            if (band) {
              const hunk = parsed.hunks[hunkIndex]!;
              return (
                <div
                  key={row.key}
                  data-slot="review-diff-band"
                  className={BAND_ROW}>
                  <span className={cn(BAND_GUTTER, 'py-[2px]')}>
                    {bandButton(hunkIndex)}
                  </span>
                  <span className="col-span-2 min-w-0 border-l border-border px-[8px] py-[2px] break-words">
                    {`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`}{' '}
                    {hunk.context.trim()}
                  </span>
                </div>
              );
            }
            const newSide = row.kind !== 'removed' && row.kind !== 'note';
            const after: ReactNode[] = [];
            if (row.newLine !== null && newSide) {
              after.push(
                ...(placed.get(lineKey('new', row.newLine)) ?? []).map(thread),
                editorFor('new', row.newLine),
              );
            }
            if (row.kind === 'removed' && row.oldLine !== null) {
              after.push(
                ...(placed.get(lineKey('old', row.oldLine)) ?? []).map(thread),
                editorFor('old', row.oldLine),
              );
            }
            const extras = after.filter((node) => node !== null);
            return (
              <Fragment key={row.key}>
                <div
                  data-review-line={
                    newSide && row.newLine !== null
                      ? lineKey('new', row.newLine)
                      : row.kind === 'removed' && row.oldLine !== null
                        ? lineKey('old', row.oldLine)
                        : undefined
                  }
                  className={cn(
                    ROW_GRID,
                    ROW_TINT[row.kind],
                    'group/line relative',
                  )}
                  onPointerDown={(event) => {
                    if (event.pointerType === 'touch') {
                      setTouched(row.key);
                    }
                  }}>
                  {gutter.old
                    ? numberCell(
                        'old',
                        row.oldLine,
                        row.kind === 'removed',
                        row.kind,
                      )
                    : null}
                  {gutter.new
                    ? numberCell('new', row.newLine, newSide, row.kind)
                    : null}
                  <span
                    data-slot="review-line-sign"
                    className={cn(
                      'relative border-l border-border text-center select-none',
                      row.kind === 'added' && 'text-success',
                      row.kind === 'removed' && 'text-destructive',
                    )}>
                    {SIGN[row.kind]}
                    {addButton(row, touched === row.key)}
                  </span>
                  <span
                    data-slot="review-line-code"
                    className="min-w-0 pr-4 break-words whitespace-pre-wrap">
                    {row.code}
                  </span>
                </div>
                {extras.length > 0 ? (
                  <div
                    data-slot="review-line-extras"
                    className="grid grid-cols-(--review-gutter) border-y border-border/60 bg-background font-mono text-xs">
                    <div className="col-span-full flex min-w-0 flex-col gap-2 px-3 py-2 font-sans text-base sm:col-start-(--review-code-column) sm:pl-0">
                      {extras}
                    </div>
                  </div>
                ) : null}
              </Fragment>
            );
          })}
          {belowButton()}
        </div>
      ) : null}
      {hidden > 0 ? (
        <div className="border-t border-border px-3 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowAll(true)}>
            {`Show all ${hidden + DIFF_ROW_LIMIT} lines`}
          </Button>
        </div>
      ) : null}
      {readError === null ? null : (
        <p className="px-3 py-2 text-xs text-destructive">{readError}</p>
      )}
      {parsed.truncatedLines === null ? null : (
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          {`${parsed.truncatedLines} more lines are not shown — ${host === null ? 'open the file' : `open it on ${host}`} to read the rest.`}
        </p>
      )}
    </div>
  );
}

function bodyMessage(
  change: GitChange,
  parsed: ReturnType<typeof parseFileDiff>,
  host: 'GitHub' | 'GitLab' | null,
): string | null {
  if (change.diff === null) {
    if (host !== null) {
      return `${host} sends no diff for this file — it is binary or too large.`;
    }
    return change.status === 'untracked'
      ? 'Its contents are not shown — only the first new files of a change are read.'
      : 'No diff for this file — it is either too large for one read or git could not produce one.';
  }
  if (parsed.binary) {
    return 'Binary file — there are no lines to show.';
  }
  if (parsed.hunks.length === 0 && parsed.truncatedLines === null) {
    return parsed.notes.length > 0 ? null : 'No line changes in this file.';
  }
  return null;
}
