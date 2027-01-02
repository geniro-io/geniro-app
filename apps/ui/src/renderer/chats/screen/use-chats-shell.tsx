import { useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useSideColumnHidden } from '../../components/side-column';
import { useLatestCallback } from '../../components/use-latest-callback';
import { useMediaQuery } from '../../components/use-media-query';
import { useNarrowViewport } from '../../components/use-narrow-viewport';
import { useWrittenRef } from '../../components/use-written-ref';
import { createDaemonApis } from '../../daemon-api';
import {
  type ListedProjectRef,
  useProjectRefs,
} from '../../projects/use-projects';
import { daemonSendTracer } from '../send-trace';
import { paneViewOf } from '../split-pane';
import { threadContextReaderOf } from '../thread-question-context';
import type { ThreadStartReader } from '../thread-start-card';
import type { TaskReader } from '../use-live-task';
import { useWindowSends } from '../use-window-sends';
import type { ChatsScreen } from './chats-screen';

const NO_PROJECTS: ListedProjectRef[] = [];

/** The screen itself: the daemon clients, the viewport and which of its columns shows. */
export function useChatsShell({ screen }: { screen: ChatsScreen }) {
  const { handle, client, hosted, split, active } = screen;

  const apis = useMemo(() => createDaemonApis(handle), [handle]);
  const sendTracer = useMemo(() => daemonSendTracer(apis), [apis]);
  useLayoutEffect(() => {
    sendTracer.committed();
  });
  const projectRefs = useProjectRefs(apis, client);
  const projects = projectRefs ?? NO_PROJECTS;
  const {
    chats: chatApi,
    agents: agentsApi,
    teams: teamApi,
    groups: groupApi,
    capabilities: capabilitiesApi,
    handoff: handoffApi,
  } = apis;
  const threadContext = useMemo(
    () => threadContextReaderOf(apis.chats, handle),
    [apis, handle],
  );
  const taskReader = useMemo<TaskReader>(
    () => ({
      read: (taskId) => apis.tasks.readTask({ taskId }),
      onChanged: (listener) =>
        client.onTaskChanged((event) => listener(event.taskId)),
      onReconnect: (listener) => client.onReconnect(() => listener()),
    }),
    [apis, client],
  );
  const threadStartReader = useMemo<ThreadStartReader>(
    () => ({
      read: (startId) =>
        apis.commandCenter.readCommandCenterThreadStart({ startId }),
      onStartChanged: (listener) =>
        client.onCommandCenterChanged((event) => {
          if (event.reason === 'start') {
            listener(event.runIds);
          }
        }),
      onReconnect: (listener) => client.onReconnect(() => listener()),
    }),
    [apis, client],
  );

  /**
   * Whether the window is phone-width right now.
   *
   * The list, the transcript and (see `showAgentsPanel` below) the agents
   * panel are three fixed-width-or-more columns that only fit side by side
   * on a wide window — at phone width the list and the transcript are pages
   * of their own (`phoneListPage` below) and the panel is a drawer. See
   * `use-narrow-viewport.ts` for why this needs a JS read rather than a
   * `max-*:` class: the grid's own `gridTemplateColumns` further down is an
   * inline style, and an inline style always wins over a class targeting
   * the same property.
   */
  const hostedRef = useRef(hosted);
  useWrittenRef(hostedRef, hosted);
  const isHosted = hosted !== null;
  const ownSends = useWindowSends({
    client,
    scope: hosted?.queueScope ?? null,
    stored: split === null,
  });
  const sends = split?.sends ?? ownSends;
  const pane = useMemo(() => paneViewOf(split, isHosted), [split, isHosted]);
  /** The page is on screen and this pane has room on it. */
  const shown = active && !pane.hidden;
  const readsGroups = !isHosted || hosted.commandCenterManager === true;
  const phoneViewport = useNarrowViewport();
  const narrowViewport = phoneViewport && !isHosted;
  const tabletMatch = useMediaQuery('(max-width: 1100px)');
  const tabletViewport = tabletMatch && !narrowViewport;
  const [ownAutoHidden, setOwnAutoHidden] = useState(false);
  const [ownPinned, setOwnPinned] = useState(false);
  const listAutoHidden = split?.list.autoHidden ?? ownAutoHidden;
  const setListAutoHidden = split?.list.setAutoHidden ?? setOwnAutoHidden;
  const listPinned = split?.list.pinned ?? ownPinned;
  const setListPinned = split?.list.setPinned ?? setOwnPinned;
  const [listHiddenByUser, setListHiddenByUser] = useSideColumnHidden('chats');
  const [renameTarget, setRenameTarget] = useState<{
    runId: string;
    seq: number;
  } | null>(null);
  const renameSeqRef = useRef(0);
  const renameTaken = useLatestCallback((): void => setRenameTarget(null), []);
  const [composerSettingsRequest, setComposerSettingsRequest] = useState(0);
  const openComposerSettings = useLatestCallback(
    (): void => setComposerSettingsRequest((count) => count + 1),
    [],
  );
  const [renaming, setRenaming] = useState<string | null>(null);

  return {
    chatApi,
    teamApi,
    apis,
    hostedRef,
    isHosted,
    sends,
    pane,
    shown,
    narrowViewport,
    projects,
    groupApi,
    capabilitiesApi,
    readsGroups,
    projectRefs,
    agentsApi,
    sendTracer,
    phoneViewport,
    listHiddenByUser,
    listPinned,
    tabletViewport,
    listAutoHidden,
    setListPinned,
    setListAutoHidden,
    setListHiddenByUser,
    handoffApi,
    renaming,
    renameTarget,
    renameTaken,
    setRenameTarget,
    renameSeqRef,
    openComposerSettings,
    composerSettingsRequest,
    setRenaming,
    taskReader,
    threadStartReader,
    threadContext,
  };
}

export type ChatsShellPart = ReturnType<typeof useChatsShell>;
