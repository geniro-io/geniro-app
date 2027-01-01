import { Check, ChevronsDown, ChevronsUp, Plus } from 'lucide-react';
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  FILE_LINES_MAX,
  type GitChange,
  type GitChangeStatus,
} from '../../shared/contracts';
import { hashText } from '../../shared/hash-text';
import { useCopiedNote } from '../components/copied-note';
import { DiffFigures } from '../components/diff-figures';
import { LoadFailed, LoadingState } from '../components/load-state';
import { MiddleCutText } from '../components/middle-cut-text';
import { RowActionsMenu } from '../components/row-actions-menu';
import { Button } from '../components/ui/button';
import { languageForPath } from '../components/ui/code-language';
import { FoldChevron } from '../components/ui/fold-chevron';
import { highlightLines } from '../components/ui/highlight-lines';
import { PHONE_TOUCH_REACH_LINE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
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
  type DiffHunk,
  type DiffRow,
  pairedWordSpans,
  parseFileDiff,
  type WordSpan,
} from './review-diff-model';
import {
  commentAt,
  contextOf,
  type LinePlace,
  placeInDiff,
  type Standing,
  TWIN_CONTEXT,
} from './review-line-place';
import { type ReviewTarget, useReviewEntries } from './review-memory';
import {
  asksFile,
  type ReadFileLines,
  settled,
  standingOnDisk,
} from './review-outdated';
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
  'grid grid-cols-(--review-gutter) items-stretch font-mono text-xs leading-5 max-sm:text-[13px]';

const NUMBER_CELL =
  'px-[8px] text-right whitespace-nowrap text-muted-foreground tabular-nums select-none';

const GUTTER_TINT: Record<DiffRow['kind'], string> = {
  context: 'bg-muted/40',
  added: 'bg-success/20',
  removed: 'bg-destructive/20',
  note: 'bg-muted/40',
};

const BAND_ROW =
  'grid grid-cols-(--review-gutter) items-stretch bg-info/10 font-mono text-xs leading-5 text-muted-foreground max-sm:text-[13px]';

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

type FileCommentInput = Omit<
  ReviewCommentInput,
  'folder' | 'path' | 'pullRequest'
>;

const NO_TARGETS: readonly ReviewTarget[] = [];

type LinesTarget = Extract<ReviewTarget, { kind: 'lines' }>;

function draftKeyOf(fileKey: string, target: ReviewTarget): string {
  return target.kind === 'file'
    ? `${fileKey}\0file`
    : `${fileKey}\0${target.side}:${target.start}-${target.end}\0${target.quote}`;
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

/** A changed path as its name and the folder it lies in, '' at the root. */
export function pathParts(path: string): { name: string; folder: string } {
  const at = path.lastIndexOf('/');
  return at < 0
    ? { name: path, folder: '' }
    : { name: path.slice(at + 1), folder: path.slice(0, at) };
}

/** What happened to a file, in words; null for the usual case, a file changed in place. */
export function changeWords(change: GitChange): string | null {
  if (change.status === 'modified') {
    return null;
  }
  const { label } = STATUS_META[change.status];
  return change.oldPath === null ? label : `${label} from ${change.oldPath}`;
}

/** Marks a file as looked at; its two states share one width. */
export function ViewedButton({
  path,
  viewed,
  onViewedChange,
  size = 'sm',
  disabled = false,
}: {
  path: string;
  viewed: boolean;
  /** The text on screen is not the version a mark would be of. */
  disabled?: boolean;
  onViewedChange: (viewed: boolean) => void;
  size?: 'sm' | 'touch';
}): React.JSX.Element {
  const label = viewed ? 'Viewed' : 'Mark as viewed';
  return (
    <Button
      type="button"
      variant="secondary"
      size={size}
      data-slot="review-viewed"
      disabled={disabled}
      aria-label={`${label} ${path}`}
      onClick={() => onViewedChange(!viewed)}>
      <span className="grid">
        <span aria-hidden="true" className="invisible col-start-1 row-start-1">
          Mark as viewed
        </span>
        <span className="col-start-1 row-start-1 flex items-center justify-center gap-[6px]">
          {viewed ? <Check aria-hidden /> : null}
          {label}
        </span>
      </span>
    </Button>
  );
}

const HEADING_PX = 46;
const LINE_PX = 20;

/** Roughly how tall a file's card stands, for the room it keeps until it is drawn. */
export function cardHeightOf(change: GitChange, open: boolean): number {
  const lines = change.lines ?? change.diff?.split('\n').length ?? 0;
  return HEADING_PX + (open ? bodyHeightOf(lines) : 0);
}

function bodyHeightOf(lines: number): number {
  return Math.max(2, Math.min(lines, DIFF_ROW_LIMIT)) * LINE_PX;
}

export interface ReviewFileCardHandle {
  /** Opens the field for a comment on the whole file. */
  commentOnFile: () => void;
}

/**
 * One changed file as a card: its header with Viewed and a whole-file comment,
 * and its unified diff with line numbers, highlighting, the comments made on it
 * and the arrows that read more of the file around each hunk.
 */
export function ReviewFileCard({
  folder,
  place,
  pullRequest = null,
  change,
  comments,
  filesUnread = false,
  review,
  readFileLines,
  host = null,
  commentable = true,
  open,
  onToggleOpen,
  viewed,
  changedSinceViewed,
  onViewedChange,
  page = false,
  stale = false,
  unread = null,
  ref,
}: {
  folder: string;
  /** The worktree's name, for a file outside the thread's own folder. */
  place: string | null;
  /** The key of the pull request the file is shown under, which its comments keep. */
  pullRequest?: string | null;
  change: GitChange;
  comments: readonly ReviewComment[];
  /** The newest read of the file's folder gave no answer, so its comments cannot be checked now. */
  filesUnread?: boolean;
  review: ReviewController;
  readFileLines?: ReadFileLines;
  host?: 'GitHub' | 'GitLab' | null;
  /** False where comments cannot be written, as in an archived thread. */
  commentable?: boolean;
  open: boolean;
  onToggleOpen: (open: boolean) => void;
  viewed: boolean;
  changedSinceViewed: boolean;
  onViewedChange: (viewed: boolean) => void;
  /** The file is a phone's page, whose own header and foot carry its name and controls. */
  page?: boolean;
  /** The `diff` is of an earlier version, kept until the listed one is read. */
  stale?: boolean;
  /** Why the listed version could not be read, with the way to ask again. */
  unread?: { error: string; retry: () => void } | null;
  ref?: Ref<ReviewFileCardHandle>;
}): React.JSX.Element {
  const meta = STATUS_META[change.status];
  const { copy, note: copiedNote } = useCopiedNote();
  const targetEntries = useReviewEntries('targets');
  const texts = useReviewEntries('texts');
  const fileKey = [
    folder,
    change.path,
    ...(pullRequest ? [pullRequest] : []),
  ].join('\0');
  const [restored] = useState(() => [targetEntries.read(fileKey) ?? []].flat());
  const [targets, setTargetsState] =
    useState<readonly ReviewTarget[]>(restored);
  const heldTargets = useRef<readonly ReviewTarget[]>(restored);
  const setTargets = (
    change: (was: readonly ReviewTarget[]) => readonly ReviewTarget[],
  ): void => {
    const next = change(heldTargets.current);
    heldTargets.current = next;
    setTargetsState(next);
    targetEntries.write(fileKey, next.length === 0 ? null : [...next]);
  };
  // A field with words in it stays open beside the one just picked.
  const openTarget = (target: ReviewTarget): void => {
    const key = draftKeyOf(fileKey, target);
    setTargets((was) => [
      ...was.filter((one) => {
        const own = draftKeyOf(fileKey, one);
        return own !== key && texts.read(own) !== null;
      }),
      target,
    ]);
  };
  const widenTarget = (from: LinesTarget, to: LinesTarget): void => {
    const old = draftKeyOf(fileKey, from);
    const key = draftKeyOf(fileKey, to);
    if (old === key) {
      return;
    }
    const words = [texts.read(key), texts.read(old)].filter(
      (text) => text !== null,
    );
    texts.write(old, null);
    texts.write(key, words.length === 0 ? null : words.join('\n\n'));
    setTargets((was) => [
      ...was.filter((one) => one !== from && draftKeyOf(fileKey, one) !== key),
      to,
    ]);
  };
  const replaceTarget = useLatestCallback(
    (from: ReviewTarget, to: ReviewTarget): void =>
      setTargets((was) => was.map((one) => (one === from ? to : one))),
    [],
  );
  const closeTarget = (target: ReviewTarget): void =>
    setTargets((was) => was.filter((one) => one !== target));
  const [anchor, setAnchor] = useState<{ side: Side; line: number } | null>(
    null,
  );
  const add = async (input: FileCommentInput) => {
    await review.add({ folder, path: change.path, pullRequest, ...input });
  };
  useImperativeHandle(ref, () => ({
    commentOnFile: () => openTarget({ kind: 'file' }),
  }));
  const { name, folder: dir } = pathParts(change.path);
  const words = changeWords(change);
  const outdatedView = changedSinceViewed ? (
    <span className="text-xs text-warning max-sm:text-[13px]">
      Changed since you viewed it
    </span>
  ) : null;

  return (
    <section
      data-slot="review-file-card"
      data-path={change.path}
      className={page ? undefined : 'rounded-lg border border-border bg-card'}>
      {page ? (
        outdatedView === null ? null : (
          <p className="border-b border-border px-[16px] py-[8px]">
            {outdatedView}
          </p>
        )
      ) : (
        <header
          data-slot="review-file-heading"
          onClick={foldOnPress(() => onToggleOpen(!open))}
          className={cn(
            'relative z-10 flex cursor-pointer items-start gap-2 rounded-lg bg-card px-3 py-2',
            open && 'rounded-b-none border-b border-border',
          )}>
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? `Fold ${change.path}` : `Unfold ${change.path}`}
            className="flex h-7 shrink-0 cursor-pointer items-center text-muted-foreground"
            onClick={() => onToggleOpen(!open)}>
            <FoldChevron open={open} className="size-4" />
          </button>
          <span className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 text-[13px] font-semibold break-all text-foreground">
              {name}
            </span>
            {place === null && dir === '' ? null : (
              <span
                title={place === null ? change.path : folder}
                className="flex min-w-0 text-[12.5px] text-muted-foreground">
                {place === null ? null : (
                  <span className="shrink-0">
                    {place}
                    {dir === '' ? null : ':\u00a0'}
                  </span>
                )}
                {dir === '' ? null : <MiddleCutText text={dir} />}
              </span>
            )}
            {words === null ? null : (
              <span className={cn('min-w-0 text-xs break-all', meta.className)}>
                {words}
              </span>
            )}
            <DiffFigures added={change.added} removed={change.removed} />
            <ReviewCommentsMark
              counts={countComments(comments)}
              size="header"
            />
            {outdatedView}
          </span>
          <span className="flex h-7 shrink-0 items-center gap-1">
            {copiedNote}
            {commentable ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-file-comment=""
                aria-label={`Comment on ${change.path}`}
                title="Comment on the whole file"
                onClick={() => {
                  onToggleOpen(true);
                  openTarget({ kind: 'file' });
                }}>
                Comment
              </Button>
            ) : null}
            <ViewedButton
              path={change.path}
              viewed={viewed}
              disabled={stale && open}
              onViewedChange={onViewedChange}
            />
            <RowActionsMenu
              label={`More for ${change.path}`}
              items={[{ value: 'copy', label: 'Copy path' }]}
              onSelect={() => copy(change.path, 'Path')}
            />
          </span>
        </header>
      )}
      {(open || page) && change.diff === undefined ? (
        <div
          data-slot="review-text-pending"
          className="px-3 py-3"
          style={{ minHeight: bodyHeightOf(change.lines ?? 0) }}>
          {unread === null ? (
            <LoadingState className="h-auto justify-start p-0">
              Reading the file…
            </LoadingState>
          ) : (
            <LoadFailed
              layout="inline"
              what={change.path}
              message={unread.error}
              onRetry={unread.retry}
            />
          )}
        </div>
      ) : open || page ? (
        <FileBody
          folder={folder}
          change={change}
          stale={stale}
          unread={unread}
          comments={comments}
          filesUnread={filesUnread}
          review={review}
          readFileLines={readFileLines}
          host={host}
          commentable={commentable}
          fileKey={fileKey}
          targets={commentable ? targets : NO_TARGETS}
          autoFocusOn={(target) =>
            target === targets.at(-1) && !restored.includes(target)
          }
          openTarget={openTarget}
          widenTarget={widenTarget}
          replaceTarget={replaceTarget}
          closeTarget={closeTarget}
          anchor={anchor}
          setAnchor={setAnchor}
          add={add}
        />
      ) : null}
      {page && commentable && change.diff !== null ? (
        <p className="px-[16px] py-[16px] text-[13px] text-muted-foreground">
          Press a line, then + to comment on it.
        </p>
      ) : null}
    </section>
  );
}

/** How long an earlier version stands before it is named one: most are replaced sooner. */
const STALE_NOTICE_MS = 1_000;

function StaleNotice({
  unread,
}: {
  unread: { error: string; retry: () => void } | null;
}): React.JSX.Element | null {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), STALE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, []);
  if (unread === null && !late) {
    return null;
  }
  return (
    <div
      data-slot="review-stale"
      className="flex flex-col gap-1 border-b border-border px-3 py-2 max-sm:px-[16px]">
      <p className="text-xs text-warning max-sm:text-[13px]">
        The file has changed: this is an earlier version of it.
      </p>
      {unread === null ? (
        <LoadingState className="h-auto justify-start p-0">
          Reading the file…
        </LoadingState>
      ) : (
        <LoadFailed
          layout="inline"
          what="the new version"
          message={unread.error}
          onRetry={unread.retry}
        />
      )}
    </div>
  );
}

function FileBody({
  folder,
  change,
  stale,
  unread,
  comments,
  filesUnread,
  review,
  readFileLines,
  host,
  commentable,
  fileKey,
  targets,
  autoFocusOn,
  openTarget,
  widenTarget,
  replaceTarget,
  closeTarget,
  anchor,
  setAnchor,
  add,
}: {
  folder: string;
  change: GitChange;
  stale: boolean;
  unread: { error: string; retry: () => void } | null;
  comments: readonly ReviewComment[];
  filesUnread: boolean;
  review: ReviewController;
  readFileLines?: ReadFileLines;
  host: 'GitHub' | 'GitLab' | null;
  commentable: boolean;
  fileKey: string;
  targets: readonly ReviewTarget[];
  autoFocusOn: (target: ReviewTarget) => boolean;
  openTarget: (target: ReviewTarget) => void;
  widenTarget: (from: LinesTarget, to: LinesTarget) => void;
  replaceTarget: (from: ReviewTarget, to: ReviewTarget) => void;
  closeTarget: (target: ReviewTarget) => void;
  anchor: { side: Side; line: number } | null;
  setAnchor: (anchor: { side: Side; line: number } | null) => void;
  add: (input: FileCommentInput) => Promise<void>;
}): React.JSX.Element {
  const parsed = useMemo(
    () => parseFileDiff(change.diff ?? null),
    [change.diff],
  );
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
  const [onDisk, setOnDisk] = useState<ReadonlyMap<string, Standing | 'twin'>>(
    new Map(),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const diffHash = useMemo(() => hashText(change.diff ?? ''), [change.diff]);
  const inDiff = useMemo(
    () =>
      new Map(
        [
          ...comments.map((comment) => ({ key: comment.id, lines: comment })),
          ...targets.flatMap((target) =>
            target.kind === 'lines'
              ? [
                  {
                    key: draftKeyOf(fileKey, target),
                    lines: {
                      folder,
                      side: target.side,
                      startLine: target.start,
                      endLine: target.end,
                      quote: target.quote,
                      context: target.context ?? null,
                    },
                  },
                ]
              : [],
          ),
        ].map(({ key, lines }) => [
          key,
          { lines, place: placeInDiff(lines, change, parsed) },
        ]),
      ),
    [comments, targets, fileKey, folder, change, parsed],
  );
  const latestDiff = useRef(diffHash);
  useEffect(() => {
    latestDiff.current = diffHash;
  }, [diffHash]);
  useEffect(() => {
    if (readFileLines === undefined) {
      return;
    }
    let current = true;
    for (const [key, { lines, place }] of inDiff) {
      if (!asksFile(lines, place)) {
        continue;
      }
      void standingOnDisk(
        lines,
        place.start!,
        folder,
        change.path,
        readFileLines,
      ).then((standing) => {
        if (current) {
          setOnDisk((known) =>
            new Map(known).set(`${diffHash}:${key}`, standing),
          );
        }
      });
    }
    return () => {
      current = false;
    };
  }, [inDiff, readFileLines, folder, change.path, diffHash]);
  const placeOf = (key: string): LinePlace => {
    const { lines, place } = inDiff.get(key)!;
    if (readFileLines === undefined || !asksFile(lines, place)) {
      return place;
    }
    const answer = onDisk.get(`${diffHash}:${key}`);
    return answer === undefined
      ? { standing: 'unchecked', start: place.start }
      : settled(place, answer);
  };
  const pickable = commentable && !stale;
  const expandable =
    !stale &&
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

  const gapAbove = (hunkIndex: number): number => {
    const previous = parsed.hunks[hunkIndex - 1];
    const floor = previous === undefined ? 0 : newEnd(previous);
    return parsed.hunks[hunkIndex]!.newStart - 1 - floor;
  };
  // Kept by the hunk's old line, which an edit elsewhere in the file does not move.
  const aboveOf = (hunkIndex: number): number =>
    Math.min(
      revealedAbove.get(parsed.hunks[hunkIndex]!.oldStart) ?? 0,
      gapAbove(hunkIndex),
    );

  const readFor = useRef(diffHash);
  useEffect(() => {
    if (readFor.current === diffHash) {
      return;
    }
    readFor.current = diffHash;
    if (extra.size === 0 || readFileLines === undefined) {
      return;
    }
    const ranges = parsed.hunks.map((hunk, index) => ({
      from: hunk.newStart - aboveOf(index),
      to: hunk.newStart - 1,
    }));
    if (lastLine !== null) {
      ranges.push({ from: lastLine + 1, to: lastLine + revealedBelow });
    }
    const parts = ranges.flatMap(({ from, to }) => {
      const cut: { from: number; to: number }[] = [];
      for (let at = from; at <= to; at += FILE_LINES_MAX) {
        cut.push({ from: at, to: Math.min(to, at + FILE_LINES_MAX - 1) });
      }
      return cut;
    });
    void Promise.all(
      parts.map(async ({ from, to }) => {
        const read = await readFileLines({
          dir: folder,
          path: change.path,
          at: 'worktree',
          from,
          to,
        });
        if (read.unavailableReason !== null) {
          throw new Error(read.unavailableReason);
        }
        return read.lines.map((line, index) => [from + index, line] as const);
      }),
    )
      .then((read) => {
        if (latestDiff.current === diffHash) {
          setExtra(new Map(read.flat()));
        }
      })
      .catch(() => {
        if (latestDiff.current === diffHash) {
          setExtra(new Map());
          setRevealedAbove(new Map());
          setRevealedBelow(0);
        }
      });
  });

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
    if (latestDiff.current !== diffHash) {
      return;
    }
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

  const reachOf = (side: Side, from: number, to: number): number => {
    const step = to < from ? -1 : 1;
    let at = from;
    while (at !== to && lineText[side].has(at + step)) {
      at += step;
    }
    return at;
  };

  const around = (side: Side, start: number, quote: string) =>
    contextOf(
      side,
      quote,
      start,
      change.diff ?? '',
      parsed,
      side === 'new' ? extra : undefined,
    );

  const lines = (side: Side, start: number, end: number): LinesTarget => {
    const quote = quoteOf(side, start, end);
    return {
      kind: 'lines',
      side,
      start,
      end,
      quote,
      context: around(side, start, quote),
    };
  };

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
    const above = aboveOf(hunkIndex);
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
  const inHunks = (side: Side, line: number): boolean =>
    parsed.hunks.some((hunk) =>
      hunk.rows.some(
        (row) => (side === 'new' ? row.newLine : row.oldLine) === line,
      ),
    );
  const placed = new Map<
    string,
    { comment: ReviewComment; outdated: boolean }[]
  >();
  const loose: {
    comment: ReviewComment;
    outdated: boolean;
    outsideDiff: boolean;
  }[] = [];
  for (const one of comments) {
    const place = placeOf(one.id);
    const comment = commentAt(one, place);
    const { side, startLine, endLine } = comment;
    const key =
      side === 'file' || startLine === null || place.standing !== 'stands'
        ? null
        : lineKey(side, endLine ?? startLine);
    if (key !== null && shown.has(key)) {
      placed.set(key, [
        ...(placed.get(key) ?? []),
        { comment, outdated: false },
      ]);
      continue;
    }
    loose.push({
      comment,
      outdated: place.standing === 'outdated',
      outsideDiff:
        side !== 'file' &&
        (place.start === null || !inHunks(side, place.start)),
    });
  }

  // The lines a comment being written quoted, wherever they stand now; null once they cannot be told.
  const placeOfDraft = (
    draft: LinesTarget,
  ): { side: Side; start: number; end: number } | null => {
    const place = placeOf(draftKeyOf(fileKey, draft));
    if (place.standing === 'outdated') {
      return null;
    }
    const start = place.start ?? draft.start;
    return { side: draft.side, start, end: start + draft.end - draft.start };
  };
  const drafts = targets.flatMap((target) =>
    target.kind === 'lines' ? [{ target, at: placeOfDraft(target) }] : [],
  );
  useEffect(() => {
    // A field an older version kept gets what stands around it while it is on its line.
    for (const { target, at } of drafts) {
      if (target.context !== undefined) {
        continue;
      }
      const { standing, twin } = placeOf(draftKeyOf(fileKey, target));
      if (twin || (at !== null && standing === 'stands')) {
        const { side, start, quote } = target;
        replaceTarget(target, {
          ...target,
          context: twin ? TWIN_CONTEXT : around(side, start, quote),
        });
      }
    }
  });
  const wholeFile = targets.find((target) => target.kind === 'file');

  const pick = (side: Side, line: number, extend: boolean): void => {
    if (extend && anchor !== null && anchor.side === side) {
      const reach = reachOf(side, anchor.line, line);
      const wider = lines(
        side,
        Math.min(anchor.line, reach),
        Math.max(anchor.line, reach),
      );
      const picked = drafts.at(-1);
      if (picked === undefined) {
        openTarget(wider);
      } else {
        widenTarget(picked.target, wider);
      }
      return;
    }
    setAnchor({ side, line });
    // The field already open on this line keeps what was typed in it.
    const already = drafts.find(
      ({ at }) => at?.side === side && at.start === line && at.end === line,
    );
    openTarget(already?.target ?? lines(side, line, line));
  };

  const thread = ({
    comment,
    outdated,
    outsideDiff = false,
    apart = false,
  }: {
    comment: ReviewComment;
    outdated: boolean;
    outsideDiff?: boolean;
    apart?: boolean;
  }) => (
    <ReviewCommentThread
      key={comment.id}
      comment={comment}
      outdated={outdated}
      outsideDiff={outsideDiff}
      filesUnread={filesUnread && comment.side !== 'file'}
      apart={apart}
      readOnly={!commentable}
      onEdit={(body) => review.edit(comment.id, body)}
      onDelete={() => review.remove(comment.id)}
      onStatus={(status) => review.setStatus(comment.id, status)}
    />
  );

  const lineEditor = ({
    target,
    at: standing,
  }: (typeof drafts)[number]): ReactNode => {
    const { side, quote } = target;
    const at = standing ?? target;
    return (
      <ReviewCommentEditor
        key={draftKeyOf(fileKey, target)}
        heading={reviewLineLabel(side, at.start, at.end)}
        outdatedQuote={standing === null ? quote : undefined}
        draftKey={draftKeyOf(fileKey, target)}
        autoFocus={autoFocusOn(target)}
        onSubmit={async (body) => {
          if (stale) {
            throw new Error(
              'The file has changed since these lines were read. Read its new version, then add the comment.',
            );
          }
          await add({
            side,
            startLine: at.start,
            endLine: at.end,
            quote,
            context:
              standing === null
                ? (target.context ?? null)
                : around(side, at.start, quote),
            body,
          });
        }}
        onCancel={() => {
          closeTarget(target);
          if (target === drafts.at(-1)?.target) {
            setAnchor(null);
          }
        }}
        returnFocus={() =>
          rootRef.current?.querySelector<HTMLElement>(
            `[data-line-button="${lineKey(side, at.end)}"]`,
          )
        }
      />
    );
  };

  const editorsFor = (side: Side, line: number): ReactNode[] =>
    drafts
      .filter(({ at }) => at?.side === side && at.end === line)
      .map(lineEditor);
  // Its line may not be drawn now: the diff moved, or it was one shown with "more lines".
  const orphans = drafts.filter(
    ({ at }) => at === null || !shown.has(lineKey(at.side, at.end)),
  );

  const [touched, setTouched] = useState<string | null>(null);

  const addButton = (row: PlacedRow, shown: boolean): ReactNode => {
    const side: Side | null =
      row.kind === 'removed'
        ? 'old'
        : row.kind !== 'note' && row.newLine !== null
          ? 'new'
          : null;
    const line = side === 'old' ? row.oldLine : row.newLine;
    if (!pickable || side === null || line === null) {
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
          PHONE_TOUCH_REACH_LINE_CLASS,
          'absolute top-[0.625rem] -left-[6px] z-[1] flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md bg-info text-info-foreground opacity-0 focus-outline group-focus-within/line:opacity-100 group-hover/line:opacity-100',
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
    if (!allowed || !pickable) {
      return <span className={cn(NUMBER_CELL, GUTTER_TINT[kind])}>{line}</span>;
    }
    const picked = drafts.some(
      ({ at }) => at?.side === side && line >= at.start && line <= at.end,
    );
    return (
      <button
        type="button"
        data-line-button={lineKey(side, line)}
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
    const above = aboveOf(hunkIndex);
    const remaining = gapAbove(hunkIndex) - above;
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
              new Map(current).set(hunk.oldStart, above + got),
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
                setRevealedBelow((current) =>
                  Math.max(current, revealedBelow + got),
                );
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
    <div
      ref={rootRef}
      data-slot="review-diff"
      aria-busy={stale && unread === null}
      className="flex flex-col">
      {stale ? <StaleNotice unread={unread} /> : null}
      {parsed.notes.length > 0 ? (
        <ul className="m-0 list-none border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
          {parsed.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      {fileComments.length > 0 ||
      otherLoose.length > 0 ||
      orphans.length > 0 ||
      wholeFile !== undefined ? (
        <div className="flex flex-col gap-2 border-b border-border p-3">
          {[...fileComments, ...otherLoose].map((entry) =>
            thread({ ...entry, apart: true }),
          )}
          {orphans.map(lineEditor)}
          {wholeFile !== undefined ? (
            <ReviewCommentEditor
              draftKey={draftKeyOf(fileKey, wholeFile)}
              autoFocus={autoFocusOn(wholeFile)}
              heading="Whole file"
              onSubmit={(body) =>
                add({
                  side: 'file',
                  startLine: null,
                  endLine: null,
                  quote: '',
                  context: null,
                  body,
                })
              }
              onCancel={() => closeTarget(wholeFile)}
              returnFocus={() =>
                rootRef.current
                  ?.closest('[data-slot="review-file-card"]')
                  ?.querySelector<HTMLElement>('[data-file-comment]')
              }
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
                ...editorsFor('new', row.newLine),
              );
            }
            if (row.kind === 'removed' && row.oldLine !== null) {
              after.push(
                ...(placed.get(lineKey('old', row.oldLine)) ?? []).map(thread),
                ...editorsFor('old', row.oldLine),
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
    return 'No diff for this file — it is either too large for one read or git could not produce one.';
  }
  if (parsed.binary) {
    return 'Binary file — there are no lines to show.';
  }
  if (parsed.hunks.length === 0 && parsed.truncatedLines === null) {
    return parsed.notes.length > 0 ? null : 'No line changes in this file.';
  }
  return null;
}
