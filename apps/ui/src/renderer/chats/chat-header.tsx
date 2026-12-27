import {
  AlignLeft,
  Archive,
  ArchiveRestore,
  ChevronLeft,
  Circle,
  Cpu,
  Download,
  Ellipsis,
  FileDiff,
  Flag,
  GitPullRequest,
  Globe,
  History,
  Info,
  Lightbulb,
  type LucideIcon,
  NotebookPen,
  PanelLeft,
  PanelRight,
  Pencil,
  ScanSearch,
  Search,
  ShieldQuestion,
  Terminal,
  Undo2,
  Wrench,
} from 'lucide-react';
import * as React from 'react';

import { primaryKeys } from '../../shared/shortcuts';
import { ConfirmDialog } from '../components/confirm-dialog';
import {
  DECIDING_SHORT_TEXT,
  DECIDING_TEXT,
} from '../components/thread-labels';
import { Button } from '../components/ui/button';
import { Menu, type MenuGroup, type MenuItem } from '../components/ui/menu';
import { Spinner } from '../components/ui/spinner';
import { Tag } from '../components/ui/tag';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { ON_YOUR_MAC } from '../remote/on-your-mac';
import { isRemoteRuntime } from '../remote/remote-session';
import {
  type ChatPlace,
  chatPlaceItems,
  runChatPlaceItem,
} from './chat-place-menu';
import {
  ComposerPanel,
  menuGroupsToSections,
  type PanelSection,
} from './composer-panel';
import { ProofGlyph } from './goal-marks';
import { type ProofCount, proofHeadline } from './goal-state';
import { formatAgo, formatRelativeTime } from './relative-time';
import {
  isWorkingFilterStatus,
  type RowAwaiting,
  RUN_STATUS_META,
  type RunStatusKind,
  STATUS_GROUND,
  threadStatusPhrase,
  threadStatusShortPhrase,
  type ThreadWaits,
} from './run-status';
import type { SystemChatSource } from './system-chat';
import type { SystemChatAction } from './system-chat-actions';
import { AWAITING_REPLY_TEXT, threadStateOf } from './thread-state';
import { unsentCommentsPhrase } from './use-review-comments';
import type { ThreadAnalysisMark } from './use-thread-analysis';
import { LESSONS_BUTTON, type ThreadLessonsMark } from './use-thread-lessons';

const NO_WAITS: ThreadWaits = {};
const NO_SYSTEM_ACTIONS: readonly SystemChatAction[] = [];

/**
 * The status pill's reading — one word, one glyph, one ground, from the
 * display status and what the run waits on. Its words are the sp-header-states
 * wording; a state the reference does not draw keeps its own vocabulary.
 */
interface PillReading {
  label: string;
  /** The word below sm, where the pill is narrow; the full label shows from sm up. */
  shortLabel?: string;
  icon: LucideIcon;
  glyphClass: string;
  spin: boolean;
  /** The ground the pill sits on; quiet states draw none. */
  ground: string | null;
  /** A settled state states when it last spoke. */
  settled: boolean;
}

/** A decision the thread waits on the user for: alone while nothing it started runs, beside its live state while something does. */
const DECIDING_PILL: PillReading = {
  label: DECIDING_TEXT,
  shortLabel: DECIDING_SHORT_TEXT,
  icon: Flag,
  glyphClass: 'text-attention',
  spin: false,
  ground: STATUS_GROUND['needs-input'] ?? null,
  settled: true,
};

/** The same decision drawn beside a live state, which keeps the time. */
const DECIDING_BESIDE_PILL: PillReading = { ...DECIDING_PILL, settled: false };

/** Whether a flag stands beside the live state the pill keeps drawing. */
function flagBesideOf(
  status: RunStatusKind,
  deciding: boolean,
  archived: boolean,
): boolean {
  return deciding && !archived && isWorkingFilterStatus(status);
}

export function pillReadingOf({
  status,
  awaiting,
  archived,
  deciding,
  awaitingReply,
  waits,
  activity,
}: {
  status: RunStatusKind;
  awaiting: RowAwaiting | null;
  archived: boolean;
  deciding: boolean;
  awaitingReply: boolean;
  waits: ThreadWaits;
  activity: string | null;
}): PillReading {
  if (archived) {
    return {
      label: 'Archived',
      icon: Archive,
      glyphClass: 'text-hint',
      spin: false,
      ground: null,
      settled: false,
    };
  }
  if (deciding && status !== 'needs-input' && !isWorkingFilterStatus(status)) {
    return DECIDING_PILL;
  }
  if (threadStateOf({ status, awaitingReply }).kind === 'awaiting-reply') {
    return {
      label: AWAITING_REPLY_TEXT,
      icon: Circle,
      glyphClass: 'text-hint',
      spin: false,
      ground: null,
      settled: true,
    };
  }
  const label = threadStatusPhrase({ ...waits, status, awaiting, activity });
  const meta = RUN_STATUS_META[status];
  return {
    label,
    icon: meta.icon,
    glyphClass: meta.className,
    spin: meta.spin,
    ground: STATUS_GROUND[status] ?? null,
    settled:
      status === 'completed' ||
      status === 'cancelled' ||
      status === 'monitor-stopped',
  };
}

/** The pill's glyph: the spinner while the state works, else its icon. */
function PillGlyph({ reading }: { reading: PillReading }): React.JSX.Element {
  const className = cn('size-[12px] shrink-0', reading.glyphClass);
  if (reading.spin) {
    return <Spinner className={className} />;
  }
  return <reading.icon aria-hidden="true" className={className} />;
}

/**
 * The state as the header says it: one glyph and one word, the word in ink on
 * the soft ground of a state that asks for something, muted without one.
 */
function ThreadStatusPill({
  reading,
  lastActivityAt,
  slot = 'thread-status',
}: {
  reading: PillReading;
  lastActivityAt: string;
  slot?: string;
}): React.JSX.Element {
  const time = reading.settled ? formatRelativeTime(lastActivityAt) : null;
  return (
    <span
      data-slot={slot}
      aria-label={reading.shortLabel === undefined ? undefined : reading.label}
      title={time === null ? reading.label : `${reading.label} · ${time}`}
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-[6px] whitespace-nowrap text-[12px] font-medium',
        reading.ground === null
          ? 'font-normal text-muted-foreground'
          : cn('rounded-[11px] px-[9px] text-foreground', reading.ground),
      )}>
      <PillGlyph reading={reading} />
      {reading.shortLabel === undefined ? (
        reading.label
      ) : (
        <>
          <span className="hidden @max-[480px]:inline">
            {reading.shortLabel}
          </span>
          <span className="@max-[480px]:hidden">{reading.label}</span>
        </>
      )}
      {time === null ? null : (
        <span className="text-muted-foreground @max-[480px]:hidden">
          · {time}
        </span>
      )}
    </span>
  );
}

/** A 28px icon button, muted; a toggle's pressed state takes the chips tone. */
function HeaderIconButton({
  icon,
  label,
  pressed,
  onPress,
  slot,
}: {
  icon: LucideIcon;
  label: string;
  pressed?: boolean;
  onPress: () => void;
  slot?: string;
}): React.JSX.Element {
  const Icon = icon;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      data-slot={slot}
      onClick={onPress}
      className={cn(
        'size-[28px] rounded-md',
        PHONE_TOUCH_REACH_CLASS,
        pressed === true && 'bg-accent text-foreground',
      )}>
      <Icon aria-hidden="true" className="size-[16px]" />
    </Button>
  );
}

export interface FixPullRequestsControl {
  on: boolean;
  disabled: boolean;
  toggle: () => void;
}

const FIX_PULL_REQUESTS = 'fix-pull-requests';

/** One row of the ⋯ menu; without `run` it is not drawn. */
interface HeaderAction {
  value: string;
  label: string;
  icon: LucideIcon;
  run: (() => void) | undefined;
  shortcut?: string;
  hint?: string;
  disabled?: boolean;
  title?: string;
  checked?: boolean;
}

function menuItemOf(action: HeaderAction): MenuItem {
  const { icon: Icon, run: _run, ...item } = action;
  return {
    ...item,
    icon: <Icon aria-hidden="true" className="size-[14px]" />,
  };
}

/** The phone menu's Changes value: the changed files, then the comments not sent. */
function changesValue(
  changesCount: number | null,
  floor: boolean,
  unsentComments: number,
  reviewWaiting: boolean,
): string | null {
  const parts = [
    changesCount === null
      ? null
      : `${changesCount}${floor ? '+' : ''} ${changesCount === 1 ? 'file' : 'files'}`,
    reviewWaiting
      ? 'review waiting'
      : unsentComments > 0
        ? unsentCommentsPhrase(unsentComments)
        : null,
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(' · ');
}

/**
 * The open chat's header: its title, its state, the goals proven, the Details
 * button and one ⋯ menu with everything else. On a phone it is a back chevron,
 * the title on a line of its own, the state under it with what waits on the
 * user, and the same menu as a sheet, which there also reaches the Details, the
 * changes and what the chat's row in the list offers.
 */
export function ChatHeader({
  label,
  wherePicker = null,
  waiting = null,
  status,
  awaiting = null,
  lastActivityAt,
  systemKind = null,
  systemSource = null,
  systemActions = NO_SYSTEM_ACTIONS,
  actions = null,
  workingAgents = 0,
  pullRequestCount = 0,
  onOpenPullRequests,
  changesCount = null,
  changesTruncated = false,
  unsentComments = 0,
  reviewWaiting = false,
  onOpenChanges,
  browserOpen = false,
  onToggleBrowser,
  terminalOpen = false,
  onToggleTerminal,
  detailsOpen = false,
  onToggleDetails,
  waits = NO_WAITS,
  activity = null,
  archived = false,
  deciding = false,
  awaitingReply = false,
  onUnarchive,
  onSearch,
  onTimeline,
  timelineSummary = null,
  onTimeAndCost,
  onProcesses,
  onNotes,
  notesCount = null,
  onExport,
  onAnalyze,
  analysisMark = 'none',
  onReflect,
  lessonsMark = 'unknown',
  onRename,
  onArchive,
  fixPullRequests = null,
  place = null,
  proof = null,
  onOpenGoals,
  onBack,
  onShowList,
}: {
  label: string;
  /** A surface's own control beside the state: the manager's and a project chat's project. */
  wherePicker?: React.ReactNode;
  /** A system chat's kind as the list names it ("Analysis"); null on every other chat. */
  systemKind?: string | null;
  /** What a system chat is about and how to open it; null on every other chat. */
  systemSource?: SystemChatSource | null;
  /** A system chat's own actions: the first is the header's one text button where there is no source to open, the rest rows of ⋯. */
  systemActions?: readonly SystemChatAction[];
  /** A hosted surface's own controls at the row's end. */
  actions?: React.ReactNode;
  /** The DISPLAY status — wider than `RunStatus` because `needs-input` is derived. */
  status: RunStatusKind;
  /** What a `needs-input` thread waits on the user for. */
  awaiting?: RowAwaiting | null;
  lastActivityAt: string;
  /** How many of the chat's agents work now, the phone menu's Details value. */
  workingAgents?: number;
  pullRequestCount?: number;
  onOpenPullRequests?: () => void;
  /** The changed files; null shows none. */
  changesCount?: number | null;
  changesTruncated?: boolean;
  /** Review comments not sent to the agent yet, added to the Changes value. */
  unsentComments?: number;
  /** The review was sent and waits for the turn to end. */
  reviewWaiting?: boolean;
  onOpenChanges?: () => void;
  browserOpen?: boolean;
  onToggleBrowser?: () => void;
  terminalOpen?: boolean;
  onToggleTerminal?: () => void;
  detailsOpen?: boolean;
  onToggleDetails?: () => void;
  /** What this run waits on, off its row (`threadWaitsOf`). */
  waits?: ThreadWaits;
  /** The daemon's activity phrase for the run, which names a wait on sub-agents. */
  activity?: string | null;
  archived?: boolean;
  /** A decision waits on the user: the state alone once nothing runs, a flag beside the live state while something does. */
  deciding?: boolean;
  /** The manager waits on this thread's reply, as its command center card says. */
  awaitingReply?: boolean;
  onUnarchive?: () => void;
  onSearch?: () => void;
  onTimeline?: () => void;
  /** How far the goals are, e.g. "5 of 8 goals". */
  timelineSummary?: string | null;
  onTimeAndCost?: () => void;
  onProcesses?: () => void;
  onNotes?: () => void;
  /** The team notes' figure (`teamNoteCount`). */
  notesCount?: string | null;
  onExport?: () => void;
  onAnalyze?: () => void;
  /** What the chat's analysis stands at: the Analyze row opens it once it exists. */
  analysisMark?: ThreadAnalysisMark;
  onReflect?: () => void;
  /** Whether there is anything to save lessons from, or a reflection is working. */
  lessonsMark?: ThreadLessonsMark;
  onRename?: () => void;
  onArchive?: () => void;
  /** Null on a chat with no pull request to follow. */
  fixPullRequests?: FixPullRequestsControl | null;
  /** Phone: where the chat stands in the list, for the rows its row there offers. */
  place?: ChatPlace | null;
  /** How many goals are proven, in a chat whose goals carry checks. */
  proof?: ProofCount | null;
  onOpenGoals?: () => void;
  onBack?: () => void;
  /** Phone: how many chats wait on the user (`WaitingStatus` compact). */
  waiting?: React.ReactNode;
  /** The chat list's toggle, shown while the list is collapsed. */
  onShowList?: () => void;
}): React.JSX.Element {
  const phone = useNarrowViewport();
  const pill = pillReadingOf({
    status,
    awaiting,
    archived,
    deciding,
    awaitingReply,
    waits,
    activity,
  });
  const flagBeside = flagBesideOf(status, deciding, archived);
  const menuTrigger = React.useRef<HTMLButtonElement | null>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [confirming, setConfirming] = React.useState<SystemChatAction | null>(
    null,
  );
  const pickSystemAction = (action: SystemChatAction): void => {
    if (action.confirm === undefined) {
      action.run();
    } else {
      setConfirming(action);
    }
  };
  const textAction =
    phone || systemSource !== null ? null : (systemActions[0] ?? null);
  const menuSystemActions: HeaderAction[] = [
    ...(phone && systemSource !== null
      ? [
          {
            value: 'system-source',
            label: systemSource.action,
            icon: Undo2,
            run: systemSource.onOpen,
          },
        ]
      : []),
    ...systemActions
      .filter((action) => action !== textAction)
      .map((action) => ({
        value: `system:${action.label}`,
        label: action.label,
        icon: action.icon,
        title: action.title,
        run: () => pickSystemAction(action),
      })),
  ];
  const surface = systemKind === null && !archived;
  const onMac = surface && isRemoteRuntime();
  const macOnly = { disabled: true, hint: ON_YOUR_MAC, run: () => undefined };
  const lessons = LESSONS_BUTTON[lessonsMark];
  const phoneRows: HeaderAction[] = [
    {
      value: 'details',
      label: 'Details',
      icon: Info,
      run: onToggleDetails,
      hint: workingAgents > 0 ? `${workingAgents} working` : undefined,
    },
    {
      value: 'changes',
      label: 'Changes',
      icon: FileDiff,
      run: onOpenChanges,
      hint:
        changesValue(
          changesCount,
          changesTruncated,
          unsentComments,
          reviewWaiting,
        ) ?? undefined,
    },
    {
      value: 'pull-requests',
      label: 'Pull requests',
      icon: GitPullRequest,
      run: pullRequestCount > 0 ? onOpenPullRequests : undefined,
      hint: String(pullRequestCount),
    },
  ];
  const actionGroups: HeaderAction[][] = [
    menuSystemActions,
    phone ? phoneRows : [],
    [
      {
        value: 'search',
        label: 'Search in this chat',
        icon: Search,
        run: onSearch,
        shortcut: phone ? undefined : primaryKeys('find-in-thread'),
      },
      {
        value: 'rename',
        label: 'Rename',
        icon: Pencil,
        run: onRename,
        shortcut: phone ? undefined : primaryKeys('rename-thread'),
      },
    ],
    surface
      ? [
          {
            value: 'browser',
            label: 'Browser',
            icon: Globe,
            run: onToggleBrowser,
            checked: browserOpen,
            shortcut: phone ? undefined : primaryKeys('browser'),
            ...(onMac ? macOnly : {}),
          },
          {
            value: 'terminal',
            label: 'Terminal',
            icon: Terminal,
            run: onToggleTerminal,
            checked: terminalOpen,
            shortcut: phone ? undefined : primaryKeys('terminal'),
            ...(onMac ? macOnly : {}),
          },
        ]
      : [],
    [
      {
        value: FIX_PULL_REQUESTS,
        label: 'Fix pull requests',
        icon: Wrench,
        run: fixPullRequests?.toggle,
        checked: fixPullRequests?.on,
        disabled: fixPullRequests?.disabled,
      },
      {
        value: 'analyze',
        label: analysisMark === 'none' ? 'Analyze chat…' : 'Open the analysis',
        icon: ScanSearch,
        run: onAnalyze,
        hint:
          analysisMark === 'working'
            ? 'working'
            : analysisMark === 'waiting'
              ? 'waiting on you'
              : undefined,
      },
      {
        value: 'reflect',
        label: lessons.label,
        icon: Lightbulb,
        run: onReflect,
        disabled: lessons.disabled,
        title: lessons.title,
      },
      {
        value: 'export',
        label: 'Export to a file',
        icon: Download,
        run: onExport,
      },
    ],
    [
      {
        value: 'timeline',
        label: 'Timeline',
        icon: History,
        run: onTimeline,
        hint: timelineSummary ?? undefined,
      },
      {
        value: 'time-and-cost',
        label: 'Time and cost',
        icon: AlignLeft,
        run: onTimeAndCost,
      },
      { value: 'processes', label: 'Processes', icon: Cpu, run: onProcesses },
      {
        value: 'notes',
        label: 'Notes',
        icon: NotebookPen,
        run: onNotes,
        hint: notesCount ?? undefined,
      },
    ],
  ];
  const drawn = (group: readonly HeaderAction[]): MenuGroup => ({
    items: group.filter((action) => action.run !== undefined).map(menuItemOf),
  });
  const archive: HeaderAction = {
    value: 'archive',
    label: 'Archive',
    icon: Archive,
    run: onArchive,
  };
  const groups: MenuGroup[] = [
    ...actionGroups.map(drawn),
    { items: phone && place !== null ? chatPlaceItems(place) : [] },
    drawn([archive]),
  ].filter((group) => group.items.length > 0);
  const pick = (value: string): void => {
    if (value !== FIX_PULL_REQUESTS || !phone) {
      setMenuOpen(false);
    }
    const action = [...actionGroups.flat(), archive].find(
      (candidate) => candidate.value === value,
    );
    if (action !== undefined) {
      action.run?.();
    } else if (place !== null) {
      runChatPlaceItem(place, value);
    }
  };

  const menuButton =
    groups.length === 0 ? null : (
      <span className="relative inline-flex shrink-0">
        <Button
          ref={menuTrigger}
          type="button"
          variant="ghost"
          size="icon"
          title="More actions"
          aria-label="More actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          data-slot="chat-header-menu"
          onClick={() => setMenuOpen(true)}
          className={cn('size-[28px] rounded-md', PHONE_TOUCH_REACH_CLASS)}>
          <Ellipsis
            aria-hidden="true"
            className="size-[16px] max-sm:size-[20px]"
          />
        </Button>
        {phone ? (
          <ComposerPanel
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            triggerRef={menuTrigger}
            label={label}
            panes={[{ width: 240, sections: phoneSections(groups, pick) }]}
          />
        ) : (
          <Menu
            open={menuOpen}
            whole
            groups={groups}
            align="end"
            side="bottom"
            triggerRef={menuTrigger}
            onSelect={pick}
            onClose={() => setMenuOpen(false)}
          />
        )}
      </span>
    );
  const confirm = (
    <ConfirmDialog
      open={confirming?.confirm !== undefined}
      title={confirming?.confirm?.title ?? ''}
      confirmLabel={confirming?.confirm?.confirmLabel ?? ''}
      busyLabel={confirming?.confirm?.busyLabel ?? ''}
      onCancel={() => setConfirming(null)}
      onConfirm={() => {
        const action = confirming;
        setConfirming(null);
        action?.run();
      }}>
      {confirming?.confirm?.body}
    </ConfirmDialog>
  );

  if (phone) {
    return (
      <header
        data-slot="chat-header"
        className="flex h-[56px] shrink-0 items-center gap-[12px] border-b border-border px-[12px]">
        {onBack === undefined ? null : (
          <HeaderIconButton
            icon={ChevronLeft}
            label="Back to chats"
            slot="chat-back"
            onPress={onBack}
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="min-w-0 truncate text-[16px]/[22px] font-semibold text-foreground">
            {label}
          </h2>
          <div className="flex h-[20px] min-w-0 items-center gap-[6px] text-[13px]/[20px] text-muted-foreground">
            <PhoneStatusLine
              pill={pill}
              standing={{ ...waits, status, awaiting, activity }}
              flagBeside={flagBeside}
              proof={proof}
              lastActivityAt={lastActivityAt}
            />
            {wherePicker === null ? null : (
              <>
                <span aria-hidden="true">·</span>
                {wherePicker}
              </>
            )}
            {waiting === null ? null : (
              <span className="ml-auto flex shrink-0">{waiting}</span>
            )}
          </div>
        </div>
        {archived && onUnarchive !== undefined ? (
          <HeaderIconButton
            icon={ArchiveRestore}
            label="Unarchive"
            onPress={onUnarchive}
          />
        ) : null}
        {menuButton}
        {confirm}
      </header>
    );
  }

  return (
    <header
      data-slot="chat-header"
      className="@container flex h-[46px] shrink-0 items-center gap-[10px] border-b border-border pr-[12px] pl-[20px]">
      {onShowList === undefined ? null : (
        <HeaderIconButton
          icon={PanelLeft}
          label="Show chats"
          onPress={onShowList}
        />
      )}
      <div
        data-slot="chat-header-lead"
        className="flex min-w-0 flex-1 items-center gap-[10px]">
        {systemKind === null ? null : (
          <Tag
            variant="neutral"
            data-slot="system-chat-kind"
            className="shrink-0 @max-[560px]:hidden">
            System · {systemKind}
          </Tag>
        )}
        <h2
          title={label}
          className="min-w-0 truncate text-[14px] font-semibold text-foreground">
          {label}
        </h2>
        <ThreadStatusPill reading={pill} lastActivityAt={lastActivityAt} />
        {flagBeside ? (
          <ThreadStatusPill
            reading={DECIDING_BESIDE_PILL}
            lastActivityAt={lastActivityAt}
            slot="thread-flag"
          />
        ) : null}
        {proof === null ? null : (
          <button
            type="button"
            data-slot="chat-header-proof"
            title={proofHeadline(proof)}
            aria-label={proofHeadline(proof)}
            onClick={onOpenGoals}
            className="flex h-[24px] shrink-0 cursor-pointer items-center gap-[5px] rounded-md px-[4px] text-[12px] whitespace-nowrap text-muted-foreground transition-colors duration-fast focus-outline is-hover:bg-accent">
            <ProofGlyph state={proof.state} />
            <b className="font-semibold text-foreground tabular-nums">
              {proof.proven}/{proof.counted}
            </b>
            <span className="@max-[640px]:hidden">proven</span>
          </button>
        )}
      </div>
      <div
        data-slot="chat-header-aside"
        className="flex shrink-0 items-center gap-[6px]">
        {wherePicker}
        {systemSource !== null ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-slot="system-source-chip"
            title={`Open ${systemSource.label}`}
            aria-label={`${systemSource.prefix}: ${systemSource.label}`}
            onClick={systemSource.onOpen}>
            <Undo2 aria-hidden="true" />
            {systemSource.action}
          </Button>
        ) : textAction === null ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-slot="system-chat-action"
            title={textAction.title}
            onClick={() => pickSystemAction(textAction)}>
            <textAction.icon aria-hidden="true" className="size-3.5" />
            {textAction.label}
          </Button>
        )}
        {actions}
        {archived && onUnarchive !== undefined ? (
          <Button type="button" variant="secondary" onClick={onUnarchive}>
            <ArchiveRestore aria-hidden="true" />
            Unarchive
          </Button>
        ) : null}
        {onToggleDetails === undefined ? null : (
          <HeaderIconButton
            icon={PanelRight}
            label="Details"
            pressed={detailsOpen}
            onPress={onToggleDetails}
          />
        )}
        {menuButton}
      </div>
      {confirm}
    </header>
  );
}

/** The menu's rows in a phone's sheet, the pull requests' one as a switch that leaves the sheet open. */
function phoneSections(
  groups: MenuGroup[],
  pick: (value: string) => void,
): PanelSection[] {
  return menuGroupsToSections(groups, pick).map((section, at) => ({
    ...section,
    divider: at > 0,
    items: section.items.map(({ checked, ...item }) =>
      item.key === FIX_PULL_REQUESTS
        ? { ...item, switched: checked === true }
        : { ...item, ...(checked === undefined ? {} : { checked }) },
    ),
  }));
}

/** The state on the phone header's second line: what it has no room for goes from the end. */
function PhoneStatusLine({
  pill,
  standing,
  flagBeside,
  proof,
  lastActivityAt,
}: {
  pill: PillReading;
  standing: Parameters<typeof threadStatusPhrase>[0];
  flagBeside: boolean;
  proof: ProofCount | null;
  lastActivityAt: string;
}): React.JSX.Element {
  const saysStanding = pill.label === threadStatusPhrase(standing);
  const word = saysStanding
    ? (threadStatusShortPhrase(standing) ?? pill.label)
    : (pill.shortLabel ?? pill.label);
  const reading: PillReading = {
    ...pill,
    icon:
      saysStanding &&
      standing.status === 'needs-input' &&
      standing.awaiting === 'approval'
        ? ShieldQuestion
        : pill.icon,
  };
  return (
    <div
      data-slot="chat-header-status-line"
      className="flex h-[20px] min-w-0 flex-wrap items-center gap-x-[4px] overflow-hidden">
      <span className="flex h-[20px] max-w-full min-w-0 items-center gap-[4px]">
        <PillGlyph reading={reading} />
        <span
          data-slot="chat-header-status-word"
          title={pill.label}
          className="min-w-0 truncate">
          {flagBeside ? word.replace(/^On (?=\d)/, '') : word}
        </span>
        {flagBeside ? (
          <span
            data-slot="chat-header-flag"
            role="img"
            aria-label={DECIDING_PILL.label}
            title={DECIDING_PILL.label}
            className="flex shrink-0 items-center">
            <Flag
              aria-hidden="true"
              className="size-[12px] shrink-0 text-attention"
            />
          </span>
        ) : null}
      </span>
      {proof === null ? null : (
        <span
          data-slot="chat-header-proof"
          role="img"
          aria-label={proofHeadline(proof)}
          className="flex h-[20px] shrink-0 items-center gap-[4px] whitespace-nowrap tabular-nums">
          ·
          <ProofGlyph state={proof.state} className="size-[12px]" />
          {proof.proven}/{proof.counted}
        </span>
      )}
      {pill.settled ? (
        <span className="h-[20px] shrink-0 whitespace-nowrap">
          · {formatAgo(lastActivityAt)}
        </span>
      ) : null}
    </div>
  );
}
