import { useEffect, useMemo, useState } from 'react';

import { useLatestCallback } from '../../components/use-latest-callback';
import { createPluginQueue } from '../../project-plugins/plugin-queue';
import { useThreadPlugins } from '../../project-plugins/use-thread-plugins';
import type { OpenPluginFile } from '../plugin-dialogs';
import { pluginOfKey } from '../plugin-parts';
import { achievedGoalsKey } from '../run-goals';
import {
  latestShowArtifactResultSeq,
  useArtifactSharing,
} from '../use-artifact-sharing';
import { useChatTimeline } from '../use-chat-timeline';
import { useDisconnected } from '../use-disconnected';
import { type PluginBlocksEvents, usePluginBlocks } from '../use-plugin-blocks';
import { usePluginRuns } from '../use-plugin-runs';
import { useRunArtifacts } from '../use-run-artifacts';
import { useRunOutcomes } from '../use-run-outcomes';
import { useRunTeamNotes } from '../use-run-team-notes';
import type { ChatsScreen } from './chats-screen';
import type { ChatsShellPart } from './use-chats-shell';
import type { InspectorPanelPart } from './use-inspector-panel';
import type { OpenRunPart } from './use-open-run';
import type { RequestCardsPart } from './use-request-cards';
import type { ThreadChangesPart } from './use-thread-changes';
import type { ThreadOpeningPart } from './use-thread-opening';
import type { ThreadSearchPart } from './use-thread-search';

/** Timeline, published pages, plugins and team notes of the open chat. */
export function useThreadProgress({
  screen,
  shell,
  openRun,
  threadSearch,
  requestCards,
  threadOpen,
  threadChanges,
  inspector,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  openRun: OpenRunPart;
  threadSearch: ThreadSearchPart;
  requestCards: RequestCardsPart;
  threadOpen: ThreadOpeningPart;
  threadChanges: ThreadChangesPart;
  inspector: InspectorPanelPart;
}) {
  const { client, active, hosted, onOpenSettings } = screen;
  const { chatApi, apis, projectRefs, projects } = shell;
  const { activeRunId, joinedRunId, arrivals } = openRun;
  const { activeRun, jumpToSeq } = threadSearch;
  const { managerChat, transcriptRows } = requestCards;
  const { arrived } = threadOpen;
  const { activeRunPullRequests } = threadChanges;
  const {
    setNotePressed,
    inspectorOpen,
    inspectorView,
    inspectorPlacement,
    toggleInspector,
    openInspector,
  } = inspector;

  useEffect(() => {
    setNotePressed(null);
  }, [activeRunId]);
  /**
   * Every user message and key event in the thread, whatever the loaded window
   * holds — the daemon's own fold (see `use-chat-timeline.ts`), read only while
   * the Details show their History page, and re-read when a turn's end,
   * a user message, an agent's paragraph or an event row arrives.
   */
  const timeline = useChatTimeline(
    chatApi,
    joinedRunId,
    inspectorOpen && inspectorView === 'history',
    arrived.turnEnds,
    arrived.userSeq,
    arrived.agentSeq,
    arrived.eventSeq,
    achievedGoalsKey(activeRun?.goals ?? []),
  );
  /**
   * The pages this run published, read from the DAEMON — a fold over `items`
   * would drop one published earlier in a long thread, and the panel is the
   * page's only stable entry point once its card has scrolled away. See
   * `use-run-artifacts.ts`. Re-read when a published page arrives: nothing
   * about one changes until it is republished, which writes another row.
   */
  const artifactsRead = useRunArtifacts(
    chatApi,
    joinedRunId,
    arrived.artifactSeq,
    client,
  );
  const publishedArtifacts = artifactsRead.artifacts;
  const jumpFromInspector = useLatestCallback(
    (seq: number): void => {
      if (inspectorPlacement !== 'column') {
        toggleInspector(false);
      }
      void jumpToSeq(seq);
    },
    [jumpToSeq, inspectorPlacement, toggleInspector],
  );
  /**
   * The newest outcome the open run's pull-request list carries — the outcome
   * history's one refresh trigger, moved by every announce of a written outcome.
   */
  const latestOutcomeSeq = useMemo(
    () =>
      (activeRunPullRequests ?? []).reduce(
        (newest, row) => Math.max(newest, row.outcome?.seq ?? 0),
        0,
      ),
    [activeRunPullRequests],
  );
  /** Every outcome the open run recorded per pull request — a team run's only. */
  const outcomesRead = useRunOutcomes(
    chatApi,
    activeRun?.teamId !== null && activeRun?.teamId !== undefined
      ? activeRunId
      : null,
    latestOutcomeSeq,
    client,
  );
  const pullRequestOutcomes = outcomesRead.pullRequests;
  /**
   * The run's team notes, read from the daemon — a team run's only. Re-read
   * when a note arrives: a note is append-only, so that is the only way the
   * list moves.
   */
  const pluginEvents = useMemo<PluginBlocksEvents>(
    () => ({
      onPluginsChanged: (listener) => client.onPluginsChanged(() => listener()),
      onReconnect: (listener) => client.onReconnect(() => listener()),
    }),
    [client],
  );
  const {
    blocks: pluginBlocks,
    known: pluginBlocksKnown,
    failed: pluginBlocksFailed,
    refresh: refreshPluginBlocks,
    noFolder: pluginNoFolder,
  } = usePluginBlocks(apis.plugins, pluginEvents, activeRun?.id ?? null);
  const pluginsOffline = useDisconnected(client);
  const [pluginQueue] = useState(createPluginQueue);
  const pluginRuns = usePluginRuns({
    place: { runId: activeRun?.id ?? '' },
    gate: managerChat ? pluginQueue : undefined,
    blocks: pluginBlocks,
    api: apis.plugins,
    active: active && !pluginsOffline,
    onStale: refreshPluginBlocks,
  });
  const threadPlugins = useThreadPlugins({
    own: {
      blocks: pluginBlocks,
      known: pluginBlocksKnown,
      failed: pluginBlocksFailed,
      runs: pluginRuns,
      refresh: refreshPluginBlocks,
      server: activeRun?.machine?.name ?? null,
      noFolder: pluginNoFolder,
    },
    everywhere: managerChat,
    projects: projectRefs,
    colors: hosted?.projectColors ?? null,
    api: apis.plugins,
    client,
    active,
    offline: pluginsOffline,
    gate: pluginQueue,
  });
  const managerColors = hosted?.projectColors ?? null;
  const pluginProjects = useMemo(
    () => ({ projects, colors: managerColors }),
    [projects, managerColors],
  );
  /** The thread whose inspector was opened: closed, it keeps the plugins' pages with what was typed there. */
  const [pagesKeptFor, setPagesKeptFor] = useState<string | null>(null);
  useEffect(() => {
    if (inspectorOpen) {
      setPagesKeptFor(activeRunId);
    }
  }, [inspectorOpen, activeRunId]);
  const pluginPagesKept =
    pagesKeptFor === activeRunId &&
    threadPlugins.parts.some(({ blocks }) =>
      blocks.some(({ page }) => page !== null),
    );
  const [pluginFile, setPluginFile] = useState<OpenPluginFile | null>(null);
  const [pluginLarge, setPluginLarge] = useState<string | null>(null);
  const pluginLargeShown = pluginOfKey(threadPlugins.parts, pluginLarge);
  const pluginLargeGone = pluginLargeShown === null;
  useEffect(() => {
    if (pluginLargeGone) {
      setPluginLarge(null);
    }
  }, [pluginLargeGone]);
  const openPluginSettings = onOpenSettings
    ? (): void => {
        setPluginLarge(null);
        onOpenSettings('plugins');
      }
    : undefined;
  /** The plugin pressed in the line above the composer, until its tab has gone to it. */
  const [pluginPressed, setPluginPressed] = useState<string | null>(null);
  const openPlugin = useLatestCallback(
    (key: string): void => {
      if (activeRunId === null) {
        return;
      }
      if (pluginOfKey(threadPlugins.parts, key) !== null) {
        openInspector('plugins', key);
        return;
      }
      setPluginPressed(key);
      openInspector('plugins');
    },
    [activeRunId, openInspector, threadPlugins.parts],
  );
  const pluginRevealed = useLatestCallback(() => setPluginPressed(null), []);
  useEffect(() => setPluginPressed(null), [activeRunId]);
  const teamNotesRead = useRunTeamNotes(
    chatApi,
    activeRun?.teamId !== null && activeRun?.teamId !== undefined
      ? joinedRunId
      : null,
    arrived.teamNoteSeq,
    client,
  );
  const { notes: teamNotes, sheet: teamNotesSheet } = teamNotesRead;
  const latestShowArtifactResult = useMemo(
    () =>
      activeRunId === null
        ? arrived.artifactSeq
        : latestShowArtifactResultSeq(
            [...transcriptRows, ...arrivals],
            activeRunId,
            arrived.artifactSeq,
            (row) => arrived.ids.has(row.id),
          ),
    [transcriptRows, arrivals, activeRunId, arrived],
  );
  /** The open run's shared pages and the Share control's actions. */
  const artifactSharing = useArtifactSharing(
    apis.shares,
    joinedRunId,
    latestShowArtifactResult,
    client,
  );

  return {
    threadPlugins,
    teamNotes,
    pluginsOffline,
    openPlugin,
    pluginProjects,
    teamNotesRead,
    artifactsRead,
    outcomesRead,
    setPluginFile,
    setPluginLarge,
    openPluginSettings,
    pluginPressed,
    pluginRevealed,
    publishedArtifacts,
    timeline,
    jumpFromInspector,
    pullRequestOutcomes,
    teamNotesSheet,
    pluginLargeShown,
    pluginFile,
    artifactSharing,
    pluginPagesKept,
  };
}

export type ThreadProgressPart = ReturnType<typeof useThreadProgress>;
