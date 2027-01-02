import { ChevronLeft, PanelLeft } from 'lucide-react';
import { useContext, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import type { DaemonHandle, ProfileColor } from '../../shared/contracts';
import { AgentIdentityContext } from '../agent-identity';
import type { ThreadMessage } from '../chats/hosted-thread';
import type { KnowledgeOpenTarget } from '../chats/knowledge-tool-row';
import { hasStoredQueue } from '../chats/queued-message-store';
import { CloseHalfButton } from '../chats/split-parts';
import type { ManagerNotices } from '../chats/use-manager-notices';
import { type ThreadPullRequestStore } from '../chats/use-thread-pull-requests';
import { WaitingChat } from '../chats/waiting-conversation';
import type { WaitingItemsStore } from '../chats/waiting-items-context';
import type { WorkingThread } from '../chats/working-threads-card';
import { type LiveValue, useLiveValue } from '../components/live-value';
import { LoadFailed, LoadingState } from '../components/load-state';
import {
  bareThreadIdentity,
  type ThreadIdentity,
} from '../components/thread-head';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { useKeptWhileSame } from '../components/use-kept-while-same';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { useRunConfigSources } from '../projects/use-run-config-sources';
import { sameJson } from '../same-json';
import { useSharedCapabilities } from '../use-capabilities';
import {
  attentionOf,
  type BoardThread,
  isSilentThread,
  MANAGER_TITLE,
} from './card-view';
import type { InboxOpening, ManagerChrome } from './inbox-store';
import { MANAGER_QUEUE_SCOPE, ManagerDock } from './manager-dock';
import { ManagerFirstScreen } from './manager-first-screen';
import { ManagerStart } from './manager-start';
import {
  rosterMonitorThreadsOf,
  rosterPullRequestGroupsOf,
  rosterStatusesOf,
} from './shelf-roster';
import type { CommandCenterBoardState } from './use-command-center-board';
import { useManagerChoice } from './use-manager-choice';
import { useRosterMonitors } from './use-roster-monitors';

export interface ManagerPaneProps {
  apis: DaemonApis;
  handle: DaemonHandle;
  client: DaemonClient;
  /** Where the Chats page draws it, beside the chat list; null while that page is not mounted. */
  slot: HTMLElement | null;
  /** Whether the Chats page is on screen. */
  active: boolean;
  /** The manager is what that page shows. */
  open: boolean;
  chrome: LiveValue<ManagerChrome>;
  inboxOpening: LiveValue<InboxOpening | null>;
  board: CommandCenterBoardState;
  boardCards: readonly BoardThread[] | null;
  /** Null until they are read. */
  projects: readonly { name: string }[] | null;
  now: number;
  threadIdentities: ReadonlyMap<string, ThreadIdentity>;
  threadReports: ReadonlyMap<string, string>;
  colorOfProject: ReadonlyMap<string, ProfileColor>;
  pullRequests: ThreadPullRequestStore;
  managerNotices: ManagerNotices;
  waitingItems: WaitingItemsStore | null;
  onOpenThread: (runId: string) => void;
  onOpenMemoryConflicts: () => void;
  onOpenKnowledge: (target: KnowledgeOpenTarget) => void;
  /** Open where saved prompts are edited, from the manager's composer. */
  onManagePrompts: () => void;
  /** A message of the manager's chat to bring on show, until it is taken. */
  managerMessage: ThreadMessage | null;
  onManagerMessageTaken: () => void;
}

/** The manager's head while its chat, which draws its own, is not there. */
function ManagerHead({ chrome }: { chrome: ManagerChrome }): React.JSX.Element {
  return (
    <header
      data-slot="manager-head"
      className={cn(
        'flex h-page-header shrink-0 items-center gap-[8px] border-b border-border bg-background pr-[12px] pl-[20px] max-sm:h-[56px] max-sm:pl-[8px]',
        chrome.onShowList !== null && 'pl-[8px]',
      )}>
      {chrome.onBack === null ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back to the chat list"
          onClick={chrome.onBack}>
          <ChevronLeft aria-hidden="true" />
        </Button>
      )}
      {chrome.onShowList === null ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Show the chat list"
          title="Show the chat list"
          onClick={chrome.onShowList}>
          <PanelLeft aria-hidden="true" />
        </Button>
      )}
      <h1
        className={cn(
          'min-w-0 flex-1 truncate type-page-header',
          chrome.half?.active === false
            ? 'text-muted-foreground'
            : 'text-foreground',
        )}>
        {MANAGER_TITLE}
      </h1>
      {chrome.waiting}
      {chrome.half === null ? null : (
        <CloseHalfButton onClose={chrome.half.onClose} />
      )}
    </header>
  );
}

/** The manager's place while what its chat needs to open is read. */
function ManagerWait({ chrome }: { chrome: ManagerChrome }): React.JSX.Element {
  return useNarrowViewport() ? (
    <WaitingChat
      title={MANAGER_TITLE}
      onBack={chrome.onBack}
      waiting={chrome.waiting}
    />
  ) : (
    <>
      <ManagerHead chrome={chrome} />
      <LoadingState>Loading the Manager…</LoadingState>
    </>
  );
}

/**
 * The manager's chat in the Chats page's own column. Once opened it stays
 * mounted, hidden, while another thread is on show, and a queue left from
 * before mounts it at once: its queued messages go out only while it is there.
 * It is never mounted before the board names a manager, since its opening
 * would make one.
 */
export function ManagerPane(props: ManagerPaneProps): React.JSX.Element | null {
  const { slot, open, board } = props;
  const chrome = useLiveValue(props.chrome);
  const [wanted, setWanted] = useState(() =>
    hasStoredQueue(MANAGER_QUEUE_SCOPE),
  );
  if (open && !wanted) {
    setWanted(true);
  }
  if (slot === null || (!open && !wanted)) {
    return null;
  }
  return createPortal(
    board.cards !== null ? (
      <ManagerChat {...props} />
    ) : board.error === null ? (
      <ManagerWait chrome={chrome} />
    ) : (
      <>
        <ManagerHead chrome={chrome} />
        <LoadFailed
          what="the Manager"
          message={board.error}
          onRetry={board.retry}
        />
      </>
    ),
    slot,
  );
}

const sameColors = (
  a: ReadonlyMap<string, ProfileColor>,
  b: ReadonlyMap<string, ProfileColor>,
): boolean => sameJson([...a], [...b]);

function ManagerChat({
  apis,
  handle,
  client,
  active,
  open,
  chrome,
  inboxOpening,
  board,
  boardCards,
  projects,
  now,
  threadIdentities,
  threadReports,
  colorOfProject,
  pullRequests,
  managerNotices,
  waitingItems,
  onOpenThread,
  onOpenMemoryConflicts,
  onOpenKnowledge,
  onManagePrompts,
  managerMessage,
  onManagerMessageTaken,
}: ManagerPaneProps): React.JSX.Element | null {
  const identities = useContext(AgentIdentityContext);
  const sources = useRunConfigSources(apis);
  const { capabilities, loading: capabilitiesLoading } = useSharedCapabilities(
    apis.capabilities,
  );
  const { choice, pick } = useManagerChoice(sources.cliDetections);
  const cards = useMemo(() => boardCards ?? [], [boardCards]);

  const monitorThreads = useKeptWhileSame(
    useMemo(
      () => rosterMonitorThreadsOf(cards, threadIdentities),
      [cards, threadIdentities],
    ),
    sameJson,
  );
  const monitors = useRosterMonitors(apis.chats, monitorThreads, client);
  const pullRequestGroups = useKeptWhileSame(
    useMemo(
      () =>
        rosterPullRequestGroupsOf(cards, pullRequests.byKey, threadIdentities),
      [cards, pullRequests.byKey, threadIdentities],
    ),
    sameJson,
  );
  const statuses = useKeptWhileSame(
    useMemo(() => rosterStatusesOf(cards), [cards]),
    sameJson,
  );
  // Its functions forward to the latest render's code, so a kept copy whose
  // data reads the same calls what a fresh one would.
  const shelfRoster = useKeptWhileSame(
    useMemo(
      () => ({
        ownName: MANAGER_TITLE,
        monitors: monitors.groups,
        refreshMonitors: monitors.refresh,
        pullRequests: pullRequestGroups,
        refreshPullRequests: pullRequests.refreshIfStale,
        permissions: { api: apis.commandCenter, statuses },
      }),
      [
        statuses,
        apis.commandCenter,
        monitors.groups,
        monitors.refresh,
        pullRequestGroups,
        pullRequests.refreshIfStale,
      ],
    ),
    sameJson,
  );
  const projectColors = useKeptWhileSame(colorOfProject, sameColors);
  const workingThreads = useKeptWhileSame(
    useMemo(
      () =>
        cards.flatMap((card): WorkingThread[] => {
          const { run } = card;
          return attentionOf(card, now) === 'working'
            ? [
                {
                  runId: card.run.id,
                  identity:
                    threadIdentities.get(card.run.id) ??
                    bareThreadIdentity(run.title ?? 'Untitled chat'),
                  status: isSilentThread(card) ? 'silent' : 'working',
                  lastMessage: card.activity ?? null,
                  lastAt: run.lastActivityAt ?? run.createdAt,
                  background: {
                    held: (card.run.holdingFor ?? 0) > 0,
                    subagents: card.run.subagentsOut ?? 0,
                    commands: card.run.shellsOpen ?? 0,
                    monitors: card.run.monitorsOpen ?? 0,
                    scripts: card.run.scriptWaits ?? [],
                  },
                },
              ]
            : [];
        }),
      [
        cards,
        pullRequests.byKey,
        identities,
        now,
        colorOfProject,
        threadIdentities,
      ],
    ),
    sameJson,
  );

  const firstProject = projects?.[0]?.name ?? null;
  const working = workingThreads.length;
  const firstScreen = useMemo(
    () =>
      board.managerAddressed || projects === null || !sources.agentsRead
        ? null
        : (put: (request: string) => void) => (
            <ManagerFirstScreen
              agents={sources.agents}
              working={working}
              project={firstProject}
              onPick={put}
            />
          ),
    [
      board.managerAddressed,
      projects === null,
      sources.agentsRead,
      sources.agents,
      working,
      firstProject,
    ],
  );

  const shownChrome = useLiveValue(chrome);
  if (choice === null) {
    return <ManagerWait chrome={shownChrome} />;
  }
  return board.manager === null ? (
    <>
      <ManagerHead chrome={shownChrome} />
      <ManagerStart
        apis={apis}
        choice={choice}
        onPick={pick}
        agents={sources.agents}
        agentsRead={sources.agentsRead}
        cliDetections={sources.cliDetections}
        capabilities={capabilities}
        capabilitiesLoading={capabilitiesLoading}
        approvalCapabilityFor={sources.approvalCapabilityFor}
        recentConfigDirs={sources.recentConfigDirs}
        configProfiles={sources.configProfiles}
        onOpened={board.reload}
      />
    </>
  ) : (
    <ManagerDock
      apis={apis}
      handle={handle}
      client={client}
      choice={choice}
      hidden={!open}
      active={active}
      chrome={chrome}
      inboxOpening={inboxOpening}
      threadIdentities={threadIdentities}
      threadReports={threadReports}
      projectColors={projectColors}
      workingThreads={workingThreads}
      shelfRoster={shelfRoster}
      onOpenThread={onOpenThread}
      onOpenMemoryConflicts={onOpenMemoryConflicts}
      onOpenKnowledge={onOpenKnowledge}
      onManagePrompts={onManagePrompts}
      managerNotices={managerNotices}
      waitingItems={waitingItems}
      firstScreen={firstScreen}
      onTurnSettled={board.reload}
      onDiscarded={board.reload}
      showMessage={managerMessage}
      onMessageTaken={onManagerMessageTaken}
    />
  );
}
