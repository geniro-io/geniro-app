import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { CHAT_LIST_WIDTH } from '../../../shared/contracts';
import { chordIndex } from '../../../shared/shortcuts';
import { groupColorOfProject } from '../../command-center/project-colors';
import { useWayBack } from '../../components/came-from';
import { usePanelWidth } from '../../components/panel-resize';
import { typingAt, useShortcuts } from '../../components/use-global-chord';
import { useLatestCallback } from '../../components/use-latest-callback';
import { usePhoneBackEntry } from '../../components/use-phone-back-entry';
import { useReadNow } from '../../components/use-read-now';
import { useWrittenRef } from '../../components/use-written-ref';
import { isRemoteRuntime } from '../../remote/remote-session';
import { setScrollTop } from '../../scroll-to-bottom';
import { inWindow } from '../activity-window';
import { BROWSER_PANE_OPEN_KEY } from '../browser/browser-pane-store';
import { runBeside } from '../chats-split';
import { inspectorItemFlag } from '../panel-flags';
import { inScope } from '../run-list-pages';
import { isSystemChat } from '../system-chat';
import { takesLeadApproval } from '../thread-row-parts';
import {
  readThreadFlag,
  useWatchedThreadFlags,
  writeThreadFlag,
} from '../thread-ui-memory';
import { WherePill, type WhereProject } from '../where-pill';
import type { ChatsScreen } from './chats-screen';
import { type ChatCommand, NO_SECTIONS } from './chats-shared';
import type { AgentRosterPart } from './use-agent-roster';
import type { ChatSectionsPart } from './use-chat-sections';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { ComposerFolderPart } from './use-composer-folder';
import type { ComposerRecipientPart } from './use-composer-recipient';
import type { InspectorPanelPart } from './use-inspector-panel';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { NewChatSetupsPart } from './use-new-chat-setups';
import type { OpenRunPart } from './use-open-run';
import type { ReaderPlacePart } from './use-reader-place';
import type { RunActionsPart } from './use-run-actions';
import type { RunGroupsPart } from './use-run-groups';
import type { ThreadGoalsPart } from './use-thread-goals';
import type { ThreadLifecyclePart } from './use-thread-lifecycle';
import type { ThreadPagesPart } from './use-thread-pages';
import type { ThreadProgressPart } from './use-thread-progress';
import type { ThreadSearchPart } from './use-thread-search';
import type { ThreadVocabularyPart } from './use-thread-vocabulary';
import type { UnsentMessagesPart } from './use-unsent-messages';

/** The history entries of the Details on a phone, each on top of the one before: they, a page of theirs, an agent's page. */
const INSPECTOR_BACK_OWNERS = [
  'thread-inspector',
  'thread-inspector-page',
  'thread-inspector-agent',
];

/** Shortcuts, menu commands, columns and the way back on a phone. */
export function useChatCommands({
  screen,
  shell,
  composerDrafts,
  choices,
  place,
  unsentParts,
  openRun,
  recipient,
  runGroups,
  runActions,
  threadSearch,
  composerFolder,
  lifecycle,
  vocabulary,
  newChatSetups,
  inspector,
  progress,
  rosterParts,
  goalParts,
  threadPages,
  chatSections,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
  choices: NewChatChoicesPart;
  place: ReaderPlacePart;
  unsentParts: UnsentMessagesPart;
  openRun: OpenRunPart;
  recipient: ComposerRecipientPart;
  runGroups: RunGroupsPart;
  runActions: RunActionsPart;
  threadSearch: ThreadSearchPart;
  composerFolder: ComposerFolderPart;
  lifecycle: ThreadLifecyclePart;
  vocabulary: ThreadVocabularyPart;
  newChatSetups: NewChatSetupsPart;
  inspector: InspectorPanelPart;
  progress: ThreadProgressPart;
  rosterParts: AgentRosterPart;
  goalParts: ThreadGoalsPart;
  threadPages: ThreadPagesPart;
  chatSections: ChatSectionsPart;
}) {
  const {
    command,
    active,
    onManagerOpenChange,
    listRefreshSignal,
    phoneHomeSignal,
    split,
  } = screen;
  const {
    renameSeqRef,
    setRenameTarget,
    narrowViewport,
    isHosted,
    openComposerSettings,
    projects,
    pane,
  } = shell;
  const { setMobileComposeOpen } = composerDrafts;
  const {
    setSessionAgent,
    agentKind,
    setSessionPickerOpen,
    composerProject,
    setComposerProject,
    folder,
    recentFolders,
  } = choices;
  const { composerFieldRef, transcriptEndRef, followingRef } = place;
  const { leaveSending, pickBranch, subagentCancelAsk, answerCancelAsk } =
    unsentParts;
  const {
    chatScope,
    showScope,
    runs,
    activityWindow,
    setActivityPreset,
    showActivityWindow,
    activeRunId,
    handleActivateRun,
    runRowOf,
    awayFromTail,
    phoneDetailPage,
    managerShown,
    deactivateRun,
    refreshRuns,
  } = openRun;
  const { defaultDueRef, applyProjectDefault } = recipient;
  const { groups, handleToggleGroup, setExpandedSections } = runGroups;
  const { deleting, deleteBusy, setDeleting } = runActions;
  const { activeRun, backToTail, jumpToLatest } = threadSearch;
  const { chooseFolder, pickChatFolder, pickFolder, trackBranchMove } =
    composerFolder;
  const { newChat, handleArchiveRun, dismissArchiveFor } = lifecycle;
  const { git } = vocabulary;
  const { dismissError } = newChatSetups;
  const {
    showList,
    listCollapsed,
    hideList,
    inspectorItemsRef,
    inspectorView,
    inspectorOpen,
    inspectorPlacement,
    toggleInspector,
    openInspector,
  } = inspector;
  const { threadPlugins } = progress;
  const { agents } = rosterParts;
  const { runGoals } = goalParts;
  const { browserEnabled } = threadPages;
  const {
    listFilter,
    listFilterMatches,
    newReplies,
    pickListFilter,
    inProjectShown,
    setProjectFilter,
    setSystemOpen,
    setUngroupedOpen,
    setFilterFolded,
    drawnRunIds,
  } = chatSections;

  /** The thread is named in its row, so whatever hides that row gives way first. */
  const renameRun = (runId: string): void => {
    const activeRun = runRowOf(runId);
    if (activeRun === undefined) {
      return;
    }
    if (split !== null && pane.pair) {
      // The list stands only while the name is typed.
      split.list.setRenaming(true);
    } else {
      showList();
    }
    if (!inScope(activeRun, chatScope, null)) {
      showScope('all');
    }
    if (
      !runs.some((run) => run.id === activeRun.id) &&
      !inWindow(activeRun, activityWindow)
    ) {
      setActivityPreset('any');
      showActivityWindow(null);
    }
    if (
      listFilter !== 'all' &&
      !listFilterMatches(activeRun, listFilter) &&
      !newReplies.some((run) => run.id === activeRun.id)
    ) {
      pickListFilter('all');
    }
    if (!inProjectShown(activeRun)) {
      setProjectFilter(null);
    }
    const group = groups.find((entry) => entry.id === activeRun.groupId);
    if (isSystemChat(activeRun)) {
      setSystemOpen(true);
    } else if (group === undefined) {
      setUngroupedOpen(true);
    } else if (group.collapsed) {
      handleToggleGroup(group.id, false);
    }
    setFilterFolded(NO_SECTIONS);
    renameSeqRef.current += 1;
    setRenameTarget({ runId: activeRun.id, seq: renameSeqRef.current });
  };
  /** The page's own pane holds the list, where a chat is named and filed away. */
  const ofPage = split === null ? null : split.split.page;
  const renameOpenThread = (): void => {
    if (activeRunId === null) {
      return;
    }
    if (pane.ownsList || ofPage === null) {
      renameRun(activeRunId);
    } else {
      ofPage()?.renameRun(activeRunId);
    }
  };

  const continueSession = (): void => {
    setSessionAgent(agentKind);
    setSessionPickerOpen(true);
  };

  const runCommand = useLatestCallback(
    (kind: ChatCommand['kind']): void => {
      if (kind === 'close-thread' && split !== null && pane.pair) {
        split.split.close(split.split.get().active);
        return;
      }
      if (kind === 'toggle-sidebar') {
        if (listCollapsed) {
          showList();
        } else if (!narrowViewport) {
          hideList();
        }
        return;
      }
      newChat();
    },
    [
      listCollapsed,
      narrowViewport,
      showList,
      hideList,
      newChat,
      split?.split,
      pane.pair,
    ],
  );
  const commandSeenRef = useRef(command?.seq ?? 0);
  useEffect(() => {
    if (
      command === null ||
      command.seq === commandSeenRef.current ||
      isHosted
    ) {
      return;
    }
    commandSeenRef.current = command.seq;
    runCommand(command.kind);
  }, [command, isHosted, runCommand]);

  // The list's keys speak of the active half, whichever pane draws it.
  const pageRunId =
    split === null ? activeRunId : split.state.runs[split.state.active];
  const otherRunId =
    split === null ? null : runBeside(split.state, split.state.active);
  const openDrawnRun = (runId: string | undefined): void => {
    if (runId !== undefined && runId !== pageRunId) {
      handleActivateRun(runId);
    }
  };
  const stepDrawnRun = (delta: 1 | -1): void => {
    const steps = drawnRunIds.filter((runId) => runId !== otherRunId);
    const count = steps.length;
    if (count === 0) {
      return;
    }
    const at = pageRunId === null ? -1 : steps.indexOf(pageRunId);
    openDrawnRun(
      steps[
        at === -1 ? (delta === 1 ? 0 : count - 1) : (at + delta + count) % count
      ],
    );
  };
  useShortcuts(
    {
      'next-thread': () => stepDrawnRun(1),
      'previous-thread': () => stepDrawnRun(-1),
      'thread-by-number': (event) =>
        openDrawnRun(drawnRunIds[chordIndex(event, 'thread-by-number')]),
      'archive-thread': () => {
        if (pageRunId === null) {
          return false;
        }
        handleArchiveRun(pageRunId);
      },
      'rename-thread': () => {
        if (pageRunId === null || narrowViewport) {
          return false;
        }
        renameRun(pageRunId);
      },
    },
    active && pane.ownsList && !isRemoteRuntime(),
  );
  useShortcuts(
    {
      browser: () => {
        if (!browserEnabled || activeRunId === null) {
          return false;
        }
        writeThreadFlag(
          activeRunId,
          BROWSER_PANE_OPEN_KEY,
          !(readThreadFlag(activeRunId, BROWSER_PANE_OPEN_KEY) ?? false),
        );
      },
      'focus-composer': () => {
        if (composerFieldRef.current === null) {
          return false;
        }
        composerFieldRef.current.focus();
      },
      'composer-settings': () => {
        if (
          activeRun !== null &&
          !takesLeadApproval(activeRun) &&
          (activeRun.teamId !== null || !activeRun.agentKind)
        ) {
          return false;
        }
        openComposerSettings();
      },
      'transcript-top': (event) => {
        const scroller = transcriptEndRef.current?.parentElement;
        if (typingAt(event.target) || !scroller) {
          return false;
        }
        followingRef.current = false;
        setScrollTop(scroller, 0);
      },
      'transcript-bottom': (event) => {
        if (typingAt(event.target) || activeRunId === null) {
          return false;
        }
        if (awayFromTail) {
          backToTail();
        } else {
          jumpToLatest();
        }
      },
    },
    active && !isHosted && pane.focused && !isRemoteRuntime(),
  );

  /** Show this section in full, or fold it back to its working set. */
  const handleToggleSectionAll = useLatestCallback((sectionKey: string) => {
    setExpandedSections((current) => {
      const next = new Set(current);
      if (!next.delete(sectionKey)) {
        next.add(sectionKey);
      }
      return next;
    });
  }, []);

  /** How many chats the group awaiting confirmation holds. */
  const whereProjects = useMemo<WhereProject[]>(
    () =>
      projects.map((project) => ({
        ...project,
        color: groupColorOfProject(groups, project),
      })),
    [projects, groups],
  );
  const wherePill = (
    <WherePill
      projects={whereProjects}
      projectId={
        composerProject.source === 'manual' ||
        projects.some((project) => project.id === composerProject.projectId)
          ? composerProject.projectId
          : null
      }
      onProjectChange={(projectId) => {
        leaveSending();
        setComposerProject({
          projectId,
          source: 'manual',
        });
        const picked = projects.find((project) => project.id === projectId);
        defaultDueRef.current = false;
        applyProjectDefault(projectId, true);
        if (picked !== undefined && picked.folder !== folder) {
          chooseFolder(picked.folder);
        }
      }}
      folder={folder}
      recentFolders={recentFolders}
      onChooseFolder={pickChatFolder}
      onBrowseFolder={() => void pickFolder()}
      git={git.info}
      onSwitchBranch={(branch) => {
        if (folder !== null) {
          pickBranch();
          trackBranchMove(folder, branch, git.switchTo(branch));
        }
      }}
      branchSwitching={git.switching}
    />
  );

  // The chat list's width, remembered per install — the same drag-to-resize the
  // agents panel on the other edge has had all along, asked for in those words
  // ("Left sidebar with threads list should be resizible, same as right sidebar
  // with agents"). It is the SAME hook, so the clamping, the persisted-value
  // migration, the persist-at-drag-end and the ARIA splitter wiring are got
  // right once rather than twice. `CHAT_LIST_WIDTH` is now the DEFAULT rather
  // than the width.
  //
  // The bounds are the list's own, not the panel's: a thread row carries a
  // truncating title over two labels, so width buys legibility here in a way it
  // does not on a column of cards — hence a higher ceiling than the panel's
  // 420. The floor is shared, because below ~220px the list header's four
  // controls crowd the word `Chats` off the row.
  const {
    width: listWidth,
    minWidth: listMinWidth,
    maxWidth: listMaxWidth,
    startResize: startListResize,
    resizeTo: resizeListTo,
  } = usePanelWidth({
    storageKey: 'chats.listWidth',
    defaultWidth: CHAT_LIST_WIDTH,
    minWidth: 220,
    maxWidth: 520,
    handleEdge: 'right',
  });

  // minmax(0,1fr): the transcript column must be allowed to shrink below its
  // content width, or a long cwd path widens the grid past the window. The
  // third `auto` column appears only while the agents panel is open (the
  // panel's own resizable width drives it).

  /**
   * The phone's way back from a detail page to the chat list — the ‹ button
   * at the leading edge of the title bar's band, the Chats tab pressed again,
   * and the platform's own back gesture through the page's history entry.
   * From a thread it closes the thread, so the list is what is left; from the
   * composer it only leaves the page, keeping the draft for the next visit.
   */
  const wayBack = useWayBack('chats', active ? activeRunId : null);
  /** The Mac keeps its chat list beside the thread, so its header leads back to another page alone. */
  const wayBackToPage = wayBack?.fromView === 'chats' ? null : wayBack;
  const phoneBack = usePhoneBackEntry(
    'chats',
    phoneDetailPage && active,
    () => {
      // The run-details drawer belongs to the thread being left; open, it
      // would cover the next thread tapped.
      if (managerShown) {
        onManagerOpenChange?.(false);
      } else if (activeRunId !== null) {
        dismissArchiveFor(activeRunId);
        if (subagentCancelAsk?.runId === activeRunId) {
          answerCancelAsk(false);
        }
        if (deleting?.id === activeRunId && !deleteBusy) {
          setDeleting(null);
        }
        deactivateRun();
        wayBack?.go();
      } else {
        // `deactivateRun` clears the shared error on the thread arm; a
        // composer refusal must not follow the reader onto the list.
        dismissError();
        setMobileComposeOpen(false);
      }
    },
    { stackedOwners: INSPECTOR_BACK_OWNERS },
  );
  const inspectorItems = {
    agents: agents.map(({ id }) => id),
    plugins: threadPlugins.parts.flatMap(({ blocks, runs: pluginRunsOf }) =>
      blocks.map(({ slug }) => pluginRunsOf.keyOf(slug)),
    ),
  };
  useWrittenRef(inspectorItemsRef, inspectorItems);
  useWatchedThreadFlags(activeRunId, [
    ...inspectorItems.agents.map((id) => inspectorItemFlag('agents', id)),
    ...inspectorItems.plugins.map((key) => inspectorItemFlag('plugins', key)),
  ]);
  const inspectorItem: string | null = useReadNow(() =>
    activeRunId === null ||
    (inspectorView !== 'agents' && inspectorView !== 'plugins')
      ? null
      : (inspectorItems[inspectorView].find(
          (item) =>
            readThreadFlag(
              activeRunId,
              inspectorItemFlag(inspectorView, item),
            ) === true,
        ) ?? null),
  );
  const inspectorPageShown =
    inspectorOpen &&
    inspectorPlacement === 'page' &&
    activeRun !== null &&
    runGoals !== undefined;
  const inspectorBack = usePhoneBackEntry(
    'thread-inspector',
    inspectorPageShown && active,
    () => toggleInspector(false),
    { stackedOwners: INSPECTOR_BACK_OWNERS.slice(1) },
  );
  /** The thread whose list was seen since its Details opened: a page opened straight from the chat goes back to the chat. */
  const [listSeenOf, setListSeenOf] = useState<string | null>(null);
  useEffect(() => {
    if (!inspectorPageShown) {
      setListSeenOf(null);
    } else if (inspectorView === 'list') {
      setListSeenOf(activeRunId);
    }
  }, [inspectorPageShown, inspectorView, activeRunId]);
  const overList =
    inspectorPageShown &&
    inspectorView !== 'list' &&
    listSeenOf === activeRunId;
  const pageBack = usePhoneBackEntry(
    'thread-inspector-page',
    overList && active,
    () => openInspector('list'),
    { stackedOwners: INSPECTOR_BACK_OWNERS.slice(2) },
  );
  const agentPageOpen =
    inspectorView === 'agents' && inspectorItem !== null && agents.length > 1;
  const agentBack = usePhoneBackEntry(
    'thread-inspector-agent',
    inspectorPageShown && agentPageOpen && active,
    () => openInspector('agents'),
  );
  const stepInspectorBack = (): void => {
    if (agentPageOpen) {
      if (inspectorPageShown) {
        agentBack();
      } else {
        openInspector('agents');
      }
    } else if (!inspectorPageShown) {
      openInspector('list');
    } else if (overList) {
      pageBack();
    } else {
      inspectorBack();
    }
  };
  const listRefreshSeenRef = useRef(listRefreshSignal);
  useEffect(() => {
    if (listRefreshSignal === listRefreshSeenRef.current) {
      return;
    }
    listRefreshSeenRef.current = listRefreshSignal;
    refreshRuns();
  }, [listRefreshSignal, refreshRuns]);

  const homeSignalSeenRef = useRef(phoneHomeSignal);
  useEffect(() => {
    if (phoneHomeSignal === homeSignalSeenRef.current) {
      return;
    }
    homeSignalSeenRef.current = phoneHomeSignal;
    if (phoneDetailPage) {
      phoneBack();
    }
  }, [phoneHomeSignal, phoneDetailPage, phoneBack]);

  useLayoutEffect(() => split?.list.setWidth(listWidth), [listWidth]);

  return {
    phoneBack,
    renameRun,
    renameOpenThread,
    startListResize,
    listWidth,
    listMinWidth,
    listMaxWidth,
    resizeListTo,
    continueSession,
    handleToggleSectionAll,
    wherePill,
    whereProjects,
    wayBackToPage,
    wayBack,
    inspectorItem,
    stepInspectorBack,
    inspectorPageShown,
    inspectorBack,
  };
}

export type ChatCommandsPart = ReturnType<typeof useChatCommands>;
