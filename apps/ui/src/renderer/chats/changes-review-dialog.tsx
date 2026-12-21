import {
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';

import type {
  FileLines,
  GitChange,
  GitChanges,
  PullRequestChanges,
  PullRequestRef,
  ReadFileLinesRequest,
} from '../../shared/contracts';
import { pullRequestKey } from '../../shared/pull-request-ref';
import { DiffFigures } from '../components/diff-figures';
import { EmptyState } from '../components/empty-state';
import { ErrorText } from '../components/error-text';
import { LiveExpandableTextarea } from '../components/expandable-textarea';
import { LiveInput } from '../components/live-text-fields';
import {
  type LiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from '../components/live-value';
import { SearchResultList } from '../components/search-panel';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Select } from '../components/ui/select';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { buildChangesTree, type ChangeTreeNode } from './changes-tree';
import { CommitsFold } from './commits-fold';
import { folderName } from './directory-select';
import { PullRequestAccessNote } from './pull-request-access';
import {
  ReviewCommentThread,
  reviewFieldKeys,
  reviewLineLabel,
} from './review-comment-thread';
import { ReviewFileCard, STATUS_META } from './review-file-card';
import { useThreadFlags } from './thread-ui-memory';
import {
  hostNameOf,
  type HostReading,
  pullRequestHeading,
} from './use-changes-source';
import type { WorkFolderChanges } from './use-chat-changes';
import { usePullRequestChanges } from './use-pull-request-changes';
import type { ReviewComment, ReviewController } from './use-review-comments';

const NO_WORK_FOLDERS: readonly WorkFolderChanges[] = [];
const NO_REFS: readonly PullRequestRef[] = [];

type HostName = ReturnType<typeof hostNameOf>;

/** Diff lines the cards open with, before the rest start folded behind their headers. */
const OPEN_ROW_BUDGET = 2_000;

interface ReviewFile {
  key: string;
  folder: string;
  change: GitChange;
  bodyKey: string;
  anyKey: string;
  host: HostName | null;
}

interface SectionPullRequest {
  ref: PullRequestRef;
  heading: string;
  url: string;
  title: string | null;
  answer: PullRequestChanges | undefined;
}

interface FolderSection {
  folder: string;
  primary: boolean;
  baseSha: string | null;
  upstreamBase: GitChanges['upstreamBase'];
  pullRequest: SectionPullRequest | null;
  files: ReviewFile[];
}

/** FNV-1a over the diff body: cheap, and it needs no secure context, which a phone's page lacks. */
function bodyHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function reviewFile(
  folder: string,
  change: GitChange,
  host: HostName | null = null,
): ReviewFile {
  const id = `${folder}\0${change.path}`;
  return {
    key: `${id}\0${change.status}`,
    folder,
    change,
    bodyKey: `review-viewed:${id}\0${bodyHash(change.diff ?? '')}`,
    anyKey: `review-viewed-any:${id}`,
    host,
  };
}

function hostSections(
  host: HostReading,
  answers: ReadonlyMap<string, PullRequestChanges>,
): FolderSection[] {
  return host.pullRequests.map(({ ref, title }) => {
    const key = pullRequestKey(ref);
    const folder = `pull-request:${key}`;
    const answer = answers.get(key);
    const hostName = hostNameOf(ref);
    return {
      folder,
      primary: false,
      baseSha: null,
      upstreamBase: null,
      pullRequest: {
        ref,
        heading: pullRequestHeading(ref),
        url: ref.url,
        title,
        answer,
      },
      files: (answer?.changes ?? []).map((change) =>
        reviewFile(folder, change, hostName),
      ),
    };
  });
}

function hostNames(host: HostReading): string {
  return [...new Set(host.pullRequests.map(({ ref }) => hostNameOf(ref)))].join(
    ' and ',
  );
}

function requestNoun(host: HostReading, count: number): string {
  const merge = host.pullRequests.every(
    ({ ref }) => hostNameOf(ref) === 'GitLab',
  );
  return `${merge ? 'merge' : 'pull'} request${count === 1 ? '' : 's'}`;
}

function hostLine(host: HostReading): string {
  const names = hostNames(host);
  const noun = requestNoun(host, host.pullRequests.length + host.omitted);
  const left =
    host.omitted === 0
      ? ''
      : ` The newest ${host.pullRequests.length} of ${host.pullRequests.length + host.omitted} ${noun} are shown.`;
  return `This thread’s folder holds none of these changes, so they are read from ${names}. Read-only here: comment on them on ${names}.${left}`;
}

function baseLine({
  startSha,
  movedOffStart,
  upstreamBase,
}: {
  startSha: string | null;
  movedOffStart: boolean;
  upstreamBase: GitChanges['upstreamBase'];
}): string {
  if (startSha === null) {
    return 'This chat was not stamped with a commit, so there is nothing to compare against.';
  }
  if (movedOffStart) {
    return `This checkout has moved off ${startSha.slice(0, 12)}, the commit this chat started at, onto another branch — so this shows what is uncommitted on it now, including files that were created and never added. Comments stay in Geniro; undo anything here in your own git.`;
  }
  if (upstreamBase !== null) {
    return `Working tree against ${upstreamBase.sha.slice(0, 12)}, the newest commit this checkout shares with ${upstreamBase.ref} — everything up to it is already there, so it is left out. This chat started at ${startSha.slice(0, 12)}. Comments stay in Geniro; undo anything here in your own git.`;
  }
  return `Working tree against ${startSha.slice(0, 12)} — including files that were created and never added. Comments stay in Geniro and go to the agent only when you send the review.`;
}

/**
 * The thread's changes as a review: every changed file as a line-numbered,
 * highlighted unified diff, with Viewed marks kept on this device and comments
 * on lines, ranges and whole files that go to the thread's agent as one review.
 * Read-only toward the tree: nothing here stages, reverts or touches git.
 */
export function ChangesReviewDialog({
  open,
  folder,
  startSha,
  baseSha,
  changes,
  elsewhere = NO_WORK_FOLDERS,
  truncated,
  unavailableReason: reason,
  movedOffStart = false,
  upstreamBase = null,
  error,
  loading,
  review,
  readFileLines,
  focusComment = null,
  host = null,
  onRefresh,
  onClose,
}: {
  open: boolean;
  /** The thread's own folder, where its line and file comments are made. */
  folder: string;
  startSha: string | null;
  baseSha: string | null;
  threadId: string;
  changes: GitChange[];
  elsewhere?: readonly WorkFolderChanges[];
  truncated: boolean;
  unavailableReason: string | null;
  movedOffStart?: boolean;
  upstreamBase?: GitChanges['upstreamBase'];
  error: string | null;
  loading: boolean;
  review: ReviewController;
  /** Absent on a paired device, which gets no "show more lines" arrows. */
  readFileLines?: (request: ReadFileLinesRequest) => Promise<FileLines>;
  /** A comment to bring into view as the screen opens. */
  focusComment?: number | null;
  host?: HostReading | null;
  onRefresh: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const [commitsReadTick, setCommitsReadTick] = useState(0);
  useEffect(() => {
    if (!open) {
      return;
    }
    onRefresh();
    const onFocus = (): void => {
      onRefresh();
      setCommitsReadTick((tick) => tick + 1);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [open, onRefresh]);

  const hostRefs = useMemo(
    () => host?.pullRequests.map(({ ref }) => ref) ?? NO_REFS,
    [host],
  );
  const fromHost = usePullRequestChanges(hostRefs);

  const narrow = useNarrowViewport();
  const flags = useThreadFlags();
  const filter = useOwnLiveValue('');
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [current, setCurrent] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const note = useOwnLiveValue('');
  const scroller = useRef<HTMLDivElement | null>(null);

  const sections = useMemo<FolderSection[]>(
    () =>
      host !== null
        ? hostSections(host, fromHost.byKey)
        : [
            {
              folder,
              primary: true,
              baseSha,
              upstreamBase,
              pullRequest: null,
              files: changes.map((change) => reviewFile(folder, change)),
            },
            ...elsewhere.map((held) => ({
              folder: held.folder,
              primary: false,
              baseSha: held.baseSha,
              upstreamBase: held.upstreamBase,
              pullRequest: null,
              files: held.changes.map((change) =>
                reviewFile(held.folder, change),
              ),
            })),
          ],
    [host, fromHost.byKey, folder, changes, elsewhere, baseSha, upstreamBase],
  );
  const files = useMemo(
    () => sections.flatMap((section) => section.files),
    [sections],
  );

  const viewedOf = (file: ReviewFile): boolean =>
    flags.get(file.bodyKey) === true;
  const setViewed = (file: ReviewFile, viewed: boolean): void => {
    flags.set(file.bodyKey, viewed);
    flags.set(file.anyKey, viewed);
    setFolds((was) => {
      const next = new Map(was);
      next.delete(file.key);
      return next;
    });
  };
  const viewedCount = files.filter(viewedOf).length;

  const startsOpen = useMemo(() => {
    const opened = new Set<string>();
    let rows = 0;
    for (const file of files) {
      if (rows <= OPEN_ROW_BUDGET) {
        opened.add(file.key);
      }
      rows += file.change.diff?.split('\n').length ?? 0;
    }
    return opened;
  }, [files]);

  const commentsByFile = useMemo(() => {
    const byFile = new Map<string, ReviewComment[]>();
    for (const comment of review.comments) {
      const id = `${comment.folder}\0${comment.path}`;
      byFile.set(id, [...(byFile.get(id) ?? []), comment]);
    }
    return byFile;
  }, [review.comments]);
  const listed = new Set(
    files.map((file) => `${file.folder}\0${file.change.path}`),
  );
  const gone = review.comments.filter(
    (comment) => !listed.has(`${comment.folder}\0${comment.path}`),
  );
  const drafts = review.comments.filter(
    (comment) => comment.status === 'draft',
  );
  const openComments = review.comments.filter(
    (comment) => comment.status === 'sent',
  ).length;
  const resolved = review.comments.filter(
    (comment) => comment.status === 'resolved',
  ).length;

  useEffect(() => {
    if (!open || focusComment === null) {
      return;
    }
    scroller.current
      ?.querySelector(`[data-comment-number="${focusComment}"]`)
      ?.scrollIntoView({ block: 'center' });
  }, [open, focusComment, review.comments]);

  const selected =
    files.find((file) => file.key === current) ?? files[0] ?? null;
  const selectedIndex = selected === null ? -1 : files.indexOf(selected);

  const card = (file: ReviewFile): React.JSX.Element => {
    const viewed = viewedOf(file);
    return (
      <ReviewFileCard
        key={file.key}
        folder={file.folder}
        place={
          file.host !== null || file.folder === folder
            ? null
            : folderName(file.folder)
        }
        change={file.change}
        comments={
          commentsByFile.get(`${file.folder}\0${file.change.path}`) ?? []
        }
        review={review}
        readFileLines={file.host === null ? readFileLines : undefined}
        host={file.host}
        open={
          folds.get(file.key) ??
          (!viewed && (narrow || startsOpen.has(file.key)))
        }
        onToggleOpen={(next) =>
          setFolds((was) => new Map(was).set(file.key, next))
        }
        viewed={viewed}
        changedSinceViewed={!viewed && flags.get(file.anyKey) === true}
        onViewedChange={(next) => setViewed(file, next)}
      />
    );
  };

  const jumpTo = (file: ReviewFile): void => {
    setCurrent(file.key);
    if (!narrow) {
      scroller.current
        ?.querySelector(`[data-review-key="${CSS.escape(file.key)}"]`)
        ?.scrollIntoView({ block: 'start' });
    }
  };

  const measured = files.every(
    (file) => file.change.added !== null && file.change.removed !== null,
  );
  const added = files.reduce((sum, file) => sum + (file.change.added ?? 0), 0);
  const removed = files.reduce(
    (sum, file) => sum + (file.change.removed ?? 0),
    0,
  );
  const sendLabel = `Send review · ${drafts.length} ${drafts.length === 1 ? 'comment' : 'comments'}`;
  const hostPending = fromHost.loading && fromHost.byKey.size === 0;
  const refresh = (): void => {
    onRefresh();
    fromHost.refresh();
    setCommitsReadTick((tick) => tick + 1);
  };
  const title = (
    <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:flex-wrap max-sm:gap-y-1">
      <span className="shrink-0 text-[14px] font-semibold">Review changes</span>
      <span className="shrink-0 text-[12.5px] tabular-nums text-muted-foreground max-sm:min-w-0 max-sm:shrink max-sm:truncate">
        {host !== null && files.length === 0 ? null : (
          <>
            {files.length === 1 ? '1 file' : `${files.length} files`}
            {measured ? (
              <>
                {' · '}
                <span className="text-success">{`+${added}`}</span>{' '}
                <span className="text-destructive">{`−${removed}`}</span>
              </>
            ) : null}
          </>
        )}
      </span>
      <span className="shrink-0 text-[12.5px] text-muted-foreground">
        {host === null
          ? 'since the thread started'
          : `in ${host.pullRequests.length} ${requestNoun(host, host.pullRequests.length)}`}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-2 max-sm:min-w-0 max-sm:shrink">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground"
          aria-label="Refresh"
          title={host === null ? 'Read the folder again' : 'Read again'}
          onClick={refresh}>
          <RefreshCw className="size-4" aria-hidden />
        </Button>
        {review.sending === 'waiting' ? (
          <>
            <span className="text-xs font-normal text-muted-foreground max-sm:min-w-0 max-sm:truncate">
              Waiting for the turn to end
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={review.cancelWaiting}>
              Cancel
            </Button>
          </>
        ) : host !== null && drafts.length === 0 ? null : (
          <Button
            type="button"
            size="sm"
            aria-expanded={finishing && drafts.length > 0}
            aria-controls="finish-review"
            disabled={drafts.length === 0 || review.sending === 'sending'}
            onClick={() => setFinishing((was) => !was)}>
            {sendLabel}
          </Button>
        )}
      </span>
    </div>
  );

  return (
    <Dialog open={open} onClose={onClose} fullScreen title={title}>
      <div className="flex h-full min-h-0 flex-col">
        <p className="shrink-0 border-b border-border px-5 py-2 text-[12px] text-muted-foreground">
          {host === null
            ? baseLine({ startSha, movedOffStart, upstreamBase })
            : hostLine(host)}
        </p>
        {host === null && error ? (
          <ErrorText className="shrink-0 px-5 py-2">{error}</ErrorText>
        ) : null}
        {host !== null && fromHost.error ? (
          <ErrorText className="shrink-0 px-5 py-2">{fromHost.error}</ErrorText>
        ) : null}
        {review.error ? (
          <ErrorText className="shrink-0 px-5 py-2">{review.error}</ErrorText>
        ) : null}
        {finishing && drafts.length > 0 && review.sending === 'idle' ? (
          <FinishReview
            drafts={drafts}
            note={note}
            onClose={() => setFinishing(false)}
            onSend={() => {
              const text = note.get().trim();
              setFinishing(false);
              note.set('');
              void review.send(text === '' ? null : text);
            }}
          />
        ) : null}
        {focusComment !== null &&
        !review.comments.some((comment) => comment.number === focusComment) ? (
          <p className="shrink-0 px-5 py-2 text-xs text-muted-foreground">
            {`Comment #${focusComment} was deleted.`}
          </p>
        ) : null}
        <div className="flex min-h-0 flex-1">
          {narrow ? null : (
            <ChangedFilesNav
              filter={filter}
              sections={sections}
              fileCount={files.length}
              viewedCount={viewedCount}
              openComments={openComments}
              resolved={resolved}
              commentsByFile={commentsByFile}
              viewedOf={viewedOf}
              jumpTo={jumpTo}
            />
          )}
          <div
            ref={scroller}
            className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            {narrow && files.length > 0 && selected !== null ? (
              <div className="mb-3 flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Previous file"
                  disabled={selectedIndex <= 0}
                  onClick={() => setCurrent(files[selectedIndex - 1]!.key)}>
                  <ChevronLeft className="size-4" aria-hidden />
                </Button>
                <Select
                  aria-label="File"
                  groups={sections.flatMap((section) =>
                    section.files.length === 0
                      ? []
                      : [
                          {
                            ...(section.pullRequest === null
                              ? {}
                              : { label: section.pullRequest.heading }),
                            items: section.files.map((file) => ({
                              value: file.key,
                              label: file.change.path,
                            })),
                          },
                        ],
                  )}
                  value={selected.key}
                  onValueChange={setCurrent}
                  flexible
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Next file"
                  disabled={selectedIndex >= files.length - 1}
                  onClick={() => setCurrent(files[selectedIndex + 1]!.key)}>
                  <ChevronRight className="size-4" aria-hidden />
                </Button>
              </div>
            ) : null}
            <SearchResultList
              loading={host === null ? loading : hostPending}
              loadingLabel={
                host === null
                  ? 'Reading the folder…'
                  : `Reading from ${hostNames(host)}…`
              }
              unavailableReason={
                host !== null || elsewhere.length > 0 ? null : reason
              }
              partialReason={
                host === null && truncated
                  ? 'More files changed than this view lists — showing the first of them by path.'
                  : null
              }
              isEmpty={host === null && files.length === 0 && gone.length === 0}
              empty={
                <EmptyState>
                  Nothing has changed in this folder since the chat started.
                </EmptyState>
              }>
              <div className="flex flex-col gap-3">
                {host === null && reason && elsewhere.length > 0 ? (
                  <EmptyState>{reason}</EmptyState>
                ) : null}
                {sections.map((section) => {
                  const shown = narrow
                    ? section.files.filter((file) => file === selected)
                    : section.files;
                  const sectionDrawn =
                    shown.length > 0 || section.files.length === 0;
                  return (
                    <Fragment key={section.folder}>
                      {section.pullRequest !== null &&
                      (shown.length > 0 || section.files.length === 0) ? (
                        <PullRequestHeading
                          pullRequest={section.pullRequest}
                          reading={fromHost.loading}
                        />
                      ) : null}
                      {sectionDrawn ? (
                        <SectionCommits
                          section={section}
                          reloadKey={commitsReadTick}
                        />
                      ) : null}
                      {shown.map((file) => (
                        <div key={file.key} data-review-key={file.key}>
                          {card(file)}
                        </div>
                      ))}
                    </Fragment>
                  );
                })}
                {gone.length > 0 ? (
                  <section className="flex flex-col gap-2 rounded-lg border border-border p-3">
                    <h3 className="text-sm font-medium">No longer changed</h3>
                    {gone.map((comment) => (
                      <div key={comment.id} className="flex flex-col gap-1">
                        <p className="font-mono text-xs text-muted-foreground">
                          {comment.path}
                        </p>
                        <ReviewCommentThread
                          comment={comment}
                          outdated
                          onEdit={(body) => review.edit(comment.id, body)}
                          onDelete={() => review.remove(comment.id)}
                          onStatus={(status) =>
                            review.setStatus(comment.id, status)
                          }
                        />
                      </div>
                    ))}
                  </section>
                ) : null}
              </div>
            </SearchResultList>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function SectionCommits({
  section,
  reloadKey,
}: {
  section: FolderSection;
  reloadKey: number;
}): React.JSX.Element | null {
  if (section.pullRequest !== null) {
    return (
      <CommitsFold
        lazy
        source={{ kind: 'pull-request', ref: section.pullRequest.ref }}
        reloadKey={reloadKey}
      />
    );
  }
  if (section.baseSha === null || section.folder === '') {
    return null;
  }
  return (
    <CommitsFold
      source={{
        kind: 'folder',
        folder: section.folder,
        baseSha: section.baseSha,
      }}
      place={section.primary ? null : folderName(section.folder)}
      reloadKey={reloadKey}
    />
  );
}

function FileTree({
  nodes,
  depth,
  fileOf,
  openCount,
  viewed,
  onPick,
}: {
  nodes: readonly ChangeTreeNode[];
  depth: number;
  fileOf: (change: GitChange) => ReviewFile | null;
  openCount: (file: ReviewFile) => number;
  viewed: (file: ReviewFile) => boolean;
  onPick: (file: ReviewFile) => void;
}): React.JSX.Element {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {nodes.map((node) => {
        if (node.type === 'dir') {
          return (
            <li key={`dir:${node.path}`}>
              <p
                className="truncate py-0.5 font-mono text-xs text-muted-foreground"
                style={{ paddingLeft: `${0.375 + depth * 0.75}rem` }}
                title={node.path}>
                {node.name}/
              </p>
              <FileTree
                nodes={node.children}
                depth={depth + 1}
                fileOf={fileOf}
                openCount={openCount}
                viewed={viewed}
                onPick={onPick}
              />
            </li>
          );
        }
        const file = fileOf(node.change);
        if (file === null) {
          return null;
        }
        const count = openCount(file);
        return (
          <li key={file.key}>
            <button
              type="button"
              title={file.change.path}
              style={{ paddingLeft: `${0.375 + depth * 0.75}rem` }}
              className={cn(
                'flex min-h-[28px] w-full cursor-pointer items-center gap-2 rounded py-1 pr-1.5 text-left hover:bg-sidebar-accent',
                viewed(file) && 'opacity-60',
              )}
              onClick={() => onPick(file)}>
              <span
                aria-hidden
                className={cn(
                  'text-[10px]',
                  STATUS_META[file.change.status].className,
                )}>
                ●
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-xs">
                {node.name}
              </span>
              {count > 0 ? (
                <span className="flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
                  <MessageSquare className="size-3" aria-hidden />
                  {count}
                </span>
              ) : null}
              <DiffFigures
                added={file.change.added}
                removed={file.change.removed}
                className="text-[11px]"
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PullRequestHeading({
  pullRequest,
  reading,
}: {
  pullRequest: SectionPullRequest;
  reading: boolean;
}): React.JSX.Element {
  const { heading, url, title, answer } = pullRequest;
  const note =
    answer === undefined
      ? reading
        ? 'Reading…'
        : null
      : answer.unavailableReason === null
        ? answer.truncated
          ? 'More files changed than one read lists — showing the first of them by path.'
          : answer.changes.length === 0
            ? 'No files changed.'
            : null
        : answer.unavailableReason;
  return (
    <header
      data-slot="review-pull-request"
      className="flex flex-col gap-1 px-3 pt-2">
      <h3 className="type-group-title min-w-0 break-words">
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="rounded-sm underline decoration-border underline-offset-2 focus-outline is-hover:decoration-foreground">
          {heading}
        </a>
        {title === null ? null : (
          <span className="font-normal text-muted-foreground"> {title}</span>
        )}
      </h3>
      {answer?.access !== undefined ? (
        <PullRequestAccessNote access={answer.access} />
      ) : note === null ? null : (
        <p className="type-meta text-muted-foreground">{note}</p>
      )}
    </header>
  );
}

/** GitHub's "Finish your review", in the screen under its header rather than over it. */
function FinishReview({
  drafts,
  note,
  onClose,
  onSend,
}: {
  drafts: readonly ReviewComment[];
  note: LiveValue<string>;
  onClose: () => void;
  onSend: () => void;
}): React.JSX.Element {
  return (
    <section
      id="finish-review"
      aria-label="Finish your review"
      data-slot="finish-review"
      className="flex max-h-[60%] shrink-0 flex-col gap-3 overflow-y-auto border-b border-border bg-card px-5 py-3"
      onKeyDown={reviewFieldKeys(onSend, onClose)}>
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">Finish your review</h3>
        <p className="text-sm text-muted-foreground">
          {drafts.length === 1
            ? 'One comment goes'
            : `${drafts.length} comments go`}{' '}
          to the agent as one message. If it is working, the review waits for
          its turn to end.
        </p>
      </div>
      <ul className="m-0 flex max-h-48 list-none flex-col gap-2 overflow-y-auto p-0">
        {drafts.map((draft) => (
          <li
            key={draft.id}
            className="rounded-md border border-border px-3 py-2 text-sm">
            <p className="font-mono text-xs break-all text-muted-foreground">
              {`#${draft.number} · ${draft.path} · ${reviewLineLabel(draft.side, draft.startLine, draft.endLine)}`}
            </p>
            <p className="break-words whitespace-pre-wrap">{draft.body}</p>
          </li>
        ))}
      </ul>
      <LiveExpandableTextarea
        ariaLabel="Review note"
        title="Note for the review"
        text={note}
        rows={2}
        autoFocus
        expandable={false}
        placeholder="A note for the whole review (optional)"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" onClick={onSend}>
          Send review
        </Button>
      </div>
    </section>
  );
}

function ChangedFilesNav({
  filter,
  sections,
  fileCount,
  viewedCount,
  openComments,
  resolved,
  commentsByFile,
  viewedOf,
  jumpTo,
}: {
  filter: LiveValue<string>;
  sections: readonly FolderSection[];
  fileCount: number;
  viewedCount: number;
  openComments: number;
  resolved: number;
  commentsByFile: ReadonlyMap<string, readonly { status: string }[]>;
  viewedOf: (file: ReviewFile) => boolean;
  jumpTo: (file: ReviewFile) => void;
}): React.JSX.Element {
  const needle = useLiveValueFact(filter, (value) =>
    value.trim().toLowerCase(),
  );
  return (
    <nav
      aria-label="Changed files"
      className="flex w-[248px] shrink-0 flex-col gap-2 overflow-y-auto border-r border-border p-3">
      <LiveInput
        text={filter}
        className="shrink-0"
        placeholder="Filter files"
        aria-label="Filter files"
      />
      <p className="px-1 text-[12px] tabular-nums text-muted-foreground">
        {`${viewedCount} of ${fileCount} viewed`}
        {openComments + resolved > 0
          ? ` · ${openComments} open · ${resolved} resolved`
          : ''}
      </p>
      {sections.map((section) => (
        <div key={section.folder} className="flex flex-col">
          {section.pullRequest !== null ? (
            <p
              className="px-1 pt-2 pb-1 font-mono text-xs break-all text-foreground"
              title={section.pullRequest.title ?? undefined}>
              {section.pullRequest.heading}
            </p>
          ) : section.primary ? null : (
            <p
              className="px-1 pt-2 pb-1 text-xs text-muted-foreground"
              title={section.folder}>
              In{' '}
              <span className="font-mono text-foreground">
                {folderName(section.folder)}
              </span>{' '}
              — a worktree this chat’s agents worked in
              {section.upstreamBase === null ? null : (
                <>
                  , against{' '}
                  <span className="font-mono text-foreground">
                    {section.upstreamBase.ref}
                  </span>
                </>
              )}
            </p>
          )}
          <FileTree
            nodes={buildChangesTree(
              section.files
                .filter(
                  (file) =>
                    needle === '' ||
                    file.change.path.toLowerCase().includes(needle),
                )
                .map((file) => file.change),
            )}
            depth={0}
            fileOf={(change) =>
              section.files.find((file) => file.change === change) ?? null
            }
            openCount={(file) =>
              (
                commentsByFile.get(`${file.folder}\0${file.change.path}`) ?? []
              ).filter((comment) => comment.status !== 'resolved').length
            }
            viewed={viewedOf}
            onPick={jumpTo}
          />
        </div>
      ))}
    </nav>
  );
}
