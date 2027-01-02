import { useMemo, useRef, useState } from 'react';

import type { ProfileColor } from '../../shared/contracts';
import { useSavedAgents } from '../agents/use-saved-agents';
import { CHANGELOG } from '../changelog/changelog-data';
import { useWhatsNew } from '../changelog/use-whats-new';
import { useMachinePlacesRead } from '../chats/machine-places';
import { pluginPageUrlOf } from '../chats/plugin-page-url';
import type { BoardWait } from '../command-center/board-attention';
import { createInboxStore, useNeedsYou } from '../command-center/inbox-store';
import type { ActivityPage } from '../components/activity-button';
import { useLatestCallback } from '../components/use-latest-callback';
import { useReadNow } from '../components/use-read-now';
import { createDaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { useHeldRuns } from '../held-runs/use-held-runs';
import { isRemoteRuntime } from '../remote/remote-session';
import {
  type TerminalPlace,
  useTerminalTabs,
} from '../terminal/use-terminal-tabs';
import { useUpdateState } from '../updates/use-update-state';
import { useAgentSlots } from '../use-agent-slots';
import { useAppProcesses } from '../use-app-processes';
import { useAgentIdentities, useCapabilities } from '../use-capabilities';
import type { WindowStatePart } from './use-window-state';

async function readDaemonLaunch(): Promise<string | null> {
  return (await window.geniro.getDaemonHandle())?.startedAt ?? null;
}

/** What the shell holds for every page: clients, agents, updates, waits. */
export function useShellData({
  windowState,
}: {
  windowState: WindowStatePart;
}) {
  const { handle, narrowViewport } = windowState;

  const terminals = useTerminalTabs();
  /** The open thread's folder, reported up by `Chats` — where a new terminal starts. */
  const [chatFolder, setChatFolder] = useState<TerminalPlace | null>(null);
  const update = useUpdateState();
  const whatsNew = useWhatsNew(CHANGELOG);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideSettled, setGuideSettled] = useState(false);
  const guideCheckedRef = useRef(false);
  const clientRef = useRef<DaemonClient | null>(null);
  // One set of clients per launch handle. Built here rather than inside the
  // panel so a toggle does not construct five API objects, and so the UI error
  // reporter below can share them.
  const apis = useMemo(
    () => (handle ? createDaemonApis(handle) : null),
    [handle],
  );
  const pluginPageUrl = useMemo(
    () => (handle ? pluginPageUrlOf(handle) : null),
    [handle],
  );
  const client = useReadNow(() => clientRef.current);
  const heldRuns = useHeldRuns(apis, client, readDaemonLaunch);
  const savedAgents = useSavedAgents(apis?.agentLibrary ?? null);
  const machinePlaces = useMachinePlacesRead(apis?.machines ?? null, client);
  // What waits on the user is read once, for every screen, by InboxHost into
  // this store: only the places that draw it redraw with it, never the shell.
  const [inbox] = useState(createInboxStore);
  const [groupColors, setGroupColors] = useState<
    ReadonlyMap<string, ProfileColor>
  >(() => new Map());
  const needsYou = useNeedsYou(inbox);
  const [boardWaits, setBoardWaits] = useState<ReadonlyMap<
    string,
    BoardWait
  > | null>(null);
  const [awaitingReply, setAwaitingReply] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // The app's ONE capabilities read, provided around every view — the whole
  // answer, and the agent identities out of it — so no screen reads it again.
  const capabilities = useCapabilities(apis?.capabilities ?? null);
  const loadAvatarImage = useLatestCallback(
    async (id: string): Promise<string> => {
      if (apis === null) {
        throw new Error('daemon unavailable');
      }
      return (await apis.teams.getTeamAvatar({ id })).dataUri;
    },
    [apis],
  );
  const uploadAvatarCrop = useLatestCallback(
    async (cropOf: string, data: string): Promise<void> => {
      if (apis === null) {
        throw new Error('daemon unavailable');
      }
      await apis.teams.uploadTeamAvatar({
        uploadTeamAvatarDto: { data, cropOf },
      });
    },
    [apis],
  );
  /** Whether the title bar's Activity panel is open — the only time it polls. */
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityPage, setActivityPage] = useState<ActivityPage>('top');
  const appProcesses = useAppProcesses(apis, activityOpen);
  const agentSlots = useAgentSlots(
    narrowViewport ? null : apis,
    narrowViewport ? null : client,
  );
  const agentIdentities = useAgentIdentities(capabilities.capabilities);
  const remote = isRemoteRuntime();

  return {
    remote,
    apis,
    clientRef,
    client,
    capabilities,
    setGuideOpen,
    guideCheckedRef,
    whatsNew,
    setGuideSettled,
    guideSettled,
    guideOpen,
    inbox,
    terminals,
    chatFolder,
    activityOpen,
    activityPage,
    agentIdentities,
    needsYou,
    update,
    setActivityOpen,
    setActivityPage,
    appProcesses,
    agentSlots,
    boardWaits,
    awaitingReply,
    setChatFolder,
    setBoardWaits,
    setGroupColors,
    setAwaitingReply,
    heldRuns,
    loadAvatarImage,
    uploadAvatarCrop,
    groupColors,
    pluginPageUrl,
    savedAgents,
    machinePlaces,
  };
}

export type ShellDataPart = ReturnType<typeof useShellData>;
