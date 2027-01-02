import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GitPullRequest,
} from 'lucide-react';
import {
  memo,
  type ReactNode,
  useContext,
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
  pullRequestRefOf,
} from '../../shared/pull-request-ref';
import { textHash } from '../../shared/text-hash';
import { useCopiedNote } from '../components/copied-note';
import { DiffFigures } from '../components/diff-figures';
import { EmptyState } from '../components/empty-state';
import { ErrorText } from '../components/error-text';
import { LiveExpandableTextarea } from '../components/expandable-textarea';
import {
  type LiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from '../components/live-value';
import { LoadFailed, LoadingState } from '../components/load-state';
import { MiddleCutText } from '../components/middle-cut-text';
import { holdsWords } from '../components/overlay-closers';
import { PanelResizeHandle, usePanelWidth } from '../components/panel-resize';
import { RowActionsMenu } from '../components/row-actions-menu';
import { SearchField, SearchResultList } from '../components/search-panel';
import { TreeList, type TreeListRow } from '../components/tree-list';
import { Button } from '../components/ui/button';
import { Dialog, DialogPageTitle } from '../components/ui/dialog';
import { FoldChevron } from '../components/ui/fold-chevron';
import type { MenuItem } from '../components/ui/menu';
import { Row, RowText } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { useElementSize } from '../components/use-element-size';
import { useLatestCallback } from '../components/use-latest-callback';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { NearPane, useNear } from '../components/when-near';
import { FolderHostContext } from '../folder-host';
import { BringButton, type BringCode, BroughtLine } from './bring-code';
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
  ChangeTexts,
  ChangeTextsContext,
  type TextedFile,
  useChangeText,
} from './review-change-texts';
import {
  ReviewCommentThread,
  reviewFieldKeys,
  reviewLineLabel,
} from './review-comment-thread';
import { commentsPhrase } from './review-comments-mark';
import { parseFileDiff } from './review-diff-model';
import {
  cardHeightOf,
  changeWords,
  pathParts,
  ReviewFileCard,
  type ReviewFileCardHandle,
  STATUS_META,
  ViewedButton,
} from './review-file-card';
import {
  commentAt,
  contextOf,
  type LinePlace,
  PULL_REQUEST_PLACE,
} from './review-line-place';
import {
  readReviewMemory,
  ReviewThreadContext,
  writeReviewMemory,
} from './review-memory';
import { placeNow } from './review-outdated';
import {
  type ReadingPlace,
  readingPlaceOf,
  returnToReadingPlace,
} from './review-reading-place';
import { TreeLine, TreeMarkSlot } from './review-tree-row';
import { useViewedFiles, viewedKeyOf } from './review-viewed';
import { SettledPullRequestsToggle } from './settled-pull-requests';
import { reviewFoldsOf, useThreadFlags } from './thread-ui-memory';
import {
  type ChangesPlan,
  type ChangesReading,
  changesReadingOf,
  type ChangesRoot,
  fileCountText,
  hostNameOf,
  isApproximate,
  mayRepeatText,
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

interface ReviewFile extends TextedFile {
  viewedKey: string;
  /** The version of its text a Viewed mark is of. */
  body: string;
  /** The marks a version before this one kept among the thread's flags. */
  oldMarks: { body: string; any: string };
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
  /** Its pull request is merged: folded, and read from its host only once it is opened. */
  merged: boolean;
}

function reviewFile(
  group: string,
  folder: string,
  change: GitChange,
  {
    besideTracked = false,
    pullRequest = null,
    host = null,
  }: Partial<Pick<ReviewFile, 'pullRequest' | 'host'>> & {
    besideTracked?: boolean;
  },
): ReviewFile {
  const id = `${folder}\0${change.path}`;
  const key = besideTracked ? `${id}\0untracked` : id;
  const body = change.hash ?? textHash(change.diff ?? '');
  return {
    key,
    folder,
    change,
    viewedKey: viewedKeyOf(key),
    body,
    oldMarks: {
      body: `review-viewed:${id}\0${body}`,
      any: `review-viewed-any:${id}`,
    },
    host,
    group,
    pullRequest,
  };
}

function groupsOf(
  roots: readonly ChangesRoot[],
  merged: readonly ChangesRoot[],
  answers: ReadonlyMap<string, PullRequestChanges>,
): ReviewGroup[] {
  return roots.map((root) => {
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
            reviewFile(root.key, reading.folder, change, {
              besideTracked:
                change.status === 'untracked' && tracked.has(change.path),
              pullRequest:
                root.kind === 'pull-request'
                  ? pullRequestKey(root.result.ref)
                  : null,
            }),
          ),
        ),
        host: null,
        answer: undefined,
        merged: false,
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
          reviewFile(root.key, folder, change, { pullRequest: key, host }),
        ),
      ),
      host,
      answer,
      merged: merged.includes(root),
    };
  });
}

export interface FileMarks {
  viewed: boolean;
  drafts: number;
  sent: number;
}

const NO_MARKS: FileMarks = { viewed: false, drafts: 0, sent: 0 };

/** The marks of every folder over the files in it, by path, the group's own under the empty one. */
function marksByFolder(
  files: readonly ReviewFile[],
  marksOf: (file: ReviewFile) => FileMarks,
): Map<string, FileMarks> {
  const byFolder = new Map<string, FileMarks>();
  for (const file of files) {
    const own = marksOf(file);
    const { path } = file.change;
    for (let end = path.length; end > 0;) {
      end = Math.max(path.lastIndexOf('/', end - 1), 0);
      const folder = path.slice(0, end);
      const held = byFolder.get(folder);
      byFolder.set(folder, {
        viewed: own.viewed && (held?.viewed ?? true),
        drafts: own.drafts + (held?.drafts ?? 0),
        sent: own.sent + (held?.sent ?? 0),
      });
    }
  }
  return byFolder;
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

/** The folder a group read on this Mac comes from. */
function folderOfGroup({ root }: ReviewGroup): string {
  return root.kind === 'folder' ? root.reading.folder : root.local!.folder;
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
  const elements = pane.querySelectorAll<HTMLElement>('[data-review-key]');
  let low = 0;
  let high = elements.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (elements[middle]!.getBoundingClientRect().top > line) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return (
    elements[Math.max(low - 1, 0)]?.getAttribute('data-review-key') ?? null
  );
}

function hostRefsOf(roots: readonly ChangesRoot[]): PullRequestRef[] {
  return roots.flatMap((root) =>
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

/** Who a sent review reaches: the agent of the chat named, else of the chat on screen. */
function reviewRecipient(threadName: string | null): string {
  return threadName === null
    ? 'this chat’s agent'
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
  const [first] = groups;
  const lone =
    groups.length === 1 && first?.root.kind === 'pull-request' ? first : null;
  const parts =
    lone === null
      ? [`Grouped by the chat’s ${noun}s.`]
      : failedGroup(lone)
        ? []
        : [
            `${groupSource(lone, true)}${local ? ', what is not pushed yet included' : ''}. Comments stay in Geniro and go to ${reviewRecipient(threadName)}.`,
          ];
  if (lone === null && local) {
    parts.push(
      `One checked out in a folder on this Mac is read from that folder, so what is not pushed yet is included.`,
    );
  }
  if (lone === null && read !== '') {
    parts.push(
      `${local ? 'The others are' : 'They are'} read from ${read}. Comments stay in Geniro and go to ${reviewRecipient(threadName)}.`,
    );
  }
  if (failed !== '') {
    parts.push(`${failed} could not be read; the reason is below.`);
  }
  if (plan.omitted > 0) {
    parts.push(
      `${plan.omitted} older ${plan.omitted === 1 ? 'one is' : 'ones are'} not shown.`,
    );
  }
  return parts.join(' ');
}

/** What the title says of the comparison: a lone pull request, or a base other than the commit the chat started at. */
function titleScope(
  plan: ChangesPlan,
  roots: readonly ChangesRoot[],
  movedOffStart: boolean,
  upstreamBase: GitChanges['upstreamBase'],
): string | null {
  const [only] = roots;
  if (plan.hasPullRequests) {
    if (roots.length !== 1 || only?.kind !== 'pull-request') {
      return null;
    }
    const { ref, pullRequest } = only.result;
    return [
      pullRequestLabel(ref),
      pullRequest === null ? null : pullRequestStateWord(pullRequest),
      pullRequest?.title ?? null,
    ]
      .filter((part) => part !== null)
      .join(' · ');
  }
  if (movedOffStart) {
    return 'only what is not committed yet';
  }
  return upstreamBase === null ? null : `against ${upstreamBase.ref}`;
}

/** Whether a group's commits can be listed: a pull request's always, a folder's past a known commit. */
function hasCommits({ root }: ReviewGroup): boolean {
  if (root.kind === 'pull-request' && root.local === null) {
    return true;
  }
  const reading = root.kind === 'folder' ? root.reading : root.local!;
  return (reading.baseSha ?? null) !== null && reading.folder !== '';
}

/** From this many files on, a phone's list no longer fits one screen and gets its search. */
const PHONE_FIND_FROM = 9;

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
export const ChangesReviewDialog = memo(function ChangesReviewDialog(
  props: Omit<Parameters<typeof ReviewScreen>[0], 'texts'>,
): React.JSX.Element {
  const { threadId, onRefresh } = props;
  const relist = useLatestCallback((): unknown => onRefresh(), []);
  const host = useContext(FolderHostContext);
  const texts = useMemo(
    () => new ChangeTexts(threadId, relist, host),
    [threadId, relist, host],
  );
  return (
    <ReviewThreadContext.Provider value={props.threadId}>
      <ChangeTextsContext.Provider value={texts}>
        <ReviewScreen {...props} texts={texts} />
      </ChangeTextsContext.Provider>
    </ReviewThreadContext.Provider>
  );
});

function ReviewScreen({
  open,
  folder,
  startSha,
  plan,
  reading,
  texts,
  truncated,
  unreadFolders,
  outOfDate = false,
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
  chatTitle = null,
  code = null,
  onRefresh,
  onClose,
}: {
  open: boolean;
  /** The thread's own folder, where its line and file comments are made. */
  folder: string;
  startSha: string | null;
  threadId: string;
  plan: ChangesPlan;
  /** The figures of the thread's changes chip, which the header repeats, null until there are any; absent, they are counted from `plan`. */
  reading?: ChangesReading | null;
  texts: ChangeTexts;
  truncated: boolean;
  /** The folders the newest read has no answer about; null when that is all of them. */
  unreadFolders: readonly string[] | null;
  /** `plan` is an earlier reading: the newest one was not whole. */
  outOfDate?: boolean;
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
  /** The chat the changes are of, named in the header where the page covers it. */
  chatTitle?: string | null;
  /** The way of this work into the Mac's own folder, for a chat of another machine. */
  code?: BringCode | null;
  /** Read the changes again; a promise it returns ends with that read. */
  onRefresh: () => unknown;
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

  const narrow = useNarrowViewport();
  const flags = useThreadFlags(reviewFoldsOf(threadId));
  const oldFlags = useThreadFlags(threadId);
  const viewedFiles = useViewedFiles(threadId);
  const focusedPullRequest =
    focusComment === null
      ? null
      : (review.comments.find((one) => one.number === focusComment)
          ?.pullRequest ?? null);
  const [mergedPressed, setMergedPressed] = useState<boolean | null>(null);
  const mergedShown =
    mergedPressed ??
    plan.merged.some(
      ({ result }) => pullRequestKey(result.ref) === focusedPullRequest,
    );
  const roots = useMemo(
    () => (mergedShown ? [...plan.roots, ...plan.merged] : plan.roots),
    [plan, mergedShown],
  );
  const fromHost = usePullRequestChanges(
    hostRefsOf(
      roots.filter(
        (root) =>
          roots.length === 1 ||
          plan.roots.includes(root) ||
          flags.get(`${FOLD_FLAG}${root.key}`) === false,
      ),
    ),
  );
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
  const [checking, setChecking] = useState(false);
  /** The comments the last press of Send could not check against their files. */
  const [uncheckedDrafts, setUncheckedDrafts] = useState<readonly string[]>([]);
  const closeFinish = (): void => {
    setFinishing(false);
    setUncheckedDrafts([]);
  };
  const [aboutOpen, setAboutOpen] = useState(false);
  const [commitsOpen, setCommitsOpen] = useState(false);
  /** A phone shows the list, or one file on a page over it. */
  const [filePage, setFilePage] = useState(false);
  const pageCard = useRef<ReviewFileCardHandle | null>(null);
  const { copy, note: copiedNote } = useCopiedNote();
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const [feedPane, setFeedPane] = useState<HTMLDivElement | null>(null);
  const feedRef = useLatestCallback(
    (pane: HTMLDivElement | null): void => {
      if (!narrow) {
        scroller.current = pane;
      }
      setFeedPane(pane);
    },
    [narrow],
  );
  const [treePane, setTreePane] = useState<HTMLDivElement | null>(null);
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
    () => groupsOf(roots, plan.merged, fromHost.byKey),
    [roots, plan.merged, fromHost.byKey],
  );
  const files = useMemo(() => groups.flatMap((group) => group.files), [groups]);
  const framed = groups.length > 1;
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

  const viewedOf = (file: ReviewFile): boolean => {
    const viewed = viewedFiles.get(file.viewedKey);
    return viewed === undefined
      ? oldFlags.get(file.oldMarks.body) === true
      : viewed === file.body;
  };
  const viewedBefore = (file: ReviewFile): boolean =>
    viewedFiles.get(file.viewedKey) !== undefined ||
    oldFlags.get(file.oldMarks.any) === true;
  const setViewed = useLatestCallback(
    (file: ReviewFile, viewed: boolean): void => {
      viewedFiles.set(file.viewedKey, viewed ? file.body : null);
      const old = [file.oldMarks.body, file.oldMarks.any].filter(
        (key) => oldFlags.get(key) !== null,
      );
      if (old.length > 0) {
        oldFlags.setAll(old.map((key) => [key, null]));
      }
      if (flags.get(`${FILE_OPEN_FLAG}${file.key}`) !== null) {
        flags.set(`${FILE_OPEN_FLAG}${file.key}`, null);
      }
    },
    [],
  );
  const setFileOpen = useLatestCallback(
    (file: ReviewFile, opened: boolean): void =>
      flags.set(`${FILE_OPEN_FLAG}${file.key}`, opened),
    [],
  );

  const groupOpen = (group: ReviewGroup): boolean => {
    const folded = flags.get(`${FOLD_FLAG}${group.key}`);
    return folded === null
      ? !group.merged &&
          !(group.files.length > 0 && group.files.every(viewedOf))
      : !folded;
  };
  const dirOpen = (group: string, path: string): boolean =>
    flags.get(`${FOLD_FLAG}${group}\0${path}`) !== true;
  const setFold = (id: string, opened: boolean): void =>
    flags.set(`${FOLD_FLAG}${id}`, !opened);
  const setEveryFold = (opened: boolean): void => {
    const ids: string[] = [];
    for (const group of groups) {
      const walk = (nodes: readonly ChangeTreeNode[]): void => {
        for (const node of nodes) {
          if (node.type === 'dir') {
            ids.push(`${group.key}\0${node.path}`);
            walk(node.children);
          }
        }
      };
      walk(buildChangesTree(group.files.map((file) => file.change)));
    }
    // A folder stands open unless it was folded, so opening them all keeps nothing.
    flags.setAll([
      ...ids.map((id) => [`${FOLD_FLAG}${id}`, opened ? null : true] as const),
      ...groups.map(({ key }) => [`${FOLD_FLAG}${key}`, !opened] as const),
    ]);
  };

  const startsOpen = useMemo(() => {
    const opened = new Set<string>();
    let rows = 0;
    for (const file of files) {
      if (rows <= OPEN_ROW_BUDGET) {
        opened.add(file.key);
      }
      rows += file.change.lines ?? file.change.diff?.split('\n').length ?? 0;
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
  const fileByComment = useMemo(
    () =>
      new Map(
        files
          .toReversed()
          .flatMap((file) =>
            (commentsByFile.get(file.key) ?? []).map((one) => [one.id, file]),
          ),
      ),
    [files, commentsByFile],
  );
  const fileOfComment = (comment: ReviewComment): ReviewFile | undefined =>
    fileByComment.get(comment.id);
  const groupOfComment = (comment: ReviewComment): ReviewGroup | undefined => {
    const place = placeOfComment(comment);
    return groups.find((group) => placesOf(group).includes(place));
  };
  /** Whether the newest read gave no answer about where a listed file is, so what is shown of it is from before. */
  const unreadNow = (file: ReviewFile): boolean => {
    if (file.host === null) {
      return unreadFolders === null || unreadFolders.includes(file.folder);
    }
    const group = groups.find((one) => one.key === file.group);
    return group !== undefined && hostFailure(group) !== null;
  };
  /** Whether the list a comment is missing from was read whole. */
  const listRead = (comment: ReviewComment): boolean => {
    const group = groupOfComment(comment);
    if (group === undefined ? comment.pullRequest : group.host !== null) {
      return group !== undefined && !unreadGroup(group);
    }
    const folder = group === undefined ? comment.folder : folderOfGroup(group);
    return (
      !truncated &&
      !outOfDate &&
      unreadFolders !== null &&
      !unreadFolders.includes(folder) &&
      (group === undefined || reason === null || group.files.length > 0)
    );
  };
  const hiddenPlaces = new Set(
    mergedShown
      ? []
      : plan.merged.map(
          ({ result }) => `${PULL_REQUEST_PLACE}${pullRequestKey(result.ref)}`,
        ),
  );
  const unlisted = review.comments.filter((comment) => {
    if (hiddenPlaces.has(placeOfComment(comment))) {
      return false;
    }
    const group = groupOfComment(comment);
    const waiting =
      group !== undefined && group.host !== null && group.answer === undefined;
    return !waiting && fileOfComment(comment) === undefined;
  });
  const drafts = review.comments.filter(
    (comment) => comment.status === 'draft',
  );
  const nextReview = drafts.slice(0, REVIEW_MAX_COMMENTS);
  /** Where `comments` stand now and in which text of their file; one whose file could not be read is missing. */
  const placesOfComments = async (
    comments: readonly ReviewComment[],
  ): Promise<Map<string, LinePlace & { change?: GitChange }>> => {
    const places = await Promise.all(
      comments.map(
        async (
          comment,
        ): Promise<[string, LinePlace & { change?: GitChange }][]> => {
          const file = fileOfComment(comment);
          if (comment.side === 'file') {
            return [[comment.id, { standing: 'stands', start: null }]];
          }
          if (file === undefined) {
            return listRead(comment)
              ? [[comment.id, { standing: 'outdated', start: null }]]
              : [];
          }
          const diff = unreadNow(file)
            ? undefined
            : await texts.textOf(file, outOfDate);
          if (diff === undefined) {
            return [];
          }
          const change = { ...file.change, diff };
          const place = await placeNow(
            comment,
            { ...file, change },
            file.host === null ? readFileLines : undefined,
          );
          return [[comment.id, { ...place, change }]];
        },
      ),
    );
    return new Map(places.flat());
  };
  const draftPlaces = () => placesOfComments(nextReview);
  const findPlaces = useLatestCallback(draftPlaces, []);
  const contextsAsked = useRef(new Set<string>());
  /** Keeps what stands around the comments an older version made, while they still stand at their own numbers. */
  const keepContexts = useLatestCallback(async (): Promise<void> => {
    const bare = review.comments.filter(
      ({ id, context, side }) =>
        context === null && side !== 'file' && !contextsAsked.current.has(id),
    );
    const places = await placesOfComments(bare);
    const contexts = bare
      .flatMap(({ id, side, quote }) => {
        const place = places.get(id);
        const diff = place?.change?.diff;
        return side === 'file' ||
          place?.standing !== 'stands' ||
          place.start === null ||
          typeof diff !== 'string' ||
          contextsAsked.current.has(id)
          ? []
          : [
              {
                id,
                context: contextOf(
                  side,
                  quote,
                  place.start,
                  diff,
                  parseFileDiff(diff),
                ),
              },
            ];
      })
      .slice(0, REVIEW_MAX_COMMENTS);
    if (contexts.length > 0) {
      contexts.forEach(({ id }) => contextsAsked.current.add(id));
      await review.keepContexts(contexts);
    }
  }, []);
  useEffect(() => {
    if (open && !archived) {
      void keepContexts();
    }
  }, [open, archived, files, review.comments, keepContexts]);
  const sendReview = async (anyway: boolean): Promise<void> => {
    const text = review.note.get().trim();
    setChecking(true);
    const places = await draftPlaces().finally(() => setChecking(false));
    const unchecked = nextReview
      .filter(({ id }) => !places.has(id))
      .map(({ id }) => id);
    if (unchecked.length > 0 && !anyway) {
      setUncheckedDrafts(unchecked);
      return;
    }
    closeFinish();
    await review.send(text === '' ? null : text, {
      outdated: nextReview
        .filter(({ id }) => places.get(id)?.standing === 'outdated')
        .map(({ id }) => id),
      moved: nextReview.flatMap((draft) => {
        const { startLine } = commentAt(draft, places.get(draft.id));
        return startLine === null || startLine === draft.startLine
          ? []
          : [{ id: draft.id, startLine }];
      }),
    });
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

  // The file the screen opens on is read and drawn at once, wherever it stands.
  const focusedComment =
    focusComment === null
      ? undefined
      : review.comments.find((one) => one.number === focusComment);
  const opensOn =
    focusedComment === undefined
      ? resumePlace === null
        ? null
        : (files.find((file) => file.key === resumePlace.key) ?? null)
      : (fileOfComment(focusedComment) ?? null);
  const opensOnOpen =
    opensOn !== null &&
    (flags.get(`${FILE_OPEN_FLAG}${opensOn.key}`) ??
      (!viewedOf(opensOn) && startsOpen.has(opensOn.key)));
  const opensOnText = useChangeText(opensOn, open && opensOnOpen);
  const opensOnPending =
    opensOnOpen &&
    opensOnText?.error === null &&
    opensOnText.change.diff === undefined;

  const focused = useRef<number | null>(null);
  const unfoldedFor = useRef<number | null>(null);
  const openedFor = useRef<number | null>(null);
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
    const file =
      focusedComment === undefined ? undefined : fileOfComment(focusedComment);
    // A merged pull request is read once it is opened, and only then has the file.
    const group =
      focusedComment === undefined ? undefined : groupOfComment(focusedComment);
    if (group?.merged && openedFor.current !== focusComment) {
      openedFor.current = focusComment;
      setFold(group.key, true);
    }
    if (file === undefined || unfoldedFor.current === focusComment) {
      return;
    }
    unfoldedFor.current = focusComment;
    setFilePage(true);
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
  }, [open, threadId, narrow, filePage]);

  useEffect(() => {
    const pane = scroller.current;
    const wanted = narrow
      ? filePage && resumePlace?.key === current
        ? current
        : null
      : (resume ?? resumePlace?.key ?? null);
    if (
      !open ||
      resumed.current ||
      wanted === null ||
      pane === null ||
      !files.some((file) => file.key === wanted)
    ) {
      return;
    }
    if (resumePlace?.key === wanted && opensOnPending) {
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
  }, [
    open,
    narrow,
    filePage,
    current,
    resume,
    resumePlace,
    files,
    opensOnPending,
  ]);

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
    const find = (
      pane: HTMLElement | null,
      attributes: readonly string[],
    ): Element | undefined =>
      [
        ...(pane?.querySelectorAll(
          attributes.map((name) => `[${name}]`).join(),
        ) ?? []),
      ].find((element) =>
        attributes.some((name) => element.getAttribute(name) === scrollTo),
      );
    find(scroller.current ?? feedPane, [
      'data-review-key',
      'data-group',
    ])?.scrollIntoView({ block: 'start' });
    find(treePane, ['data-tree-id'])?.scrollIntoView({ block: 'nearest' });
    setScrollTo(null);
  }, [scrollTo, feedPane, treePane]);

  const selected =
    files.find((file) => file.key === current) ?? files[0] ?? null;
  const pageFile =
    narrow && filePage
      ? (files.find((file) => file.key === current) ?? null)
      : null;
  const pageText = useChangeText(pageFile, false);
  const pageIndex = pageFile === null ? -1 : files.indexOf(pageFile);
  const pageGone = filePage && files.length > 0 && pageIndex < 0;
  useEffect(() => {
    if (narrow && pageGone) {
      setFilePage(false);
    }
  }, [narrow, pageGone]);
  const looseUnlisted = unlisted.filter(
    (comment) => groupOfComment(comment) === undefined,
  );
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
    unlistedBlock(
      unlisted.filter((comment) => groupOfComment(comment) === group),
      group.root.kind === 'pull-request'
        ? requestNounOf(group.root.result.ref)
        : null,
    );

  const card = (
    file: ReviewFile,
    { page = false, atOnce = false } = {},
  ): React.JSX.Element => {
    const viewed = viewedOf(file);
    return (
      <FeedFile
        key={file.key}
        file={file}
        place={
          file.host !== null || file.folder === folder
            ? null
            : folderName(file.folder)
        }
        comments={commentsByFile.get(file.key) ?? NO_COMMENTS}
        filesUnread={unreadNow(file)}
        review={review}
        commentable={!archived}
        readFileLines={file.host === null ? readFileLines : undefined}
        open={
          flags.get(`${FILE_OPEN_FLAG}${file.key}`) ??
          (!viewed && startsOpen.has(file.key))
        }
        viewed={viewed}
        changedSinceViewed={!viewed && viewedBefore(file)}
        atOnce={
          page || atOnce || file.key === current || file.key === opensOn?.key
        }
        page={page}
        onOpenChange={setFileOpen}
        onViewedChange={setViewed}
        cardRef={page ? pageCard : undefined}
      />
    );
  };

  const jumpTo = (file: ReviewFile): void => {
    setHeldPlace(null);
    pinned.current = file.key;
    setCurrent(file.key);
    setFilePage(narrow);
    const group = groups.find((one) => one.key === file.group);
    if (group !== undefined && !groupOpen(group)) {
      setFold(group.key, true);
    }
    // A phone returns to the line it stood at the first time that file is opened again.
    if (!narrow || resumed.current || resumePlace?.key !== file.key) {
      setScrollTo(file.key);
    }
  };

  const jumpToGroup = (key: string): void => {
    setHeldPlace(null);
    setScrollTo(key);
  };

  const counted = reading === undefined ? changesReadingOf({ plan }) : reading;
  const repeats = mayRepeatText(plan);
  const pullRequestCount = plan.roots.filter(
    (root) => root.kind === 'pull-request',
  ).length;
  const nothingToCompare = startSha === null && plan.roots.length === 0;
  const sendCount =
    nextReview.length < drafts.length
      ? `${nextReview.length} of ${drafts.length}`
      : `${drafts.length}`;
  const refresh = (): void => {
    onRefresh();
    fromHost.refresh();
    setCommitsReadTick((tick) => tick + 1);
  };
  const waitingToSend = review.sending === 'waiting';
  const waitingLine = (
    <>
      <span className="min-w-0 truncate text-[12.5px] font-normal text-muted-foreground max-sm:flex-1 max-sm:text-[13px]">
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
  );
  const sendButton = (
    <Button
      type="button"
      size={narrow ? 'touch' : 'sm'}
      aria-expanded={finishing && drafts.length > 0}
      aria-controls="finish-review"
      disabled={drafts.length === 0 || review.sending === 'sending'}
      onClick={() => (finishing ? closeFinish() : setFinishing(true))}>
      {drafts.length === 0
        ? 'Send review'
        : narrow
          ? `Send review · ${sendCount} ${drafts.length === 1 ? 'comment' : 'comments'}`
          : `Send review · ${sendCount}`}
    </Button>
  );
  const footReview = waitingToSend
    ? waitingLine
    : drafts.length > 0 && !archived
      ? sendButton
      : null;
  const finishShown =
    finishing && !archived && drafts.length > 0 && review.sending === 'idle';
  const [places, setPlaces] = useState<ReadonlyMap<string, LinePlace>>(
    new Map(),
  );
  useEffect(() => {
    if (!finishShown) {
      return;
    }
    let current = true;
    void findPlaces().then((found) => {
      if (current) {
        setPlaces(found);
      }
    });
    return () => {
      current = false;
    };
  }, [finishShown, files, review.comments, findPlaces]);
  const lonePullRequest =
    roots.length === 1 && roots[0]?.kind === 'pull-request'
      ? roots[0].result.ref
      : null;
  const foldable =
    framed ||
    (!narrow &&
      files.some((file) => pathParts(file.change.path).folder !== ''));
  const menu: MenuItem[] = [
    ...(groups.some(hasCommits)
      ? [{ value: 'commits', label: 'Commits' }]
      : []),
    { value: 'refresh', label: 'Refresh' },
    {
      value: 'about',
      label: 'How this is compared',
      checked: aboutOpen,
    },
    ...(lonePullRequest === null
      ? []
      : [
          {
            value: 'open',
            label: `Open ${pullRequestLabel(lonePullRequest)} on ${hostNameOf(lonePullRequest)}`,
          },
        ]),
    ...(foldable
      ? [
          { value: 'collapse', label: 'Collapse all' },
          { value: 'expand', label: 'Expand all' },
        ]
      : []),
  ];
  const onMenu = (value: string): void => {
    switch (value) {
      case 'commits':
        if (groups.length === 1) {
          setOpenCommits(new Set([groups[0]!.key]));
        }
        setCommitsOpen(true);
        return;
      case 'refresh':
        refresh();
        return;
      case 'about':
        setAboutOpen((was) => !was);
        return;
      case 'open':
        window.open(lonePullRequest!.url, '_blank', 'noreferrer');
        return;
      default:
        setEveryFold(value === 'expand');
    }
  };
  const figures =
    counted === null || counted.summary === null || nothingToCompare ? null : (
      <span
        data-slot="review-figures"
        className="shrink-0 text-[12.5px] font-normal text-muted-foreground tabular-nums max-sm:text-[13px]">
        {fileCountText(counted.summary.files, counted)}
        {counted.partial ||
        counted.approximate ||
        counted.summary.added === null ||
        counted.summary.removed === null ? null : (
          <>
            {' · '}
            <span className="text-success">{`+${counted.summary.added}`}</span>{' '}
            <span className="text-destructive">{`−${counted.summary.removed}`}</span>
          </>
        )}
      </span>
    );
  const scope = titleScope(plan, roots, movedOffStart, upstreamBase);
  const scopeText =
    scope === null ? null : (
      <span
        data-slot="review-scope"
        title={
          lonePullRequest === null
            ? scope
            : `${pullRequestRefOf(lonePullRequest).path}${scope}`
        }
        className="min-w-0 truncate">
        {narrow && figures !== null ? `· ${scope}` : scope}
      </span>
    );
  const title = (
    <DialogPageTitle
      title="Changes"
      detail={
        narrow ? (
          figures === null && scopeText === null ? null : (
            <>
              {figures}
              {scopeText}
            </>
          )
        ) : (
          <>
            {chatTitle === null ? null : (
              <span
                title={chatTitle}
                className="min-w-0 shrink-[2] truncate text-foreground">
                {chatTitle}
              </span>
            )}
            {chatTitle === null || scopeText === null ? null : (
              <span aria-hidden="true">·</span>
            )}
            {scopeText}
          </>
        )
      }>
      {narrow ? null : figures}
      <RowActionsMenu
        label="More about these changes"
        items={menu}
        onSelect={onMenu}
      />
      {narrow || code === null ? null : <BringButton code={code} />}
      {narrow
        ? null
        : waitingToSend
          ? waitingLine
          : archived
            ? null
            : sendButton}
    </DialogPageTitle>
  );
  const groupNote = (group: ReviewGroup): React.JSX.Element => (
    <GroupNote
      group={group}
      reading={hostReading(group)}
      failure={hostFailure(group)}
      onRetry={fromHost.refresh}
    />
  );

  const toggleMerged = (): void => {
    setMergedPressed(!mergedShown);
    if (!mergedShown) {
      jumpToGroup(plan.merged[0]!.key);
    }
  };
  const mergedToggle =
    plan.merged.length === 0 ? null : (
      <div
        data-slot="review-settled"
        className="flex shrink-0 border-t border-border px-3 py-[4px] max-sm:px-[8px]">
        <SettledPullRequestsToggle
          settled={plan.merged.map(({ result }) => result)}
          open={mergedShown}
          onToggle={toggleMerged}
          className="h-[30px] w-full justify-start gap-[7px] rounded-md px-[5px] text-[12.5px] font-normal hover:text-foreground max-sm:h-touch"
        />
      </div>
    );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullScreen
      page
      title={title}
      label="Changes">
      <div className="flex h-full min-h-0 flex-col">
        {aboutOpen ? (
          <p
            data-slot="review-about"
            className="shrink-0 border-b border-border px-5 py-2 text-[12.5px] text-muted-foreground max-sm:px-[16px] max-sm:text-[13px]">
            {plan.hasPullRequests
              ? pullRequestsLine(plan, groups, threadName)
              : baseLine({ startSha, movedOffStart, upstreamBase })}
          </p>
        ) : null}
        {code === null ? null : <BroughtLine code={code} />}
        {archived ? (
          <p className="shrink-0 border-b border-border px-5 py-2 text-[12.5px] text-muted-foreground max-sm:px-[16px] max-sm:text-[13px]">
            This chat is archived — unarchive it to comment on its changes.
          </p>
        ) : null}
        {review.error ? (
          <ErrorText className="shrink-0 px-5 py-2">{review.error}</ErrorText>
        ) : null}
        {finishShown ? (
          <FinishReview
            drafts={nextReview}
            places={places}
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
            checking={checking}
            unchecked={
              nextReview.filter(({ id }) => uncheckedDrafts.includes(id)).length
            }
            onClose={closeFinish}
            onSend={(anyway) => void sendReview(anyway)}
          />
        ) : null}
        {focusComment !== null &&
        !review.comments.some((comment) => comment.number === focusComment) ? (
          <p className="shrink-0 px-5 py-2 text-xs text-muted-foreground">
            {`Comment #${focusComment} was deleted.`}
          </p>
        ) : null}
        <div ref={bodyRef} className="flex min-h-0 flex-1">
          {narrow ? null : (
            <div
              data-slot="review-files-pane"
              style={{ width: navWidth }}
              className="relative flex shrink-0 flex-col border-r border-border">
              <div
                ref={setTreePane}
                className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
                <NearPane pane={treePane}>
                  <ChangedFilesNav
                    filter={filter}
                    groups={groups}
                    openComments={openComments}
                    resolved={resolved}
                    marksOf={marksOf}
                    viewedOf={viewedOf}
                    selected={selected?.key ?? null}
                    groupOpen={groupOpen}
                    dirOpen={dirOpen}
                    onFold={setFold}
                    jumpTo={jumpTo}
                    onGroup={jumpToGroup}
                  />
                </NearPane>
              </div>
              {mergedToggle}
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
          <div
            ref={feedRef}
            data-slot={narrow ? 'review-files-page' : 'review-feed'}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto sm:p-4">
            <NearPane pane={feedPane}>
              <SearchResultList
                className={cn(
                  'overflow-clip',
                  (framed || narrow || plan.hasPullRequests) &&
                    'rounded-none border-0',
                )}
                loading={
                  files.length === 0 &&
                  (plan.pending > 0 || (loading && groups.length === 0))
                }
                loadingLabel={
                  plan.pending > 0
                    ? 'Reading the pull requests…'
                    : 'Reading the folder…'
                }
                unavailableReason={
                  plan.hasPullRequests || plan.roots.length > 1 ? null : reason
                }
                partialReason={
                  truncated
                    ? 'More files changed than this view lists — showing the first of them by path.'
                    : null
                }
                isEmpty={
                  files.length === 0 &&
                  unlisted.length === 0 &&
                  groups.every(({ root }) => root.kind === 'folder')
                }
                empty={
                  <EmptyState>
                    {plan.merged.length > 0
                      ? `Nothing changed outside the merged ${planNounOf(plan)}s.`
                      : nothingToCompare
                        ? 'Geniro cannot tell what changed in this folder. Look at it in your own git.'
                        : 'Nothing has changed in this folder since the chat started.'}
                  </EmptyState>
                }>
                <div className="flex flex-col gap-3">
                  {!plan.hasPullRequests && reason && plan.roots.length > 1 ? (
                    <EmptyState>{reason}</EmptyState>
                  ) : null}
                  {repeats === null ? null : (
                    <p
                      data-slot="review-may-repeat"
                      className="type-meta text-muted-foreground max-sm:-mb-[12px] max-sm:px-[16px] max-sm:pt-[12px]">
                      {repeats}
                    </p>
                  )}
                  {narrow ? (
                    <PhoneFiles
                      filter={filter}
                      groups={groups}
                      framed={framed}
                      pullRequests={plan.hasPullRequests}
                      findable={files.length >= PHONE_FIND_FROM}
                      marksOf={marksOf}
                      groupOpen={groupOpen}
                      onFold={setFold}
                      jumpTo={jumpTo}
                      note={(group) => (
                        <>
                          {groupNote(group)}
                          {goneBlock(group)}
                        </>
                      )}
                    />
                  ) : (
                    groups.map((group) => {
                      const opened = groupOpen(group);
                      const note = groupNote(group);
                      const cards =
                        framed && !opened
                          ? null
                          : group.files.map((file, index) =>
                              card(file, { atOnce: index < DRAWN_AT_ONCE }),
                            );
                      if (!framed) {
                        return (
                          <section
                            key={group.key}
                            data-slot="review-group"
                            data-group={group.key}
                            className="flex flex-col gap-3">
                            {note}
                            {cards}
                            {goneBlock(group)}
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
                          {cards}
                          {goneBlock(group)}
                        </GroupFrame>
                      );
                    })
                  )}
                  <div className="flex flex-col gap-3 empty:hidden max-sm:px-[12px] max-sm:pb-[12px]">
                    {plan.pending > 0 ? (
                      <LoadingState className="h-auto justify-start p-0">
                        Reading the pull requests…
                      </LoadingState>
                    ) : null}
                    {unlistedBlock(looseUnlisted, null)}
                  </div>
                </div>
              </SearchResultList>
            </NearPane>
          </div>
        </div>
        {narrow ? mergedToggle : null}
        <FailedReadsLine
          className="pr-[max(12px,env(safe-area-inset-right))] pb-[max(4px,env(safe-area-inset-bottom))] pl-[max(20px,env(safe-area-inset-left))]"
          reads={[
            ...failedRead('the newest changes', { error, retry: refresh }),
            ...failedRead('the comments', {
              error: review.readError,
              retry: review.retryRead,
            }),
          ]}
        />
        {narrow && (footReview !== null || code !== null) && !finishShown ? (
          <div
            data-slot="review-foot"
            className="flex shrink-0 flex-col gap-[6px] border-t border-border px-[16px] py-[8px]">
            {code === null || code.problem === null || waitingToSend ? null : (
              <p className="m-0 text-[13px] wrap-anywhere text-muted-foreground">
                {code.problem}
              </p>
            )}
            <div className="flex items-center gap-[8px]">
              {code === null || waitingToSend ? null : (
                <BringButton code={code} touch />
              )}
              {footReview}
            </div>
          </div>
        ) : null}
      </div>
      <Dialog
        open={pageFile !== null}
        onClose={() => setFilePage(false)}
        fullScreen
        page
        label={pageFile?.change.path}
        title={
          pageFile === null ? null : (
            <DialogPageTitle
              title={pathParts(pageFile.change.path).name}
              cutMiddle
              detail={
                <>
                  <FilePlace change={pageFile.change} />
                  <span className="shrink-0 tabular-nums">
                    {`${pageIndex + 1} of ${files.length}`}
                  </span>
                </>
              }>
              {copiedNote}
              <RowActionsMenu
                label="More for this file"
                items={[
                  ...(archived
                    ? []
                    : [{ value: 'comment', label: 'Comment on the file' }]),
                  { value: 'copy', label: 'Copy path' },
                ]}
                onSelect={(value) =>
                  value === 'copy'
                    ? copy(pageFile.change.path, 'Path')
                    : pageCard.current?.commentOnFile()
                }
              />
            </DialogPageTitle>
          )
        }>
        {pageFile === null ? null : (
          <div className="flex h-full min-h-0 flex-col">
            {review.error ? (
              <ErrorText className="shrink-0 px-[16px] py-2">
                {review.error}
              </ErrorText>
            ) : null}
            <div
              ref={scroller}
              data-slot="review-feed"
              className="min-h-0 flex-1 overflow-y-auto">
              {card(pageFile, { page: true })}
            </div>
            <div
              data-slot="review-file-foot"
              className="flex shrink-0 items-center gap-[8px] border-t border-border px-[8px] py-[8px]">
              <Button
                type="button"
                variant="ghost"
                size="bar"
                aria-label="Previous file"
                disabled={pageIndex <= 0}
                onClick={() => jumpTo(files[pageIndex - 1]!)}>
                <ChevronLeft className="size-[20px]" aria-hidden />
              </Button>
              <span className="min-w-0 flex-1">
                <ViewedButton
                  size="touch"
                  disabled={pageText?.stale === true}
                  path={pageFile.change.path}
                  viewed={viewedOf(pageFile)}
                  onViewedChange={(next) => setViewed(pageFile, next)}
                />
              </span>
              <Button
                type="button"
                variant="ghost"
                size="bar"
                aria-label="Next file"
                disabled={pageIndex >= files.length - 1}
                onClick={() => jumpTo(files[pageIndex + 1]!)}>
                <ChevronRight className="size-[20px]" aria-hidden />
              </Button>
            </div>
          </div>
        )}
      </Dialog>
      <Dialog
        open={commitsOpen}
        onClose={() => setCommitsOpen(false)}
        fullScreen
        page
        title={<DialogPageTitle title="Commits" />}>
        <div className="mx-auto flex max-w-[840px] flex-col gap-[16px] p-[16px] max-sm:p-[12px]">
          {groups.filter(hasCommits).map((group) => (
            <section key={group.key} className="flex flex-col gap-[6px]">
              {framed ? (
                <h3 className="flex items-center gap-[6px] text-[12.5px] font-medium">
                  <GroupTitle group={group} compact={false} />
                </h3>
              ) : null}
              <GroupCommits
                group={group}
                reloadKey={commitsReadTick}
                commitFolds={commitFolds}
              />
            </section>
          ))}
        </div>
      </Dialog>
    </Dialog>
  );
}

/** Cards of each group drawn with the screen itself, ahead of what the scroll brings near. */
const DRAWN_AT_ONCE = 4;

/** One file of the feed: room for its card until it comes near the view, then the card, its text read once it is open. */
const FeedFile = memo(function FeedFile({
  file,
  open,
  page,
  atOnce,
  onOpenChange,
  onViewedChange,
  cardRef,
  ...card
}: {
  file: ReviewFile;
  open: boolean;
  page: boolean;
  atOnce: boolean;
  onOpenChange: (file: ReviewFile, open: boolean) => void;
  onViewedChange: (file: ReviewFile, viewed: boolean) => void;
  cardRef?: React.Ref<ReviewFileCardHandle>;
} & Pick<
  Parameters<typeof ReviewFileCard>[0],
  | 'place'
  | 'comments'
  | 'filesUnread'
  | 'review'
  | 'commentable'
  | 'readFileLines'
  | 'viewed'
  | 'changedSinceViewed'
>): React.JSX.Element {
  const { ref, near } = useNear(atOnce);
  const { change, stale, error, retry } = useChangeText(
    file,
    near && (open || page),
  );
  return (
    <div
      ref={ref}
      data-review-key={file.key}
      style={near ? undefined : { height: cardHeightOf(file.change, open) }}>
      {near ? (
        <ReviewFileCard
          {...card}
          folder={file.folder}
          pullRequest={file.pullRequest}
          host={file.host}
          change={change}
          stale={stale}
          unread={error === null ? null : { error, retry }}
          open={open}
          onToggleOpen={(next) => onOpenChange(file, next)}
          onViewedChange={(next) => onViewedChange(file, next)}
          page={page}
          ref={cardRef}
        />
      ) : null}
    </div>
  );
});

/** Where a changed file lies and what happened to it, on a phone's one line. */
function FilePlace({ change }: { change: GitChange }): React.JSX.Element {
  const { folder } = pathParts(change.path);
  const words = changeWords(change);
  return (
    <>
      {folder === '' ? null : (
        <>
          <MiddleCutText text={folder} />
          <span aria-hidden="true">·</span>
        </>
      )}
      {words === null ? null : (
        <>
          <span
            className={cn('truncate', change.oldPath === null && 'shrink-0')}>
            {words}
          </span>
          <span aria-hidden="true">·</span>
        </>
      )}
    </>
  );
}

/** The changed files as a phone's page of rows, under a heading each when they come from several places. */
function PhoneFiles({
  filter,
  groups,
  framed,
  pullRequests,
  findable,
  marksOf,
  groupOpen,
  onFold,
  jumpTo,
  note,
}: {
  filter: LiveValue<string>;
  groups: readonly ReviewGroup[];
  framed: boolean;
  pullRequests: boolean;
  findable: boolean;
  marksOf: (file: ReviewFile) => FileMarks;
  groupOpen: (group: ReviewGroup) => boolean;
  onFold: (id: string, open: boolean) => void;
  jumpTo: (file: ReviewFile) => void;
  note: (group: ReviewGroup) => ReactNode;
}): React.JSX.Element {
  const typed = useLiveValueFact(filter, (value) => value.trim().toLowerCase());
  const needle = findable ? typed : '';
  return (
    <nav aria-label="Changed files" className="flex flex-col">
      {findable ? (
        <div className="px-[16px] py-[10px]">
          <SearchField
            query={filter}
            placeholder="Find a file"
            label="Find a file"
          />
        </div>
      ) : null}
      {groups.map((group) => {
        const shown = group.files.filter((file) =>
          file.change.path.toLowerCase().includes(needle),
        );
        if (needle !== '' && shown.length === 0) {
          return null;
        }
        const opened = needle !== '' || !framed || groupOpen(group);
        return (
          <section
            key={group.key}
            data-slot="review-group"
            data-group={group.key}
            className="flex flex-col border-b border-border last:border-b-0">
            {framed ? (
              <GroupHeading
                group={group}
                open={group.files.length === 0 && !group.merged ? null : opened}
                pullRequests={pullRequests}
                divided={false}
                onToggle={() => onFold(group.key, !opened)}
              />
            ) : null}
            {opened
              ? shown.map((file) => (
                  <PhoneFileRow
                    key={file.key}
                    file={file}
                    marks={marksOf(file)}
                    onOpen={() => jumpTo(file)}
                  />
                ))
              : null}
            {opened || !group.merged ? (
              <div className="flex flex-col gap-[8px] px-[16px] pb-[12px] empty:hidden">
                {note(group)}
              </div>
            ) : null}
          </section>
        );
      })}
    </nav>
  );
}

function PhoneFileRow({
  file,
  marks,
  onOpen,
}: {
  file: ReviewFile;
  marks: FileMarks;
  onOpen: () => void;
}): React.JSX.Element {
  const { ref, near } = useNear();
  const { name, folder } = pathParts(file.change.path);
  if (!near) {
    return <div ref={ref} className="h-[60px]" />;
  }
  const comments =
    marks.drafts + marks.sent === 0 ? null : commentsPhrase(marks);
  return (
    <button
      type="button"
      data-slot="review-file-row"
      className="flex min-h-[60px] w-full cursor-pointer items-start gap-[12px] px-[16px] py-[10px] text-left focus-outline-inset is-active:bg-accent"
      onClick={onOpen}>
      <span className="flex h-[22px] w-[16px] shrink-0 items-center justify-center">
        <FileLead status={file.change.status} viewed={marks.viewed} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-[8px] text-[16px] leading-[22px] text-foreground">
          <span className="min-w-0 flex-1">
            <MiddleCutText text={name} />
          </span>
          <DiffFigures
            added={file.change.added}
            removed={file.change.removed}
            className="text-[13px]"
          />
        </span>
        <span className="flex min-w-0 items-center gap-[6px] text-[13px] leading-[20px] text-muted-foreground">
          {folder === '' ? null : <MiddleCutText text={folder} />}
          {comments === null ? null : (
            <span className="shrink-0">
              {folder === '' ? comments : `· ${comments}`}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

/** A file's tick once viewed, else its kind; both name the kind to a screen reader. */
function FileLead({
  status,
  viewed,
}: {
  status: GitChange['status'];
  viewed: boolean;
}): React.JSX.Element {
  const meta = STATUS_META[status];
  return viewed ? (
    <span
      data-slot="tree-viewed"
      role="img"
      aria-label={`Viewed · ${meta.label}`}
      title={`Viewed · ${meta.label}`}
      className={cn('flex', viewedTickTone(status))}>
      <Check className="size-[14px]" aria-hidden />
    </span>
  ) : (
    <span
      data-slot="tree-file-kind"
      role="img"
      aria-label={meta.label}
      title={meta.label}
      className={cn('text-[10px] leading-none', meta.className)}>
      ●
    </span>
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
  const runId = useContext(ReviewThreadContext);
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
  if (runId === null || baseSha === null || reading.folder === '') {
    return null;
  }
  return (
    <CommitsFold
      source={{
        kind: 'folder',
        runId,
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
          ? 'This chat’s folder'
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
      return `${lead}Changed since the chat started`;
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
  const foldable = group.files.length > 0 || group.merged;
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
          {fileCountText(figures.files, {
            approximate: isApproximate(root),
          })}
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
        'relative flex flex-col gap-[2px] bg-card px-3 py-2',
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
              className="w-full cursor-pointer rounded-md text-left focus-outline max-sm:after:absolute max-sm:after:inset-0"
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
            className="relative flex size-[24px] shrink-0 items-center justify-center rounded-md text-muted-foreground focus-outline is-hover:bg-accent max-sm:after:absolute max-sm:after:-top-[8px] max-sm:after:left-1/2 max-sm:after:size-touch max-sm:after:-translate-x-1/2">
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
  places,
  left,
  threadName,
  placeOf,
  note,
  checking,
  unchecked,
  onClose,
  onSend,
}: {
  drafts: readonly ReviewComment[];
  /** Where their lines stand now, once that is known. */
  places: ReadonlyMap<string, LinePlace>;
  left: number;
  /** The thread the review reaches, when the screen opened away from it. */
  threadName: string | null;
  placeOf: (draft: ReviewComment) => string | null;
  note: LiveValue<string>;
  /** The comments are being checked against their files. */
  checking: boolean;
  /** How many of them could not be. */
  unchecked: number;
  onClose: () => void;
  onSend: (anyway: boolean) => void;
}): React.JSX.Element {
  const send = (): void => {
    if (!checking) {
      onSend(false);
    }
  };
  const noted = useLiveValueFact(note, (value) => value.trim() !== '');
  return (
    <section
      id="finish-review"
      aria-label="Finish your review"
      data-slot="finish-review"
      {...holdsWords(noted, { kept: true })}
      className="flex max-h-[60%] shrink-0 flex-col gap-3 overflow-y-auto border-b border-border bg-card px-5 py-3"
      onKeyDown={reviewFieldKeys(send, onClose)}>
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
        {drafts.map((draft) => {
          const place = places.get(draft.id);
          const { side, startLine, endLine } = commentAt(draft, place);
          return (
            <li
              key={draft.id}
              className="rounded-md border border-border px-3 py-2 text-sm">
              <p className="font-mono text-xs break-all text-muted-foreground">
                {[
                  `#${draft.number}`,
                  placeOf(draft),
                  draft.path,
                  reviewLineLabel(side, startLine, endLine),
                  place?.standing === 'outdated' ? 'Outdated' : null,
                ]
                  .filter((part) => part !== null)
                  .join(' · ')}
              </p>
              <p className="break-words whitespace-pre-wrap">{draft.body}</p>
            </li>
          );
        })}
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
      {unchecked === 0 ? null : (
        <p role="alert" className="text-sm text-warning">
          {unchecked === 1
            ? 'One comment could not be checked against its file as it is now, so its lines may have moved.'
            : `${unchecked} comments could not be checked against their files as they are now, so their lines may have moved.`}
        </p>
      )}
      <div
        data-keyboard-actions=""
        className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {unchecked === 0 ? null : (
          <Button
            type="button"
            variant="secondary"
            disabled={checking}
            onClick={() => onSend(true)}>
            Send anyway
          </Button>
        )}
        <Button type="button" busy={checking} onClick={send}>
          {unchecked === 0 ? <>Send review</> : 'Check again'}
        </Button>
      </div>
    </section>
  );
}

function ChangedFilesNav({
  filter,
  groups,
  openComments,
  resolved,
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
  openComments: number;
  resolved: number;
  marksOf: (file: ReviewFile) => FileMarks;
  viewedOf: (file: ReviewFile) => boolean;
  selected: string | null;
  groupOpen: (group: ReviewGroup) => boolean;
  dirOpen: (group: string, path: string) => boolean;
  onFold: (id: string, open: boolean) => void;
  jumpTo: (file: ReviewFile) => void;
  onGroup: (key: string) => void;
}): React.JSX.Element {
  return (
    <nav aria-label="Changed files" className="flex min-w-0 flex-col gap-2">
      <SearchField
        query={filter}
        className="shrink-0"
        placeholder="Find a file"
        label="Find a file"
      />
      {openComments + resolved === 0 ? null : (
        <p
          data-slot="review-nav-summary"
          className="pl-1 text-[12px] text-muted-foreground tabular-nums">
          {`Comments: ${openComments} open · ${resolved} resolved`}
        </p>
      )}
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
  const byKey = useMemo(
    () =>
      new Map(
        groups.flatMap((group) => group.files.map((file) => [file.key, file])),
      ),
    [groups],
  );
  const selectedFile = selected === null ? undefined : byKey.get(selected);
  const trees = useMemo(
    () =>
      groups.map((group) => {
        const shown = group.files.filter(
          (file) =>
            needle === '' || file.change.path.toLowerCase().includes(needle),
        );
        return {
          group,
          shown,
          fileOf: new Map(shown.map((file) => [file.change, file])),
          nodes: buildChangesTree(shown.map((file) => file.change)),
        };
      }),
    [groups, needle],
  );
  const entries: {
    row: Omit<TreeListRow, 'content'>;
    marks: FileMarks;
    draw: (slot: ReactNode) => ReactNode;
  }[] = [];
  const anyPullRequest = groups.some(
    (group) => group.root.kind === 'pull-request',
  );
  const named = groups.length > 1;
  for (const { group, shown, fileOf, nodes: tree } of trees) {
    if (needle !== '' && shown.length === 0) {
      continue;
    }
    const opened = needle !== '' || groupOpen(group);
    const depth = named ? 1 : 0;
    const holdsSelected = (path: string | null): boolean =>
      selectedFile !== undefined &&
      fileOf.get(selectedFile.change) === selectedFile &&
      (path === null || selectedFile.change.path.startsWith(`${path}/`));
    const marks = marksByFolder(group.files, marksOf);
    if (named) {
      const figures = rootFiguresOf(group.root).summary;
      entries.push({
        row: {
          id: group.key,
          depth: 0,
          parentId: null,
          open: group.files.length === 0 && !group.merged ? null : opened,
          heading: true,
          selected: !opened && holdsSelected(null),
          title: groupSource(group, anyPullRequest),
        },
        marks: marks.get('') ?? NO_MARKS,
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
            marks: marks.get(node.path) ?? NO_MARKS,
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
        const file = fileOf.get(node.change);
        if (file === undefined) {
          continue;
        }
        entries.push({
          row: {
            id: file.key,
            depth: level,
            parentId,
            open: null,
            selected: file.key === selected,
            dimmed: viewedOf(file),
            title: file.change.path,
            lead: (
              <FileLead status={file.change.status} viewed={viewedOf(file)} />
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
                    className={cn(
                      'text-[11px]',
                      // Green on the selected ground reads at 3.8:1.
                      file.key === selected && '[&>span]:text-foreground',
                    )}
                  />
                }
              />
            </>
          ),
        });
      }
    };
    walk(tree, depth, named ? group.key : null);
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
