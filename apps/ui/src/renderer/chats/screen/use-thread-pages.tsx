import { useMemo, useState } from 'react';

import { isRemoteRuntime } from '../../remote/remote-session';
import { artifactsFrom } from '../artifact-payload';
import { withAnchors } from '../history-anchors';
import { namedByProcess } from '../named-by-process';
import {
  type ArtifactAnswersStore,
  artifactAnswersStore,
  type ArtifactUrlBuilder,
  artifactUrlBuilder,
} from '../published-artifact';
import { type AgentMcpScope, mcpScopeKey } from '../use-agent-mcp';
import { useRunProcesses } from '../use-run-processes';
import { useRunWaterfall } from '../use-run-waterfall';
import type { ChatsScreen } from './chats-screen';
import type { AgentRosterPart } from './use-agent-roster';
import type { ChatsShellPart } from './use-chats-shell';
import type { InspectorPanelPart } from './use-inspector-panel';
import type { OpenRunPart } from './use-open-run';
import type { RequestCardsPart } from './use-request-cards';
import type { ThreadSearchPart } from './use-thread-search';

/** Published pages, the in-app browser and the two run popups. */
export function useThreadPages({
  screen,
  shell,
  openRun,
  threadSearch,
  requestCards,
  inspector,
  rosterParts,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  openRun: OpenRunPart;
  threadSearch: ThreadSearchPart;
  requestCards: RequestCardsPart;
  inspector: InspectorPanelPart;
  rosterParts: AgentRosterPart;
}) {
  const { handle } = screen;
  const { apis, isHosted, narrowViewport, pane } = shell;
  const { activeRunId } = openRun;
  const { activeRun } = threadSearch;
  const { transcriptRows, runState } = requestCards;
  const { inspectorOpen, runPopupShown } = inspector;
  const { agents } = rosterParts;

  /** The pages this thread has published to claude.ai, newest first. */
  const artifacts = useMemo(
    () => artifactsFrom(withAnchors(transcriptRows, runState.artifactRows)),
    [transcriptRows, runState.artifactRows],
  );
  /**
   * How a published page is addressed on the daemon.
   *
   * Stable per (launch handle, run) for the reason `loadAttachment` is: it goes
   * into a context every memoized row below reads, so a fresh identity per
   * render would re-render the whole transcript at streamed-token rate.
   *
   * The KEY rides the query because an `<iframe src>` cannot carry a bearer
   * header — see the daemon's `ArtifactsController` for why that is safe.
   */
  const artifactUrl = useMemo<ArtifactUrlBuilder | null>(() => {
    if (activeRunId === null) {
      return null;
    }
    return artifactUrlBuilder(handle, activeRunId);
  }, [activeRunId, handle]);
  const artifactAnswers = useMemo<ArtifactAnswersStore | null>(
    () =>
      activeRunId === null
        ? null
        : artifactAnswersStore(apis.chats, activeRunId),
    [activeRunId, apis.chats],
  );
  /**
   * The agents panel stands beside every open chat — there is nothing to open
   * and nothing to close, so this is just "is a chat open".
   *
   * It used to be a toggle, off by default, with a header button and a close
   * control of its own; a published artifact even sprang it open, on a
   * baseline taken from the replay so a re-opened thread would not. All of
   * that was machinery for deciding when to show a panel that turned out to be
   * wanted always.
   *
   * Putting it away is the PANEL's own business now, not this flag's: it folds
   * to a rail it can be reopened from, so the column is always there and the
   * control never has to be hosted anywhere else. See `collapsed` in
   * `agents-panel.tsx`.
   *
   * This is the COLUMN, so it is withheld at phone width, where the screen
   * shows one page at a time and has no room for a second column. The panel
   * itself is NOT withheld there any more: it moves into a drawer of its own
   * ({@link showPanelDrawer}). It was withheld outright for a release, on a
   * comment claiming "nothing here is lost", and that was simply wrong —
   * the artifacts, the pull requests, the delegates, the task lists, the
   * timeline and the thread search are reachable from nowhere else, so on a
   * phone they were reachable from nowhere at all. Reported as "I don't see
   * how to open right sidebar".
   */
  /**
   * The chat's in-app browser: its column, globe and link handling. Never on a
   * paired device (the browser runs on the Mac) and never on a hosted screen.
   */
  const browserEnabled =
    activeRunId !== null && !isHosted && !isRemoteRuntime();
  /** One browser stands beside the page, the active half's. */
  const browserShown = browserEnabled && pane.ownsColumns;
  const browserTrack = browserEnabled && !narrowViewport ? ' auto' : '';
  /**
   * The agents panel's MCP rows. The folder is the RUN's, never the composer's
   * `folder` — the panel describes the run being viewed, and those diverge the
   * moment the user picks a different folder for their next chat.
   *
   * Only asked while the panel is open: the read health-checks, which launches
   * the user's own MCP servers, and doing that for a panel nobody opened would
   * be a background cost with no reader.
   *
   * "Open" includes the phone's DRAWER. Gated on the desktop column alone, the
   * scopes would always be empty at phone width, and the MCP dialog there
   * would show a lone "MCP · Not checked" row whose Reconnect re-runs the same
   * empty read.
   */
  const mcpScopes = useMemo((): AgentMcpScope[] => {
    if (!inspectorOpen) {
      return [];
    }
    // DEDUPED by (CLI, config directory): several nodes routinely share one
    // pair, and each distinct pair costs a health check — which launches the
    // user's own MCP servers — so asking once per node would multiply that by
    // the width of the graph for answers that are identical.
    const byKey = new Map<string, AgentMcpScope>();
    for (const agent of agents) {
      if (agent.agent === null) {
        continue;
      }
      // Every POOL member too: each is its own CLI under its own profile, and
      // the card's MCP dialog switches between them.
      for (const scope of [
        { agent: agent.agent, configDir: agent.configDir },
        ...(agent.pool ?? []).map((member) => ({
          agent: member.agent,
          configDir: member.configDir,
        })),
      ] satisfies AgentMcpScope[]) {
        byKey.set(mcpScopeKey(scope), scope);
      }
    }
    return [...byKey.values()];
  }, [inspectorOpen, agents]);
  /**
   * Whether the Agents tab's Processes section is on screen, as the panel
   * reports it. Held here only to decide which reads to pay for.
   */
  const [processesShown, setProcessesShown] = useState(false);
  /**
   * This run folded into money, order and timing — read only while its popup
   * is open, for `mcpScopes`' reason above: the daemon walks the run's whole
   * spine to answer. Each opening reads it afresh.
   */
  const runWaterfall = useRunWaterfall(
    apis,
    activeRun?.id ?? null,
    runPopupShown === 'waterfall',
  );
  /** The thread's live processes, polled while its popup or its section shows them. */
  const runProcesses = useRunProcesses(
    apis,
    activeRun?.id ?? null,
    processesShown || runPopupShown === 'processes',
  );
  const { data, error, reread, rereading } = runProcesses;
  const namedProcesses = useMemo(
    () => namedByProcess({ data, error, reread, rereading }),
    [data, error, reread, rereading],
  );

  return {
    mcpScopes,
    browserEnabled,
    browserShown,
    artifacts,
    runProcesses,
    namedProcesses,
    setProcessesShown,
    runWaterfall,
    artifactUrl,
    artifactAnswers,
    browserTrack,
  };
}

export type ThreadPagesPart = ReturnType<typeof useThreadPages>;
