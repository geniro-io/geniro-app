import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ExternalLink,
  FolderTree,
  GitPullRequest,
  RefreshCw,
} from 'lucide-react';
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type {
  FileLines,
  GitChange,
  GitChanges,
  PullRequestChanges,
  PullRequestRef,
  ReadFileLinesRequest,
} from '../../shared/contracts';
import {
  pullRequestKey,
  pullRequestLabel,
} from '../../shared/pull-request-ref';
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
import { LoadFailed, LoadingState } from '../components/load-state';
import { PanelResizeHandle, usePanelWidth } from '../components/panel-resize';
import { SearchResultList } from '../components/search-panel';
import { TreeList, type TreeListRow } from '../components/tree-list';
import { BottomSheet } from '../components/ui/bottom-sheet';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { FoldChevron } from '../components/ui/fold-chevron';
import { Row, RowText } from '../components/ui/row';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useElementSize } from '../components/use-element-size';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { textHash } from '../text-hash';
import {
  buildChangesTree,
  type ChangeTreeNode,
  inTreeOrder,
} from './changes-tree';
import { CommitsFold } from './commits-fold';
import { folderName } from './directory-select';
import { FailedReadsLine } from './failed-reads-line';
import { foldOnPress } from './fold-press';
import { PullRequestAccessNote } from './pull-request-access';
import { PullRequestStateIcon, pullRequestStateWord } from './pull-request-row';
import {
  ReviewCommentThread,
  reviewFieldKeys,
  reviewLineLabel,
} from './review-comment-thread';
import { ReviewFileCard, STATUS_META } from './review-file-card';
import {
  readReviewMemory,
  ReviewThreadContext,
  writeReviewMemory,
} from './review-memory';
import { isOutdated, PULL_REQUEST_PLACE } from './review-outdated';
import {
  type ReadingPlace,
  readingPlaceOf,
  returnToReadingPlace,
} from './review-reading-place';
import { TreeLine, TreeMarkSlot } from './review-tree-row';
import { useThreadFlags } from './thread-ui-memory';
import {
  type ChangesPlan,
  type ChangesRoot,
  hostNameOf,
  planNounOf,
  pullRequestHeading,
  requestNounOf,
  rootFiguresOf,
} from './use-changes-source';
import { usePullRequestChanges } from './use-pull-request-changes';
import {
  REVIEW_MAX_COMMENTS,
  type ReviewComment,
  type ReviewController,
} from './use-review-comments';
import { failedRead } from './use-run-daemon-read';

type HostName = ReturnType<typeof hostNameOf>;

/** Diff lines the cards open with, before the rest start folded behind their headers. */
const OPEN_ROW_BUDGET = 2_000;

const FOLD_FLAG = 'changes-fold:';
/** Whether a file's card is open, where the reader chose it. */
const FILE_OPEN_FLAG = 'changes-file-open:';

interface ReviewFile {
  key: string;
  folder: string;
  change: GitChange;
  bodyKey: string;
  anyKey: string;
  host: HostName | null;
  group: string;
  /** The key of the pull request it is shown under. */
  pullRequest: string | null;
}

interface ReviewGroup {
  key: string;
  root: ChangesRoot;
  files: ReviewFile[];
  host: HostName | null;
  answer: PullRequestChanges | undefined;
}

function reviewFile(
  group: string,
  folder: string,
  change: GitChange,
  besideTracked: boolean,
  pullRequest: string | null = null,
  host: HostName | null = null,
): ReviewFile {
  const id = `${folder}\0${change.path}`;
  return {
    key: besideTracked ? `${id}\0untracked` : id,
    folder,
    change,
    bodyKey: `review-viewed:${id}\0${textHash(change.diff ?? change.stamp ?? '')}`,
    anyKey: `review-viewed-any:${id}`,
    host,
    group,
    pullRequest,
  };
}

function groupsOf(
  plan: ChangesPlan,
  answers: ReadonlyMap<string, PullRequestChanges>,
): ReviewGroup[] {
  return plan.roots.map((root) => {
    if (root.kind === 'folder' || root.local !== null) {
      const reading = root.kind === 'folder' ? root.reading : root.local!;
      const tracked = new Set(
        reading.changes.flatMap(({ status, path }) =>
          status === 'untracked' ? [] : [path],
        ),
      );
      return {
        key: root.key,
        root,
        files: inTreeOrder(
          reading.changes.map((change) =>
            reviewFile(
              root.key,
              reading.folder,
              change,
              change.status === 'untracked' && tracked.has(change.path),
              root.kind === 'pull-request'
                ? pullRequestKey(root.result.ref)
                : null,
            ),
          ),
        ),
        host: null,
        answer: undefined,
      };
    }
    const key = pullRequestKey(root.result.ref);
    const folder = `${PULL_REQUEST_PLACE}${key}`;
    const answer = answers.get(key);
    const host = hostNameOf(root.result.ref);
    return {
      key: root.key,
      root,
      files: inTreeOrder(
        (answer?.changes ?? []).map((change) =>
          reviewFile(root.key, folder, change, false, key, host),
        ),
      ),
      host,
      answer,
    };
  });
}

export interface FileMarks {
  viewed: boolean;
  drafts: number;
  sent: number;
}

function sumMarks(
  files: readonly ReviewFile[],
  marksOf: (file: ReviewFile) => FileMarks,
): FileMarks {
  const each = files.map(marksOf);
  return {
    viewed: each.length > 0 && each.every((marks) => marks.viewed),
    drafts: each.reduce((sum, marks) => sum + marks.drafts, 0),
    sent: each.reduce((sum, marks) => sum + marks.sent, 0),
  };
}

/** A Viewed file's tick in its kind's hue: green for a file added, red for one deleted, quiet for any other change. */
function viewedTickTone(status: GitChange['status']): string {
  if (status === 'added' || status === 'untracked') {
    return 'text-success';
  }
  return status === 'deleted' ? 'text-destructive' : 'text-muted-foreground';
}

const NO_COMMENTS: readonly ReviewComment[] = [];

/** Where a comment belongs: its pull request, else the folder it was made in. */
function placeOfComment(comment: ReviewComment): string {
  return comment.pullRequest
    ? `${PULL_REQUEST_PLACE}${comment.pullRequest}`
    : comment.folder;
}

/**
 * The places whose comments a group shows. A checkout's own folder is one too:
 * a comment made before its pull request was known names only the folder.
 */
function placesOf(group: ReviewGroup): string[] {
  if (group.root.kind === 'folder') {
    return [group.root.reading.folder];
  }
  const { local, result } = group.root;
  return [
    `${PULL_REQUEST_PLACE}${pullRequestKey(result.ref)}`,
    ...(local === null ? [] : [local.folder]),
  ];
}

const FILES_PANE_DEFAULT = 248;
const FILES_PANE_MIN = 200;
const FILES_PANE_MAX = 520;
const FEED_MIN_WIDTH = 420;

const SPY_LINE_PX = 24;

const USER_SCROLL_INTENTS = [
  'wheel',
  'touchstart',
  'keydown',
  'mousedown',
] as const;

/** The file at the top of the reading pane: the last one whose card starts at or above its top edge. */
export function activeKeyOf(pane: HTMLElement): string | null {
  const line = pane.getBoundingClientRect().top + SPY_LINE_PX;
  let active: string | null = null;
  for (const element of pane.querySelectorAll<HTMLElement>(
    '[data-review-key]',
  )) {
    if (active !== null && element.getBoundingClientRect().top > line) {
      break;
    }
    active = element.getAttribute('data-review-key');
  }
  return active;
}

function hostRefsOf(plan: ChangesPlan): PullRequestRef[] {
  return plan.roots.flatMap((root) =>
    root.kind === 'pull-request' && root.local === null
      ? [root.result.ref]
      : [],
  );
}

function unreadGroup(group: ReviewGroup): boolean {
  const { answer } = group;
  return (
    group.host !== null &&
    (answer === undefined ||
      answer.access !== undefined ||
      answer.unavailableReason !== null ||
      answer.truncated)
  );
}

function failedGroup(group: ReviewGroup): boolean {
  const { answer } = group;
  return (
    group.host !== null &&
    answer !== undefined &&
    (answer.access !== undefined || answer.unavailableReason !== null)
  );
}

function hostsOf(groups: readonly ReviewGroup[]): string {
  return [
    ...new Set(
      groups.flatMap((group) => (group.host === null ? [] : [group.host])),
    ),
  ].join(' and ');
}

function scopeLine(plan: ChangesPlan): string {
  const pullRequests = plan.roots.filter(
    (root) => root.kind === 'pull-request',
  ).length;
  const folders = plan.roots.flatMap((root) =>
    root.kind === 'folder' ? [root.reading] : [],
  );
  const count = pullRequests + plan.omitted;
  const requests = `in ${count} ${planNounOf(plan)}${count === 1 ? '' : 's'}`;
  if (folders.length === 0) {
    return requests;
  }
  const rest =
    folders.length > 1
      ? `${folders.length} folders`
      : folders[0]!.primary
        ? 'the thread’s folder'
        : 'a worktree';
  return `${requests} and ${rest}`;
}

/** Who a sent review reaches: the agent of the thread named, else of the thread on screen. */
function reviewRecipient(threadName: string | null): string {
  return threadName === null
    ? 'this thread’s agent'
    : `the agent of “${threadName}”`;
}

function pullRequestsLine(
  plan: ChangesPlan,
  groups: readonly ReviewGroup[],
  threadName: string | null,
): string {
  const noun = planNounOf(plan);
  const local = plan.roots.some(
    (root) => root.kind === 'pull-request' && root.local !== null,
  );
  const read = hostsOf(groups.filter((group) => !failedGroup(group)));
  const failed = hostsOf(groups.filter(failedGroup));
  const parts = [`Grouped by the thread’s ${noun}s.`];
  if (local) {
    parts.push(
      `One checked out in a folder on this Mac is read from that folder, so what is not pushed yet is included.`,
    );
  }
  if (read !== '') {
    parts.push(
      `${local ? 'The others are' : 'They are'} read from ${read}. Comments stay in Geniro and go to ${reviewRecipient(threadName)}.`,
    );
  }
  if (failed !== '') {
    parts.push(`${failed} could not be read; each says why below.`);
  }
  if (plan.omitted > 0) {
    parts.push(
      `${plan.omitted} older ${plan.omitted === 1 ? 'one is' : 'ones are'} not shown.`,
    );
  }
  return parts.join(' ');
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
 * highlighted unified diff, grouped under the pull request it belongs to (or
 * the folder that holds it), with Viewed marks kept on this device and comments
 * on lines, ranges and whole files that go to the thread's agent as one review.
 * Read-only toward the tree: nothing here stages, reverts or touches git.
 */
export function ChangesReviewDialog(
  props: Parameters<typeof ReviewScreen>[0],
): React.JSX.Element {
  return (
    <ReviewThreadContext.Provider value={props.threadId}>
      <ReviewScreen {...props} />
    </ReviewThreadContext.Provider>
  );
}

function ReviewScreen({
  open,
  folder,
  startSha,
  plan,
  truncated,
  unavailableReason: reason,
  movedOffStart = false,
  upstreamBase = null,
  error,
  loading,
  review,
  threadId,
  readFileLines,
  focusComment = null,
  archived = false,
  threadName = null,
  onRefresh,
  onClose,
}: {
  open: boolean;
  /** The thread's own folder, where its line and file comments are made. */
  folder: string;
  startSha: string | null;
  baseSha: string | null;
  threadId: string;
  plan: ChangesPlan;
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
  /** An archived thread's review is read only: no comment can be written. */
  archived?: boolean;
  /** The thread the review goes to, named when the screen opens away from it (the manager's list). */
  threadName?: string | null;
  onRefresh: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const [commitsReadTick, setCommitsReadTick] = useState(0);
  const [openCommits, setOpenCommits] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const commitFolds: CommitFolds = {
    open: openCommits,
    set: (key, open) =>
      setOpenCommits((was) => {
        const next = new Set(was);
        if (open) {
          next.add(key);
        } else {
          next.delete(key);
        }
        return next;
      }),
  };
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

  const hostRefs = useMemo(() => hostRefsOf(plan), [plan]);
  const fromHost = usePullRequestChanges(hostRefs);

  const narrow = useNarrowViewport();
  const flags = useThreadFlags(threadId);
  const filter = useOwnLiveValue('');
  const [current, setCurrent] = useState<string | null>(
    () => readReviewMemory(threadId).current,
  );
  /** The file to scroll back to once it is listed. */
  const [resume] = useState(() => (focusComment === null ? current : null));
  const [resumePlace] = useState(() =>
    focusComment === null ? readReviewMemory(threadId).place : null,
  );
  /** The line kept in view while what loads above it settles. */
  const [heldPlace, setHeldPlace] = useState<ReadingPlace | null>(null);
  const resumed = useRef(false);
  const [finishing, setFinishing] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const [bodyRef, body] = useElementSize();
  const navMax =
    body.width === 0
      ? FILES_PANE_MAX
      : Math.max(
          FILES_PANE_MIN,
          Math.min(FILES_PANE_MAX, body.width - FEED_MIN_WIDTH),
        );
  const navPane = usePanelWidth({
    storageKey: 'review.filesWidth',
    defaultWidth: FILES_PANE_DEFAULT,
    minWidth: FILES_PANE_MIN,
    maxWidth: navMax,
    handleEdge: 'right',
  });
  const navWidth = Math.min(navPane.width, navMax);
  const pinned = useRef<string | null>(null);

  const groups = useMemo(
    () => groupsOf(plan, fromHost.byKey),
    [plan, fromHost.byKey],
  );
  const files = useMemo(() => groups.flatMap((group) => group.files), [groups]);
  const framed = groups.length > 1 || plan.hasPullRequests;
  const hostKeyOf = (group: ReviewGroup): string | null =>
    group.root.kind === 'pull-request' && group.root.local === null
      ? pullRequestKey(group.root.result.ref)
      : null;
  const hostReading = (group: ReviewGroup): boolean => {
    const key = hostKeyOf(group);
    return key !== null && fromHost.reading.has(key);
  };
  const hostFailure = (group: ReviewGroup): string | null => {
    const key = hostKeyOf(group);
    return key === null ? null : (fromHost.failed.get(key) ?? null);
  };

  const viewedOf = (file: ReviewFile): boolean =>
    flags.get(file.bodyKey) === true;
  const setViewed = (file: ReviewFile, viewed: boolean): void => {
    flags.set(file.bodyKey, viewed ? true : null);
    flags.set(file.anyKey, viewed ? true : null);
    flags.set(`${FILE_OPEN_FLAG}${file.key}`, null);
  };
  const viewedCount = files.filter(viewedOf).length;

  const groupOpen = (group: ReviewGroup): boolean => {
    const folded = flags.get(`${FOLD_FLAG}${group.key}`);
    return folded === null
      ? !(group.files.length > 0 && group.files.every(viewedOf))
      : !folded;
  };
  const dirOpen = (group: string, path: string): boolean =>
    flags.get(`${FOLD_FLAG}${group}\0${path}`) !== true;
  const setFold = (id: string, opened: boolean): void =>
    flags.set(`${FOLD_FLAG}${id}`, !opened);
  const setEveryFold = (opened: boolean): void => {
    for (const group of groups) {
      setFold(group.key, opened);
      const walk = (nodes: readonly ChangeTreeNode[]): void => {
        for (const node of nodes) {
          if (node.type === 'dir') {
            setFold(`${group.key}\0${node.path}`, opened);
            walk(node.children);
          }
        }
      };
      walk(buildChangesTree(group.files.map((file) => file.change)));
    }
  };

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
      const id = `${placeOfComment(comment)}\0${comment.path}`;
      byFile.set(id, [...(byFile.get(id) ?? []), comment]);
    }
    return new Map(
      groups.flatMap((group) => {
        const places = placesOf(group);
        return group.files.map((file) => [
          file.key,
          places.flatMap(
            (place) => byFile.get(`${place}\0${file.change.path}`) ?? [],
          ),
        ]);
      }),
    );
  }, [review.comments, groups]);
  const fileOfComment = (comment: ReviewComment): ReviewFile | undefined =>
    files.find((file) =>
      commentsByFile.get(file.key)?.some((one) => one.id === comment.id),
    );
  const groupOfComment = (comment: ReviewComment): ReviewGroup | undefined => {
    const place = placeOfComment(comment);
    return groups.find((group) => placesOf(group).includes(place));
  };
  /** Whether the list a comment is missing from was read whole. */
  const listRead = (comment: ReviewComment): boolean => {
    const group = groupOfComment(comment);
    return group === undefined
      ? !comment.pullRequest && !truncated
      : group.host === null
        ? !truncated && (reason === null || group.files.length > 0)
        : !unreadGroup(group);
  };
  const unlisted = review.comments.filter((comment) => {
    const group = groupOfComment(comment);
    const waiting =
      group !== undefined && group.host !== null && group.answer === undefined;
    return !waiting && fileOfComment(comment) === undefined;
  });
  const drafts = review.comments.filter(
    (comment) => comment.status === 'draft',
  );
  const nextReview = drafts.slice(0, REVIEW_MAX_COMMENTS);
  const outdatedDrafts = async (): Promise<string[]> => {
    const checked = await Promise.all(
      nextReview.map(async (draft) => {
        if (draft.side === 'file') {
          return false;
        }
        const file = fileOfComment(draft);
        return file === undefined
          ? listRead(draft)
          : isOutdated(
              draft,
              file,
              file.host === null ? readFileLines : undefined,
            );
      }),
    );
    return nextReview.filter((_, index) => checked[index]).map(({ id }) => id);
  };
  const openComments = review.comments.filter(
    (comment) => comment.status === 'sent',
  ).length;
  const resolved = review.comments.filter(
    (comment) => comment.status === 'resolved',
  ).length;
  const marksOf = (file: ReviewFile): FileMarks => {
    const own = commentsByFile.get(file.key) ?? [];
    return {
      viewed: viewedOf(file),
      drafts: own.filter((comment) => comment.status === 'draft').length,
      sent: own.filter((comment) => comment.status === 'sent').length,
    };
  };

  const focused = useRef<number | null>(null);
  const unfoldedFor = useRef<number | null>(null);
  const [, setUnfoldedTick] = useState(0);
  useEffect(() => {
    if (!open || focusComment === null || focused.current === focusComment) {
      return;
    }
    const drawn = scroller.current?.querySelector(
      `[data-comment-number="${focusComment}"]`,
    );
    if (drawn) {
      focused.current = focusComment;
      drawn.scrollIntoView({ block: 'center' });
      return;
    }
    const comment = review.comments.find((one) => one.number === focusComment);
    const file = comment === undefined ? undefined : fileOfComment(comment);
    if (file === undefined || unfoldedFor.current === focusComment) {
      return;
    }
    unfoldedFor.current = focusComment;
    pinned.current = file.key;
    setCurrent(file.key);
    setFold(file.group, true);
    flags.set(`${FILE_OPEN_FLAG}${file.key}`, true);
    setUnfoldedTick((tick) => tick + 1);
  });

  useEffect(() => {
    const pane = scroller.current;
    if (!open || narrow || pane === null) {
      return;
    }
    let frame: number | null = null;
    const spy = (): void => {
      frame = null;
      if (pinned.current !== null) {
        return;
      }
      const key = activeKeyOf(pane);
      if (key !== null) {
        setCurrent((was) => (was === key ? was : key));
      }
    };
    const onScroll = (): void => {
      frame ??= requestAnimationFrame(spy);
    };
    const release = (): void => {
      pinned.current = null;
    };
    pane.addEventListener('scroll', onScroll, { passive: true });
    for (const intent of USER_SCROLL_INTENTS) {
      pane.addEventListener(intent, release, { passive: true });
    }
    return () => {
      pane.removeEventListener('scroll', onScroll);
      for (const intent of USER_SCROLL_INTENTS) {
        pane.removeEventListener(intent, release);
      }
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [open, narrow]);

  useEffect(() => {
    if (current !== null) {
      writeReviewMemory(threadId, (was) => ({ ...was, current }));
    }
  }, [current, threadId]);

  useEffect(() => {
    const pane = scroller.current;
    if (!open || pane === null) {
      return;
    }
    let frame: number | null = null;
    const keep = (): void => {
      frame = null;
      const place = readingPlaceOf(pane);
      writeReviewMemory(threadId, (was) => ({ ...was, place }));
    };
    const onScroll = (): void => {
      frame ??= requestAnimationFrame(keep);
    };
    pane.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      pane.removeEventListener('scroll', onScroll);
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [open, threadId]);

  useEffect(() => {
    const pane = scroller.current;
    // A phone that never paged has no current file, only the line it stood at.
    const wanted = resume ?? resumePlace?.key ?? null;
    if (
      !open ||
      resumed.current ||
      wanted === null ||
      pane === null ||
      !files.some((file) => file.key === wanted)
    ) {
      return;
    }
    resumed.current = true;
    if (
      resumePlace?.key === wanted &&
      returnToReadingPlace(pane, resumePlace)
    ) {
      pinned.current = narrow ? null : wanted;
      setHeldPlace(resumePlace);
      return;
    }
    // The top of the pane shows the first file and what stands above it.
    if (!narrow && files[0]?.key !== wanted) {
      pinned.current = wanted;
      setScrollTo(wanted);
    }
  }, [open, narrow, resume, resumePlace, files]);

  useEffect(() => {
    const pane = scroller.current;
    const content = pane?.lastElementChild;
    if (
      heldPlace === null ||
      pane === null ||
      !content ||
      typeof ResizeObserver === 'undefined'
    ) {
      return;
    }
    // Commits and a host's files load after the rows and push them down where the browser does not anchor the scroll.
    const observer = new ResizeObserver(() =>
      returnToReadingPlace(pane, heldPlace),
    );
    observer.observe(content);
    const release = (): void => setHeldPlace(null);
    for (const intent of USER_SCROLL_INTENTS) {
      pane.addEventListener(intent, release, { passive: true });
    }
    return () => {
      observer.disconnect();
      for (const intent of USER_SCROLL_INTENTS) {
        pane.removeEventListener(intent, release);
      }
    };
  }, [heldPlace]);

  useEffect(() => {
    if (scrollTo === null) {
      return;
    }
    [
      ...(scroller.current?.querySelectorAll(
        '[data-review-key],[data-group]',
      ) ?? []),
    ]
      .find(
        (element) =>
          element.getAttribute('data-review-key') === scrollTo ||
          element.getAttribute('data-group') === scrollTo,
      )
      ?.scrollIntoView({ block: 'start' });
    setScrollTo(null);
  }, [scrollTo]);

  const selected =
    files.find((file) => file.key === current) ?? files[0] ?? null;
  const selectedIndex = selected === null ? -1 : files.indexOf(selected);
  // A phone opens on the file it names; what has no file to show stands under it.
  const drawnGroups = narrow
    ? [
        ...groups.filter((group) => group.files.length > 0),
        ...groups.filter((group) => group.files.length === 0),
      ]
    : groups;
  const shownGroupKeys = new Set(
    groups
      .filter(
        (group) =>
          framed &&
          (!narrow ||
            group.files.length === 0 ||
            (selected !== null && selected.group === group.key)),
      )
      .map((group) => group.key),
  );
  const looseUnlisted = unlisted.filter((comment) => {
    const group = groupOfComment(comment);
    return group === undefined || !shownGroupKeys.has(group.key);
  });
  const unlistedBlock = (
    comments: readonly ReviewComment[],
    place: string | null,
  ): React.ReactNode => {
    const gone = comments.filter(listRead);
    const unchecked = comments.filter((comment) => !listRead(comment));
    return (
      <>
        {gone.length === 0 ? null : (
          <GoneComments
            title={
              place === null
                ? 'No longer changed'
                : `No longer in this ${place}`
            }
            comments={gone}
            outdated
            readOnly={archived}
            review={review}
          />
        )}
        {unchecked.length === 0 ? null : (
          <GoneComments
            title="Not shown beside the code — its files were not read"
            comments={unchecked}
            outdated={false}
            readOnly={archived}
            review={review}
          />
        )}
      </>
    );
  };
  const goneBlock = (group: ReviewGroup): React.ReactNode =>
    shownGroupKeys.has(group.key)
      ? unlistedBlock(
          unlisted.filter((comment) => groupOfComment(comment) === group),
          group.root.kind === 'pull-request'
            ? requestNounOf(group.root.result.ref)
            : null,
        )
      : null;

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
        pullRequest={file.pullRequest}
        change={file.change}
        comments={commentsByFile.get(file.key) ?? NO_COMMENTS}
        review={review}
        commentable={!archived}
        readFileLines={file.host === null ? readFileLines : undefined}
        host={file.host}
        open={
          flags.get(`${FILE_OPEN_FLAG}${file.key}`) ??
          (!viewed && (narrow || startsOpen.has(file.key)))
        }
        onToggleOpen={(next) => flags.set(`${FILE_OPEN_FLAG}${file.key}`, next)}
        viewed={viewed}
        changedSinceViewed={!viewed && flags.get(file.anyKey) === true}
        onViewedChange={(next) => setViewed(file, next)}
      />
    );
  };

  const jumpTo = (file: ReviewFile): void => {
    setHeldPlace(null);
    pinned.current = file.key;
    setCurrent(file.key);
    setSheetOpen(false);
    const group = groups.find((one) => one.key === file.group);
    if (group !== undefined && !groupOpen(group)) {
      setFold(group.key, true);
    }
    setScrollTo(file.key);
  };

  const jumpToGroup = (key: string): void => {
    setHeldPlace(null);
    setSheetOpen(false);
    setScrollTo(key);
  };

  const measured = files.every(
    (file) => file.change.added !== null && file.change.removed !== null,
  );
  const added = files.reduce((sum, file) => sum + (file.change.added ?? 0), 0);
  const removed = files.reduce(
    (sum, file) => sum + (file.change.removed ?? 0),
    0,
  );
  const pullRequestCount = plan.roots.filter(
    (root) => root.kind === 'pull-request',
  ).length;
  const nothingToCompare = startSha === null && plan.roots.length === 0;
  const sendLabel = `Send review · ${nextReview.length < drafts.length ? `${nextReview.length} of ` : ''}${drafts.length} ${drafts.length === 1 ? 'comment' : 'comments'}`;
  const refresh = (): void => {
    onRefresh();
    fromHost.refresh();
    setCommitsReadTick((tick) => tick + 1);
  };
  const floor =
    truncated || plan.omitted > 0 || groups.some((group) => unreadGroup(group));
  const nav = (
    <ChangedFilesNav
      filter={filter}
      groups={groups}
      fileCount={files.length}
      viewedCount={viewedCount}
      openComments={openComments}
      resolved={resolved}
      marksOf={marksOf}
      viewedOf={viewedOf}
      selected={selected?.key ?? null}
      groupOpen={groupOpen}
      dirOpen={dirOpen}
      onFold={setFold}
      onEveryFold={setEveryFold}
      jumpTo={jumpTo}
      onGroup={jumpToGroup}
    />
  );
  const onlyRefresh = archived && review.sending !== 'waiting';
  const title = (
    <div
      className={cn(
        'flex min-w-0 flex-1 items-center gap-3 max-sm:gap-y-1',
        onlyRefresh
          ? 'max-sm:grid max-sm:grid-cols-[auto_1fr_auto]'
          : 'max-sm:flex-wrap',
      )}>
      <span className="shrink-0 text-[14px] font-semibold">Review changes</span>
      <span className="shrink-0 text-[12.5px] tabular-nums text-muted-foreground max-sm:min-w-0 max-sm:shrink max-sm:truncate">
        {(plan.hasPullRequests && files.length === 0) ||
        nothingToCompare ? null : (
          <>
            {`${files.length}${floor ? '+' : ''} ${files.length === 1 ? 'file' : 'files'}`}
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
      <span
        data-slot="review-scope"
        className={cn(
          'shrink-0 text-[12.5px] text-muted-foreground max-sm:min-w-0 max-sm:shrink',
          // The line under the header says it, and here it would take a third one.
          onlyRefresh
            ? 'max-sm:col-span-2 max-sm:col-start-1'
            : 'max-sm:hidden',
        )}>
        {plan.hasPullRequests
          ? scopeLine(plan)
          : nothingToCompare
            ? null
            : 'since the thread started'}
      </span>
      <span
        className={cn(
          'ml-auto flex shrink-0 items-center gap-2 max-sm:min-w-0 max-sm:shrink',
          onlyRefresh &&
            'max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1',
        )}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn('text-muted-foreground', PHONE_TOUCH_REACH_CLASS)}
          aria-label="Refresh"
          title={plan.hasPullRequests ? 'Read again' : 'Read the folder again'}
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
        ) : archived ? null : (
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
    <Dialog
      open={open}
      onClose={onClose}
      fullScreen
      title={title}
      label="Review changes">
      <div className="flex h-full min-h-0 flex-col">
        <p className="shrink-0 border-b border-border px-5 py-2 text-[12px] text-muted-foreground">
          {plan.hasPullRequests
            ? pullRequestsLine(plan, groups, threadName)
            : baseLine({ startSha, movedOffStart, upstreamBase })}
          {archived
            ? ' This chat is archived — unarchive it to comment on its changes.'
            : null}
        </p>
        {error ? (
          <ErrorText className="shrink-0 px-5 py-2">{error}</ErrorText>
        ) : null}
        {review.error ? (
          <ErrorText className="shrink-0 px-5 py-2">{review.error}</ErrorText>
        ) : null}
        {finishing &&
        !archived &&
        drafts.length > 0 &&
        review.sending === 'idle' ? (
          <FinishReview
            drafts={nextReview}
            left={drafts.length - nextReview.length}
            threadName={threadName}
            placeOf={(draft) =>
              draft.pullRequest && pullRequestCount > 1
                ? draft.pullRequest
                : draft.folder.startsWith(PULL_REQUEST_PLACE)
                  ? draft.folder.slice(PULL_REQUEST_PLACE.length)
                  : draft.folder === folder
                    ? null
                    : folderName(draft.folder)
            }
            note={review.note}
            onClose={() => setFinishing(false)}
            onSend={() => {
              const text = review.note.get().trim();
              setFinishing(false);
              void outdatedDrafts().then((outdated) =>
                review.send(text === '' ? null : text, outdated),
              );
            }}
          />
        ) : null}
        {focusComment !== null &&
        !review.comments.some((comment) => comment.number === focusComment) ? (
          <p className="shrink-0 px-5 py-2 text-xs text-muted-foreground">
            {`Comment #${focusComment} was deleted.`}
          </p>
        ) : null}
        <div
          ref={bodyRef}
          className={cn('flex min-h-0 flex-1', narrow && 'flex-col')}>
          {narrow ? null : (
            <div
              data-slot="review-files-pane"
              style={{ width: navWidth }}
              className="relative flex shrink-0 flex-col border-r border-border">
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
                {nav}
              </div>
              <PanelResizeHandle
                edge="right"
                label="Resize the file list"
                onMouseDown={navPane.startResize}
                value={navWidth}
                min={navPane.minWidth}
                max={navMax}
                onResize={navPane.resizeTo}
                onReset={navPane.reset}
              />
            </div>
          )}
          {narrow && files.length > 0 && selected !== null ? (
            <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Previous file"
                disabled={selectedIndex <= 0}
                onClick={() => jumpTo(files[selectedIndex - 1]!)}>
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <Button
                type="button"
                variant="secondary"
                data-slot="review-files-button"
                aria-haspopup="dialog"
                aria-expanded={sheetOpen}
                title={selected.change.path}
                className="min-w-0 flex-1 justify-start"
                onClick={() => setSheetOpen(true)}>
                <FolderTree className="size-4 shrink-0" aria-hidden />
                <span className="shrink-0">Files</span>
                <RowText className="font-mono text-[12px] text-muted-foreground">
                  {`${selectedIndex + 1}/${files.length} · ${selected.change.path.split('/').pop()}`}
                </RowText>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Next file"
                disabled={selectedIndex >= files.length - 1}
                onClick={() => jumpTo(files[selectedIndex + 1]!)}>
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            </div>
          ) : null}
          <div
            ref={scroller}
            data-slot="review-feed"
            className={cn(
              'min-h-0 flex-1 overflow-y-auto p-3 sm:p-4',
              narrow && files.length > 0 && 'pt-1',
            )}>
            <SearchResultList
              className={cn('overflow-clip', framed && 'rounded-none border-0')}
              loading={!plan.hasPullRequests && loading && files.length === 0}
              loadingLabel="Reading the folder…"
              unavailableReason={
                plan.hasPullRequests || plan.roots.length > 1 ? null : reason
              }
              partialReason={
                truncated
                  ? 'More files changed than this view lists — showing the first of them by path.'
                  : null
              }
              isEmpty={
                !plan.hasPullRequests &&
                files.length === 0 &&
                unlisted.length === 0
              }
              empty={
                <EmptyState>
                  {nothingToCompare
                    ? 'Geniro cannot tell what changed in this folder. Look at it in your own git.'
                    : 'Nothing has changed in this folder since the chat started.'}
                </EmptyState>
              }>
              <div className="flex flex-col gap-3">
                {!plan.hasPullRequests && reason && plan.roots.length > 1 ? (
                  <EmptyState>{reason}</EmptyState>
                ) : null}
                {drawnGroups.map((group) => {
                  if (narrow && framed && group.files.length === 0) {
                    return (
                      <GroupFrame
                        key={group.key}
                        group={group}
                        open
                        pullRequests={plan.hasPullRequests}
                        onToggle={() => undefined}>
                        <GroupNote
                          group={group}
                          reading={hostReading(group)}
                          failure={hostFailure(group)}
                          onRetry={fromHost.refresh}
                        />
                        <GroupCommits
                          group={group}
                          reloadKey={commitsReadTick}
                          commitFolds={commitFolds}
                        />
                        {goneBlock(group)}
                      </GroupFrame>
                    );
                  }
                  if (narrow) {
                    if (selected === null || selected.group !== group.key) {
                      return null;
                    }
                    const shown = !framed || groupOpen(group);
                    const only = (
                      <>
                        <GroupCommits
                          group={group}
                          reloadKey={commitsReadTick}
                          commitFolds={commitFolds}
                        />
                        <div data-review-key={selected.key}>
                          {card(selected)}
                        </div>
                      </>
                    );
                    return framed ? (
                      <GroupFrame
                        key={group.key}
                        group={group}
                        open={shown}
                        pullRequests={plan.hasPullRequests}
                        onToggle={() => setFold(group.key, !shown)}>
                        {only}
                        {goneBlock(group)}
                      </GroupFrame>
                    ) : (
                      <Fragment key={group.key}>{shown ? only : null}</Fragment>
                    );
                  }
                  const opened = groupOpen(group);
                  const note = (
                    <GroupNote
                      group={group}
                      reading={hostReading(group)}
                      failure={hostFailure(group)}
                      onRetry={fromHost.refresh}
                    />
                  );
                  const cards = group.files.map((file) => (
                    <div key={file.key} data-review-key={file.key}>
                      {card(file)}
                    </div>
                  ));
                  if (!framed) {
                    return (
                      <section
                        key={group.key}
                        data-slot="review-group"
                        data-group={group.key}
                        className="flex flex-col gap-3">
                        {note}
                        <GroupCommits
                          group={group}
                          reloadKey={commitsReadTick}
                          commitFolds={commitFolds}
                        />
                        {cards}
                      </section>
                    );
                  }
                  return (
                    <GroupFrame
                      key={group.key}
                      group={group}
                      open={opened}
                      pullRequests={plan.hasPullRequests}
                      onToggle={() => setFold(group.key, !opened)}>
                      {note}
                      <GroupCommits
                        group={group}
                        reloadKey={commitsReadTick}
                        commitFolds={commitFolds}
                      />
                      {cards}
                      {goneBlock(group)}
                    </GroupFrame>
                  );
                })}
                {unlistedBlock(looseUnlisted, null)}
              </div>
            </SearchResultList>
          </div>
        </div>
        <FailedReadsLine
          className="pr-[max(12px,env(safe-area-inset-right))] pb-[max(4px,env(safe-area-inset-bottom))] pl-[max(20px,env(safe-area-inset-left))]"
          reads={failedRead('the comments', {
            error: review.readError,
            retry: review.retryRead,
          })}
        />
      </div>
      {narrow ? (
        <BottomSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title="Files">
          <div className="px-[4px] pb-[4px]">{nav}</div>
        </BottomSheet>
      ) : null}
    </Dialog>
  );
}

/** The group's commits: a pull request read from its host once opened, a folder from its own base commit. */
interface CommitFolds {
  open: ReadonlySet<string>;
  set: (groupKey: string, open: boolean) => void;
}

function GroupCommits({
  group,
  reloadKey,
  commitFolds,
}: {
  group: ReviewGroup;
  reloadKey: number;
  commitFolds: CommitFolds;
}): React.JSX.Element | null {
  const { root } = group;
  const open = commitFolds.open.has(group.key);
  const onOpenChange = (next: boolean): void =>
    commitFolds.set(group.key, next);
  if (root.kind === 'pull-request' && root.local === null) {
    return (
      <CommitsFold
        lazy
        source={{ kind: 'pull-request', ref: root.result.ref }}
        reloadKey={reloadKey}
        open={open}
        onOpenChange={onOpenChange}
      />
    );
  }
  const reading = root.kind === 'folder' ? root.reading : root.local!;
  const baseSha = reading.baseSha ?? null;
  if (baseSha === null || reading.folder === '') {
    return null;
  }
  return (
    <CommitsFold
      source={{
        kind: 'folder',
        folder: reading.folder,
        baseSha,
      }}
      place={reading.primary ? null : folderName(reading.folder)}
      reloadKey={reloadKey}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

function GroupTitle({
  group,
  compact,
}: {
  group: ReviewGroup;
  compact: boolean;
}): React.JSX.Element {
  const { root } = group;
  if (root.kind === 'folder') {
    return (
      <RowText className="flex-1" title={root.reading.folder}>
        {root.reading.primary
          ? 'This thread’s folder'
          : folderName(root.reading.folder)}
      </RowText>
    );
  }
  const info = root.result.pullRequest;
  return (
    <>
      {info === null ? (
        <GitPullRequest
          aria-hidden="true"
          className="size-3.5 shrink-0 text-hint"
        />
      ) : (
        <PullRequestStateIcon pullRequest={info} />
      )}
      {compact ? (
        <span className="shrink-0 font-mono text-[12px]">
          {pullRequestLabel(root.result.ref)}
        </span>
      ) : (
        <>
          <span className="shrink-0 font-mono text-[12px] max-sm:hidden">
            {pullRequestHeading(root.result.ref)}
          </span>
          <span className="shrink-0 font-mono text-[12px] sm:hidden">
            {pullRequestLabel(root.result.ref)}
          </span>
        </>
      )}
      <RowText
        className={cn(
          'flex-1',
          !compact && 'font-normal text-muted-foreground',
        )}
        title={info?.title}>
        {info?.title ?? ''}
      </RowText>
    </>
  );
}

function groupSource(group: ReviewGroup, pullRequests: boolean): string {
  const { root } = group;
  if (root.kind === 'folder') {
    const lead = pullRequests ? 'Not in a pull request · ' : '';
    if (root.reading.primary) {
      return `${lead}Changed since the thread started`;
    }
    const against =
      root.reading.upstreamBase === null
        ? ''
        : `, against ${root.reading.upstreamBase.ref}`;
    return `${lead === '' ? 'In ' : lead}a worktree this chat’s agents worked in${against}`;
  }
  if (root.local !== null) {
    return `From this Mac · ${folderName(root.local.folder)}`;
  }
  return `From ${hostNameOf(root.result.ref)}`;
}

function GoneComments({
  title,
  comments,
  outdated,
  readOnly,
  review,
}: {
  title: string;
  comments: readonly ReviewComment[];
  outdated: boolean;
  readOnly: boolean;
  review: ReviewController;
}): React.JSX.Element {
  return (
    <section
      data-slot="review-gone-comments"
      className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <h3 className="text-sm font-medium">{title}</h3>
      {comments.map((comment) => (
        <div key={comment.id} className="flex flex-col gap-1">
          <p className="font-mono text-xs text-muted-foreground">
            {comment.path}
          </p>
          <ReviewCommentThread
            comment={comment}
            outdated={outdated}
            apart
            readOnly={readOnly}
            onEdit={(body) => review.edit(comment.id, body)}
            onDelete={() => review.remove(comment.id)}
            onStatus={(status) => review.setStatus(comment.id, status)}
          />
        </div>
      ))}
    </section>
  );
}

function GroupFrame({
  group,
  open,
  pullRequests,
  onToggle,
  children,
}: {
  group: ReviewGroup;
  open: boolean;
  pullRequests: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const foldable = group.files.length > 0;
  const shown = open || !foldable;
  return (
    <section
      data-slot="review-group"
      data-group={group.key}
      className="flex flex-col overflow-clip rounded-card border border-border">
      <GroupHeading
        group={group}
        open={foldable ? open : null}
        pullRequests={pullRequests}
        divided={shown}
        onToggle={onToggle}
      />
      {shown ? (
        <div
          data-slot="review-group-body"
          className="flex flex-col gap-3 p-3 max-sm:p-[8px]">
          {children}
        </div>
      ) : null}
    </section>
  );
}

function GroupHeading({
  group,
  open,
  pullRequests,
  divided,
  onToggle,
}: {
  group: ReviewGroup;
  open: boolean | null;
  pullRequests: boolean;
  divided: boolean;
  onToggle?: () => void;
}): React.JSX.Element {
  const { root } = group;
  const figures = rootFiguresOf(root).summary;
  const info = root.kind === 'pull-request' ? root.result.pullRequest : null;
  const heading = (
    <Row gap={2} className="w-full">
      {open === null ? null : (
        <FoldChevron open={open} className="size-[14px] text-hint" />
      )}
      <GroupTitle group={group} compact={false} />
      {info === null ? null : (
        <span className="shrink-0 text-[12px] font-normal text-muted-foreground">
          {pullRequestStateWord(info)}
        </span>
      )}
      {figures === null ? null : (
        <span className="flex shrink-0 items-center gap-[6px] text-[12px] font-normal text-muted-foreground tabular-nums">
          {`${figures.files} ${figures.files === 1 ? 'file' : 'files'}`}
          <DiffFigures
            added={figures.added}
            removed={figures.removed}
            className="text-[11px]"
          />
        </span>
      )}
    </Row>
  );
  return (
    <header
      data-slot="review-group-heading"
      onClick={
        open === null || onToggle === undefined
          ? undefined
          : foldOnPress(onToggle)
      }
      className={cn(
        'flex flex-col gap-[2px] bg-card px-3 py-2',
        open !== null && 'cursor-pointer',
        divided && 'border-b border-border',
      )}>
      <Row gap={2}>
        {open === null ? (
          <h3 className="type-group-title min-w-0 flex-1">{heading}</h3>
        ) : (
          <h3 className="type-group-title min-w-0 flex-1">
            <button
              type="button"
              aria-expanded={open}
              className="w-full cursor-pointer rounded-md text-left focus-outline"
              onClick={onToggle}>
              {heading}
            </button>
          </h3>
        )}
        {root.kind === 'pull-request' ? (
          <a
            href={root.result.ref.url}
            target="_blank"
            rel="noreferrer"
            title={`Open on ${hostNameOf(root.result.ref)}`}
            aria-label={`Open ${pullRequestHeading(root.result.ref)} on ${hostNameOf(root.result.ref)}`}
            className="flex size-[24px] shrink-0 items-center justify-center rounded-md text-muted-foreground focus-outline is-hover:bg-accent">
            <ExternalLink className="size-[14px]" aria-hidden />
          </a>
        ) : (
          <span aria-hidden="true" className="size-[24px] shrink-0" />
        )}
      </Row>
      <p className="type-meta pl-[22px] text-muted-foreground">
        {groupSource(group, pullRequests)}
      </p>
    </header>
  );
}

function GroupNote({
  group,
  reading,
  failure,
  onRetry,
}: {
  group: ReviewGroup;
  reading: boolean;
  failure: string | null;
  onRetry: () => void;
}): React.JSX.Element | null {
  const { root, answer } = group;
  if (root.kind === 'folder' || root.local !== null) {
    return group.files.length === 0 ? (
      <p className="type-meta text-muted-foreground">No files changed.</p>
    ) : null;
  }
  if (answer === undefined) {
    if (failure !== null && !reading) {
      return (
        <LoadFailed
          layout="inline"
          what={`the files of ${pullRequestHeading(root.result.ref)}`}
          message={failure}
          onRetry={onRetry}
        />
      );
    }
    return reading ? (
      <LoadingState className="h-auto justify-start p-0">
        {`Reading from ${hostNameOf(root.result.ref)}…`}
      </LoadingState>
    ) : null;
  }
  if (answer.access !== undefined) {
    return <PullRequestAccessNote access={answer.access} />;
  }
  const text =
    answer.unavailableReason ??
    (answer.truncated
      ? 'More files changed than one read lists — showing the first of them by path.'
      : answer.changes.length === 0
        ? 'No files changed.'
        : null);
  return text === null ? null : (
    <p className="type-meta text-muted-foreground">{text}</p>
  );
}

/** GitHub's "Finish your review", in the screen under its header rather than over it. */
function FinishReview({
  drafts,
  left,
  threadName,
  placeOf,
  note,
  onClose,
  onSend,
}: {
  drafts: readonly ReviewComment[];
  left: number;
  /** The thread the review reaches, when the screen opened away from it. */
  threadName: string | null;
  placeOf: (draft: ReviewComment) => string | null;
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
          to {reviewRecipient(threadName)} as one message. If it is working, the
          review waits for its turn to end.
          {left === 0
            ? null
            : ` One review carries at most ${REVIEW_MAX_COMMENTS} comments; the other ${left} ${left === 1 ? 'stays a draft' : 'stay drafts'} for the next one.`}
        </p>
      </div>
      <ul className="m-0 flex max-h-48 list-none flex-col gap-2 overflow-y-auto p-0">
        {drafts.map((draft) => (
          <li
            key={draft.id}
            className="rounded-md border border-border px-3 py-2 text-sm">
            <p className="font-mono text-xs break-all text-muted-foreground">
              {[
                `#${draft.number}`,
                placeOf(draft),
                draft.path,
                reviewLineLabel(draft.side, draft.startLine, draft.endLine),
              ]
                .filter((part) => part !== null)
                .join(' · ')}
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
      <div data-keyboard-actions="" className="flex justify-end gap-2">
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
  groups,
  fileCount,
  viewedCount,
  openComments,
  resolved,
  marksOf,
  viewedOf,
  selected,
  groupOpen,
  dirOpen,
  onFold,
  onEveryFold,
  jumpTo,
  onGroup,
}: {
  filter: LiveValue<string>;
  groups: readonly ReviewGroup[];
  fileCount: number;
  viewedCount: number;
  openComments: number;
  resolved: number;
  marksOf: (file: ReviewFile) => FileMarks;
  viewedOf: (file: ReviewFile) => boolean;
  selected: string | null;
  groupOpen: (group: ReviewGroup) => boolean;
  dirOpen: (group: string, path: string) => boolean;
  onFold: (id: string, open: boolean) => void;
  onEveryFold: (open: boolean) => void;
  jumpTo: (file: ReviewFile) => void;
  onGroup: (key: string) => void;
}): React.JSX.Element {
  return (
    <nav aria-label="Changed files" className="flex min-w-0 flex-col gap-2">
      <LiveInput
        text={filter}
        className="shrink-0"
        placeholder="Filter files"
        aria-label="Filter files"
      />
      <Row
        gap={1}
        data-slot="review-nav-summary"
        className="pl-1 max-sm:gap-[16px] max-sm:pr-[8px]">
        <RowText className="flex-1 text-[12px] tabular-nums text-muted-foreground">
          {`${viewedCount} of ${fileCount} viewed`}
          {openComments + resolved > 0
            ? ` · ${openComments} open · ${resolved} resolved`
            : ''}
        </RowText>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Collapse all"
          title="Collapse all — fold every pull request and folder"
          className={cn('size-[24px] shrink-0', PHONE_TOUCH_REACH_CLASS)}
          onClick={() => onEveryFold(false)}>
          <ChevronsDownUp className="size-[14px]" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Expand all"
          title="Expand all — unfold every pull request and folder"
          className={cn('size-[24px] shrink-0', PHONE_TOUCH_REACH_CLASS)}
          onClick={() => onEveryFold(true)}>
          <ChevronsUpDown className="size-[14px]" aria-hidden />
        </Button>
      </Row>
      <FilteredTree
        filter={filter}
        groups={groups}
        marksOf={marksOf}
        viewedOf={viewedOf}
        selected={selected}
        groupOpen={groupOpen}
        dirOpen={dirOpen}
        onFold={onFold}
        jumpTo={jumpTo}
        onGroup={onGroup}
      />
    </nav>
  );
}

function FilteredTree({
  filter,
  groups,
  marksOf,
  viewedOf,
  selected,
  groupOpen,
  dirOpen,
  onFold,
  jumpTo,
  onGroup,
}: {
  filter: LiveValue<string>;
  groups: readonly ReviewGroup[];
  marksOf: (file: ReviewFile) => FileMarks;
  viewedOf: (file: ReviewFile) => boolean;
  selected: string | null;
  groupOpen: (group: ReviewGroup) => boolean;
  dirOpen: (group: string, path: string) => boolean;
  onFold: (id: string, open: boolean) => void;
  jumpTo: (file: ReviewFile) => void;
  onGroup: (key: string) => void;
}): React.JSX.Element {
  const needle = useLiveValueFact(filter, (value) =>
    value.trim().toLowerCase(),
  );
  const byKey = new Map(
    groups.flatMap((group) => group.files.map((file) => [file.key, file])),
  );
  const entries: {
    row: Omit<TreeListRow, 'content'>;
    marks: FileMarks;
    draw: (slot: ReactNode) => ReactNode;
  }[] = [];
  const anyPullRequest = groups.some(
    (group) => group.root.kind === 'pull-request',
  );
  const named = groups.length > 1 || anyPullRequest;
  for (const group of groups) {
    const shown = group.files.filter(
      (file) =>
        needle === '' || file.change.path.toLowerCase().includes(needle),
    );
    if (needle !== '' && shown.length === 0) {
      continue;
    }
    const opened = needle !== '' || groupOpen(group);
    const depth = named ? 1 : 0;
    const holdsSelected = (path: string | null): boolean =>
      shown.some(
        (file) =>
          file.key === selected &&
          (path === null || file.change.path.startsWith(`${path}/`)),
      );
    if (named) {
      const figures = rootFiguresOf(group.root).summary;
      entries.push({
        row: {
          id: group.key,
          depth: 0,
          parentId: null,
          open: group.files.length === 0 ? null : opened,
          heading: true,
          selected: !opened && holdsSelected(null),
          title: groupSource(group, anyPullRequest),
        },
        marks: sumMarks(group.files, marksOf),
        draw: (slot) => (
          <>
            {slot}
            <GroupTitle group={group} compact />
            {figures === null ? null : (
              <span className="shrink-0 text-[11px] font-normal text-hint tabular-nums">
                {figures.files}
              </span>
            )}
          </>
        ),
      });
    }
    if (!opened) {
      continue;
    }
    const walk = (
      nodes: readonly ChangeTreeNode[],
      level: number,
      parentId: string | null,
    ): void => {
      for (const node of nodes) {
        if (node.type === 'dir') {
          const id = `${group.key}\0${node.path}`;
          const dirOpened = needle !== '' || dirOpen(group.key, node.path);
          entries.push({
            row: {
              id,
              depth: level,
              parentId,
              open: dirOpened,
              selected: !dirOpened && holdsSelected(node.path),
              title: node.path,
            },
            marks: sumMarks(
              group.files.filter((file) =>
                file.change.path.startsWith(`${node.path}/`),
              ),
              marksOf,
            ),
            draw: (slot) => (
              <>
                {slot}
                <span className="contents text-muted-foreground">
                  <TreeLine
                    name={node.name}
                    trailing={
                      dirOpened ? null : (
                        <>
                          {node.files}
                          <DiffFigures
                            added={node.added}
                            removed={node.removed}
                            className="text-[11px]"
                          />
                        </>
                      )
                    }
                  />
                </span>
              </>
            ),
          });
          if (dirOpened) {
            walk(node.children, level + 1, id);
          }
          continue;
        }
        const file = shown.find((one) => one.change === node.change);
        if (file === undefined) {
          continue;
        }
        const status = STATUS_META[file.change.status];
        entries.push({
          row: {
            id: file.key,
            depth: level,
            parentId,
            open: null,
            selected: file.key === selected,
            dimmed: viewedOf(file),
            title: file.change.path,
            lead: viewedOf(file) ? (
              <span
                data-slot="tree-viewed"
                role="img"
                aria-label={`Viewed · ${status.label}`}
                title={`Viewed · ${status.label}`}
                className={cn('flex', viewedTickTone(file.change.status))}>
                <Check className="size-[14px]" aria-hidden />
              </span>
            ) : (
              <span
                data-slot="tree-file-kind"
                role="img"
                aria-label={status.label}
                title={status.label}
                className={cn('text-[10px] leading-none', status.className)}>
                ●
              </span>
            ),
          },
          marks: { ...marksOf(file), viewed: false },
          draw: (slot) => (
            <>
              {slot}
              <TreeLine
                name={node.name}
                trailing={
                  <DiffFigures
                    added={file.change.added}
                    removed={file.change.removed}
                    className="text-[11px]"
                  />
                }
              />
            </>
          ),
        });
      }
    };
    walk(
      buildChangesTree(shown.map((file) => file.change)),
      depth,
      named ? group.key : null,
    );
  }
  const rows: TreeListRow[] = entries.map((entry) => ({
    ...entry.row,
    content: entry.draw(<TreeMarkSlot marks={entry.marks} />),
  }));
  return (
    <TreeList
      label="Changed files"
      rows={rows}
      onToggle={onFold}
      onActivate={(id) => {
        const file = byKey.get(id);
        if (file !== undefined) {
          jumpTo(file);
        } else {
          onGroup(id);
        }
      }}
    />
  );
}
