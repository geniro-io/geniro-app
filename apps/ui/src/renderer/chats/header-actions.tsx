import {
  AlignLeft,
  Archive,
  Cpu,
  Download,
  ExternalLink,
  Globe,
  History,
  Lightbulb,
  type LucideIcon,
  NotebookPen,
  Pencil,
  ScanSearch,
  Search,
  Terminal,
  Undo2,
  Wrench,
} from 'lucide-react';
import * as React from 'react';

import { primaryKeys } from '../../shared/shortcuts';
import { ConfirmDialog } from '../components/confirm-dialog';
import type { MenuGroup, MenuItem } from '../components/ui/menu';
import { ON_YOUR_MAC } from '../remote/on-your-mac';
import { isRemoteRuntime } from '../remote/remote-session';
import {
  type ChatPlace,
  chatPlaceItems,
  runChatPlaceItem,
} from './chat-place-menu';
import { ComposerPanel, menuGroupsToSections } from './composer-panel';
import { DetailsGroup, DetailsRow } from './details-rows';
import type { SystemChatSource } from './system-chat';
import type { SystemChatAction } from './system-chat-actions';
import type { ThreadAnalysisMark } from './use-thread-analysis';
import { LESSONS_BUTTON, type ThreadLessonsMark } from './use-thread-lessons';

const NO_SYSTEM_ACTIONS: readonly SystemChatAction[] = [];

export interface FixPullRequestsControl {
  on: boolean;
  disabled: boolean;
  toggle: () => void;
}

/** What can be done to an open chat: the Mac's ⋯ menu and the foot of a phone's Details draw it. An absent handler withholds its row. */
export interface HeaderActionProps {
  /** A system chat's kind as the list names it ("Analysis"); null on every other chat. */
  systemKind?: string | null;
  /** What a system chat is about and how to open it; null on every other chat. */
  systemSource?: SystemChatSource | null;
  /** A system chat's or the manager's own actions: on the Mac the first that is not `menuOnly` is the header's one text button where there is no source to open. */
  systemActions?: readonly SystemChatAction[];
  archived?: boolean;
  browserOpen?: boolean;
  onToggleBrowser?: () => void;
  terminalOpen?: boolean;
  onToggleTerminal?: () => void;
  /** The agent's page at the vendor whose cloud it works in; null on every other chat. */
  cloudPage?: { site: string; url: string } | null;
  onSearch?: () => void;
  onRename?: () => void;
  onTimeline?: () => void;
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
  onArchive?: () => void;
  /** Null on a chat with no pull request to follow. */
  fixPullRequests?: FixPullRequestsControl | null;
  /** Phone: where the chat stands in the list, for the rows its row there offers. */
  place?: ChatPlace | null;
}

/** One action; without `run` it is not drawn. */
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

/**
 * The actions of an open chat as menu groups. On a phone the pages the Details
 * list above them are left out, and so are the browser and the terminal of a
 * paired one, which open on the Mac only.
 */
export function useHeaderActions(
  {
    systemKind = null,
    systemSource = null,
    systemActions = NO_SYSTEM_ACTIONS,
    archived = false,
    browserOpen = false,
    onToggleBrowser,
    terminalOpen = false,
    onToggleTerminal,
    cloudPage = null,
    onSearch,
    onRename,
    onTimeline,
    onTimeAndCost,
    onProcesses,
    onNotes,
    notesCount = null,
    onExport,
    onAnalyze,
    analysisMark = 'none',
    onReflect,
    lessonsMark = 'unknown',
    onArchive,
    fixPullRequests = null,
    place = null,
  }: HeaderActionProps,
  phone: boolean,
): {
  groups: MenuGroup[];
  pick: (value: string) => void;
  /** The system action the Mac's header draws as a text button. */
  textAction: SystemChatAction | null;
  pickSystemAction: (action: SystemChatAction) => void;
  /** The question a system action asks before it runs. */
  confirm: React.JSX.Element;
} {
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
    phone || systemSource !== null
      ? null
      : (systemActions.find(({ menuOnly }) => menuOnly !== true) ?? null);
  const surface = systemKind === null && !archived;
  const remote = isRemoteRuntime();
  const onMac = {
    disabled: true,
    hint: ON_YOUR_MAC,
    run: phone ? undefined : () => undefined,
  };
  const lessons = LESSONS_BUTTON[lessonsMark];
  const actionGroups: HeaderAction[][] = [
    [
      {
        value: 'system-source',
        label: systemSource?.action ?? '',
        icon: Undo2,
        run: phone ? systemSource?.onOpen : undefined,
      },
      ...systemActions
        .filter((action) => action !== textAction)
        .map((action) => ({
          value: `system:${action.label}`,
          label: action.label,
          icon: action.icon,
          title: action.title,
          run: () => pickSystemAction(action),
        })),
    ],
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
    [
      {
        value: 'cloud-page',
        label: `Open in ${cloudPage?.site ?? ''}`,
        icon: ExternalLink,
        run:
          cloudPage === null
            ? undefined
            : () => window.open(cloudPage.url, '_blank', 'noreferrer'),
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
            ...(remote ? onMac : {}),
          },
          {
            value: 'terminal',
            label: 'Terminal',
            icon: Terminal,
            run: onToggleTerminal,
            checked: terminalOpen,
            shortcut: phone ? undefined : primaryKeys('terminal'),
            ...(remote ? onMac : {}),
          },
        ]
      : [],
    [
      {
        value: 'fix-pull-requests',
        label: 'Fix failed checks and conflicts',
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
        label: 'History',
        icon: History,
        run: phone ? undefined : onTimeline,
      },
      {
        value: 'time-and-cost',
        label: 'Time and cost',
        icon: AlignLeft,
        run: phone ? undefined : onTimeAndCost,
      },
      { value: 'processes', label: 'Processes', icon: Cpu, run: onProcesses },
      {
        value: 'notes',
        label: 'Notes',
        icon: NotebookPen,
        run: phone ? undefined : onNotes,
        hint: notesCount ?? undefined,
      },
    ],
  ];
  const archive: HeaderAction = {
    value: 'archive',
    label: 'Archive',
    icon: Archive,
    run: onArchive,
  };
  const drawn = (group: readonly HeaderAction[]): MenuGroup => ({
    items: group.filter((action) => action.run !== undefined).map(menuItemOf),
  });
  return {
    groups: [
      ...actionGroups.map(drawn),
      { items: phone && place !== null ? chatPlaceItems(place) : [] },
      drawn([archive]),
    ].filter((group) => group.items.length > 0),
    pick: (value) => {
      const action = [...actionGroups.flat(), archive].find(
        (candidate) => candidate.value === value,
      );
      if (action !== undefined) {
        action.run?.();
      } else if (place !== null) {
        runChatPlaceItem(place, value);
      }
    },
    textAction,
    pickSystemAction,
    confirm: (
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
    ),
  };
}

/** The actions of the chat at the foot of a phone's Details, where its ⋯ leads. */
export function HeaderActionsFoot(props: HeaderActionProps): React.JSX.Element {
  const { groups, pick, confirm } = useHeaderActions(props, true);
  const [levelOf, setLevelOf] = React.useState<string | null>(null);
  const foot = React.useRef<HTMLDivElement | null>(null);
  const items = groups.flatMap((group) => group.items);
  const level = items.find((item) => item.value === levelOf);
  const onMac =
    isRemoteRuntime() &&
    (props.systemKind ?? null) === null &&
    props.archived !== true;
  return (
    <div
      ref={foot}
      data-slot="chat-actions"
      className="flex shrink-0 flex-col gap-[10px]">
      <DetailsGroup label="Chat actions">
        {items.map((item) => (
          <DetailsRow
            key={item.value}
            slot={`chat-action-${item.value}`}
            icon={item.icon}
            label={item.label}
            title={item.title}
            value={item.hint}
            checked={item.checked}
            disabled={item.disabled}
            chevron={item.submenu !== undefined}
            onPress={() =>
              item.submenu === undefined
                ? pick(item.value)
                : setLevelOf(item.value)
            }
          />
        ))}
      </DetailsGroup>
      {onMac ? (
        <p className="m-0 px-[14px] text-[13px]/[18px] text-muted-foreground">
          The browser and the terminal of this chat open on your Mac.
        </p>
      ) : null}
      <ComposerPanel
        open={level?.submenu !== undefined}
        onClose={() => setLevelOf(null)}
        triggerRef={foot}
        label={level?.label ?? ''}
        panes={[
          {
            width: 240,
            sections: menuGroupsToSections(level?.submenu ?? [], pick),
          },
        ]}
      />
      {confirm}
    </div>
  );
}
