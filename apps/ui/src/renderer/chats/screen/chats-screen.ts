import type { CliKind, DaemonHandle } from '../../../shared/contracts';
import type { BoardWait } from '../../command-center/board-attention';
import type { InboxStore } from '../../command-center/inbox-store';
import type { DaemonClient } from '../../daemon-client';
import type { SettingsSection } from '../../settings/Settings';
import type { TeamSection } from '../../teams/team-page';
import type {
  AgentTerminal,
  TerminalPlace,
} from '../../terminal/use-terminal-tabs';
import type { HostedThread, ThreadMessage } from '../hosted-thread';
import type { KnowledgeOpenTarget } from '../knowledge-tool-row';
import type { SplitPane } from '../split-pane';
import type { WaitReading } from '../waiting';
import type { ChatCommand } from './chats-shared';

export interface ChatsSplitReport {
  pair: boolean;
  managerHidden: boolean;
}

export interface ChatsScreenInput {
  client: DaemonClient;
  handle: DaemonHandle;
  /**
   * Draw ONE conversation inside another surface — the command center's
   * manager, a thread card's chat: the thread alone, with no list, no new-chat composer and nothing that
   * belongs to the whole app (notifications, the archive sweep, global search).
   */
  hosted?: HostedThread | null;
  /** The pane of the Chats page this surface draws; null where the page holds one chat only, and on a hosted surface. */
  split?: SplitPane | null;
  /** Told how the page is split: whether two chats stand on it, and whether the manager's half waits for room. */
  onSplitChange?: (split: ChatsSplitReport) => void;
  firstLaunchAgent?: CliKind | `agent:${string}` | null;
  /** Where that first chat runs; null leaves it to the agent and the page. */
  firstLaunchAt?: string | null;
  onFirstLaunchHandled?: () => void;
  /** The most one transcript page holds whatever `Settings.historyPageSize` says. */
  transcriptPageCap?: number;
  /**
   * Take the app to a Settings pane. Absent in a harness, which is why every
   * call site is optional-chained rather than asserted.
   *
   * Chats owns no route of its own — the nav rail is `App`'s — and fast actions
   * are edited on ONE screen, so the composer's way to that screen has to be a
   * callback rather than a dialog of its own.
   */
  onOpenSettings?: (section: SettingsSection) => void;
  /**
   * Take the app to Settings → Memory with this entry (`m12`) open — a memory
   * tool row's handle. Absent, the handle is plain text.
   */
  onOpenMemory?: (handle: string) => void;
  /**
   * Take the app to the Knowledge page with this document open — a knowledge
   * tool row's handle. Absent, the row offers no link to it.
   */
  onOpenKnowledge?: (target: KnowledgeOpenTarget) => void;
  /**
   * Take the app to the Teams screen with this library team open — a
   * saved proposal card's "Open team" — on `section` of its page when named.
   * Absent, the card offers none.
   */
  onOpenTeam?: (slug: string, section?: TeamSection) => void;
  /** Take the app to one saved agent, from a card that saved it; absent, the card offers none. */
  onOpenAgent?: (agentId: string) => void;
  /**
   * Open the Projects screen on one project, or on the list for null — where
   * the + menu's "Manage configurations…" leads, since each project keeps its
   * own. Absent, the menu opens the configurations dialog instead.
   */
  onOpenProject?: (projectId: string | null) => void;
  /**
   * Take the app to the command center with this message of the manager's chat
   * on show — a search hit in the one conversation no chat list holds.
   */
  onOpenManagerMessage?: (message: ThreadMessage) => void;
  /**
   * A thread another screen has asked to have opened, or null.
   *
   * The task board's cards each hold a run, so "follow what the agent is
   * doing" is a jump from that screen to this one. It arrives as a prop rather
   * than through the notification channel both already listen on, because
   * there is no main-process event behind it — and it is CLEARED by
   * {@link onRunOpened} rather than read once, or a user who navigated away
   * from the thread and came back to Tasks would be sent to it again.
   */
  openRunId?: string | null;
  /** Told once the request above has been honoured, so the caller can drop it. */
  onRunOpened?: () => void;
  /** Put in the requested thread's composer when it opens with none of its own. */
  openRunDraft?: string | null;
  /**
   * A thread whose processes popup to open once that thread is the open one —
   * one-shot like {@link openRunId}, and told back through
   * {@link onProcessesOpened}.
   */
  processesRequest?: string | null;
  onProcessesOpened?: () => void;
  /**
   * Which thread is open NOW — announced on every change, including the ones
   * nobody requested (a click in the sidebar, a delete closing the open row).
   *
   * Deliberately NOT `openRunId`, which is the opposite direction and a
   * one-shot besides: it is a REQUEST that {@link onRunOpened} clears the
   * moment it is honoured, and clicking a row in the sidebar never sets it at
   * all. Reading it as "what is open" is wrong almost always, which is what
   * left the address bar naming no thread and the "open in browser" control
   * with nothing to build a link from.
   */
  onActiveRunChange?: (runId: string | null) => void;
  /** False while another view is shown (the tab stays mounted, hidden). */
  active?: boolean;
  /**
   * Report the open thread's name to the shell's title bar.
   *
   * The bar spans the window, ABOVE the columns, so the name of the thing on
   * screen has to travel up to it — this component is the only one that knows
   * it. Null for the landing view, which is not a document.
   */
  onTitleChange?: (title: string | null) => void;
  /**
   * Show the shell's terminal panel in a folder, or hide it. The panel spans
   * the window below every view, so it is `App`'s; absent in a harness and on a
   * paired device, which hides the control that would call it.
   */
  onToggleTerminal?: (place: TerminalPlace) => void;
  /** Open a terminal tab for a team member: its name, folder and colour. */
  onOpenAgentTerminal?: (agent: AgentTerminal) => void;
  /** Whether the shell's terminal panel is showing, for the header's Terminal button. */
  terminalOpen?: boolean;
  /** Report the open thread's folder, where a terminal opened from the keyboard starts. */
  onFolderChange?: (place: TerminalPlace | null) => void;
  /**
   * Report every unarchived thread's wait, ranked (`waitReadings`) — the
   * title bar's status line, the jump chord and the board's card marks are
   * the shell's, and this component is the one holding the rows they read.
   */
  onWaitingChange?: (readings: readonly WaitReading[]) => void;
  onJumpToWaiting?: () => void;
  inbox?: InboxStore | null;
  managerOpen?: boolean;
  /** Counts the shell's asks for the manager: one more goes to its half when it is open already. */
  managerAsks?: number;
  onManagerOpenChange?: (open: boolean) => void;
  managerSlotRef?: (slot: HTMLElement | null) => void;
  /** The foot of the chat's column, where the shell docks the terminal under the open chat. */
  terminalSlotRef?: (slot: HTMLElement | null) => void;
  /**
   * What each thread's Inbox card waits on, read by the shell from the command
   * center's board (`boardWaitsOf`): counted, filtered and marked as waiting
   * here too. Null while that reading is still out: no waits are reported up
   * until it arrives, so the shell's counts never show a number short of it.
   */
  boardWaits?: ReadonlyMap<string, BoardWait> | null;
  /** The threads whose reply the command center manager awaits, read by the shell from its board. */
  awaitingReplyRunIds?: ReadonlySet<string>;
  /** Sets aside the finish `finishKey` names, as the Inbox's Dismiss does; absent where nothing can. */
  onDismissDecision?: (runId: string, finishKey: string) => void;
  /**
   * Bumped by the shell when the Chats tab is pressed while it is on show —
   * the phone's way back from a detail page to the chat list.
   */
  phoneHomeSignal?: number;
  /** Bumped by the shell to open the chat search (the title bar's field, ⌘K). */
  chatSearchSignal?: number;
  /**
   * Bumped by the shell after it made threads this screen was not told of (the
   * practice's sample threads): a new run is announced to no list.
   */
  listRefreshSignal?: number;
  /** A menu command the shell hands this screen, acted on once per `seq`. */
  command?: ChatCommand | null;
}

/** The props with their defaults filled in, as every part of the screen reads them. */
export type ChatsScreen = Omit<
  ChatsScreenInput,
  | 'active'
  | 'openRunId'
  | 'processesRequest'
  | 'terminalOpen'
  | 'inbox'
  | 'managerOpen'
  | 'awaitingReplyRunIds'
  | 'phoneHomeSignal'
  | 'chatSearchSignal'
  | 'listRefreshSignal'
  | 'command'
  | 'firstLaunchAgent'
  | 'firstLaunchAt'
  | 'hosted'
  | 'split'
  | 'openRunDraft'
> &
  Required<
    Pick<
      ChatsScreenInput,
      | 'active'
      | 'openRunId'
      | 'processesRequest'
      | 'terminalOpen'
      | 'inbox'
      | 'managerOpen'
      | 'awaitingReplyRunIds'
      | 'phoneHomeSignal'
      | 'chatSearchSignal'
      | 'listRefreshSignal'
      | 'command'
      | 'firstLaunchAgent'
      | 'firstLaunchAt'
      | 'hosted'
      | 'split'
      | 'openRunDraft'
    >
  >;
