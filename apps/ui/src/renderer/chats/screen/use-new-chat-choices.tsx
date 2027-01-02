import { useEffect, useState } from 'react';

import {
  CLI_KINDS,
  type CliDetection,
  type CliKind,
  type ConfigProfile,
  type FastAction,
  type RunConfig,
} from '../../../shared/contracts';
import { useSavedAgents } from '../../agents/use-saved-agents';
import {
  useOwnLiveValue,
  useSettledLiveValue,
} from '../../components/live-value';
import { useTeamLibrary } from '../../teams/use-team-library';
import {
  savedAgentIdOf,
  targetAgentKind,
  teamSlugOf,
} from '../composer-values';
import { useMachinePlaces } from '../machine-places';
import type { SendFailure } from '../send-failure';
import type { MergedSessions } from '../session-search';
import { agentAppsOf } from '../target-options';
import { useAnsweredRequests } from '../use-answered-requests';
import { useNewChatPlacing } from '../use-new-chat-place';
import type { ChatsScreen } from './chats-screen';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';

/**
 * A follow-up typed while the agent was still working. It carries its images
 * alongside its text so nothing is lost between queueing and sending.
 *
 * The `id` is what every other site addresses the message BY. Object identity
 * cannot do it: editing mints a new object, so an identity filter written
 * against the pre-edit object silently matches nothing and the message is sent
 * a second time. An index cannot do it either: the drain shifts the array while
 * a send is in flight, so an index captured at render time addresses a
 * different message by the time the user clicks.
 */
/**
 * The panel's pull-request list for a run that has no folder, or none read yet.
 * Module scope so its identity is stable — a fresh `[]` per render would be a
 * changed prop on every keystroke in the composer.
 */

/**
 * How long the session search waits for typing to stop.
 *
 * The ask is not a filter over rows the renderer already holds — the daemon
 * reads the conversations themselves, and for cursor it spawns a process.
 * Measured at ~900ms for a term matching nothing across a 3,029-session claude
 * profile, so a request per keystroke would queue work the user has already
 * typed past.
 */
const SESSION_SEARCH_DEBOUNCE_MS = 350;

/** What a new chat starts with: its worker, model, folder and project, and what the lists offer for them. */
export function useNewChatChoices({
  screen,
  shell,
  composerDrafts,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
}) {
  const { active, boardWaits } = screen;
  const { teamApi, apis, projects } = shell;
  const { composerMemory } = composerDrafts;

  const {
    target,
    setTarget,
    agentPicks,
    setAgentPicks,
    approvalMode,
    setApprovalMode,
    remembered,
    autoCompactPercent,
    setAutoCompactPercent,
    folder,
    setFolder,
    appliedConfig,
    setAppliedConfig,
    composerProject,
    setComposerProject,
    chosenPlace,
    setChosenPlace,
  } = shell.sends.newChat;
  // The team library is editable on the Teams page while this tab stays
  // mounted (hidden), so it is read every time the tab becomes visible.
  const {
    teams,
    fullNames: fullTeamNames,
    loaded: teamsLoaded,
  } = useTeamLibrary(teamApi, { enabled: active });
  // The "continue a session" picker. Its agent is its OWN — someone looking for
  // an old cursor thread should not have to change what the composer is
  // pointed at first, and picking one sets the composer from the session
  // anyway.
  const [sessionPickerOpen, setSessionPickerOpen] = useState(false);
  const [sessionAgent, setSessionAgent] = useState<CliKind>(CLI_KINDS[0]!);
  const [sessionListing, setSessionListing] = useState<MergedSessions | null>(
    null,
  );
  /**
   * What is in the search box, and the value the daemon has been asked about.
   *
   * TWO pieces of state and not one, because the search is now a question put
   * to the daemon — it reads the conversations themselves — and one request per
   * keystroke would spawn a cursor process per keystroke. The box stays
   * instant; the ask lands once typing pauses.
   */
  const sessionQuery = useOwnLiveValue('');
  const sessionQueryAsked = useSettledLiveValue(
    sessionQuery,
    SESSION_SEARCH_DEBOUNCE_MS,
  );
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionsAsk, setSessionsAsk] = useState(0);
  /** The strip's plain sentence for a send that failed, with its technical text and whether Retry can resend the composer. */
  const [sendFailure, setSendFailure] = useState<
    (SendFailure & { box: string; retry: boolean }) | null
  >(null);
  const { sendAttempts } = composerMemory;
  const { pendingSends } = shell.sends;
  const { openWaits, replyTo } = useAnsweredRequests(boardWaits);
  const [resumingSessionId, setResumingSessionId] = useState<string | null>(
    null,
  );
  // Both from `composer-values.ts`: a team target has no CLI of its own, so
  // which key its model is remembered under is a rule, and an invariant held by
  // two copies is one edit from being false.
  const teamSlug = teamSlugOf(target);
  const savedAgentId = savedAgentIdOf(target);
  const savedAgents = useSavedAgents(apis.agentLibrary, { enabled: active });
  const savedAgent =
    savedAgents.agents.find((entry) => entry.id === savedAgentId) ?? null;
  const agentKind =
    savedAgent === null ? targetAgentKind(target) : savedAgent.agent.agent;
  const places = useMachinePlaces();
  const placing = useNewChatPlacing({
    target,
    chosen: chosenPlace,
    onChosen: setChosenPlace,
    savedAgent,
    project:
      projects.find(({ id }) => id === composerProject.projectId)?.location ??
      null,
    agents: agentAppsOf(target, { agents: savedAgents.agents, teams }),
  });
  const ownPicks =
    agentPicks !== null && agentPicks.id === savedAgentId ? agentPicks : null;
  /**
   * Per-CLI detection, or null until the probe answers. Null means UNKNOWN and
   * is rendered as "everything is offered" — refusing agents while the probe
   * is still running would flicker a working CLI out of the picker on launch.
   */
  const [cliDetections, setCliDetections] = useState<CliDetection[] | null>(
    null,
  );
  // Per CLI, so switching agents restores that agent's own picks: models,
  // levels, windows and profile folders are each one CLI's own vocabulary.
  const {
    picks: {
      lastModels: models,
      lastEfforts: efforts,
      lastContextWindows: contextWindows,
      lastModelParameters: modelParameters,
      configDirs,
      recentConfigDirs: recentConfigDirsByAgent,
    },
    edit: editPicks,
    startRead: startPicksRead,
  } = remembered;
  // Recently used folders (persisted), surfaced as composer suggestion chips.
  const [recentFolders, setRecentFolders] = useState<string[]>([]);
  // OPTIONAL config directory (profile / account) for the NEXT new chat — the
  // CLI's own is the normal state,
  // and like the folder above it is remembered only as the picker's default;
  // the run records its own at creation and can never change it afterwards.
  /** This composer's own default — the derived form every read site below uses. */
  const configDir = configDirs[agentKind] ?? null;
  /** This composer's own recents — the derived form every read site below uses. */
  const recentConfigDirs = recentConfigDirsByAgent[agentKind] ?? [];
  /**
   * The user's NAMED agent configurations, kept in Settings → the claude card.
   *
   * Read here only so the config-directory pickers can wear each one's COLOUR
   * as a left border on its row. Nothing in this screen writes them — Settings
   * owns that — so this is a snapshot, re-taken whenever this screen comes
   * back into view (beside the fast actions): a rename made in Settings shows
   * on return, while one made with this screen on display waits for the next
   * visit. Never per render — a colour is recognition, not state a turn
   * depends on, and re-reading settings.json to keep a border current by the
   * frame would cost more than the border is worth.
   */
  const [configProfiles, setConfigProfiles] = useState<ConfigProfile[]>([]);
  /**
   * The user's saved new-chat setups, and the dialog that manages them.
   *
   * A configuration is a bundle of COMPOSER state, so it is owned here rather
   * than in the picker: applying one moves this screen's own chips, and the
   * branch switch it may perform reports through this screen's notice strip.
   * They are editable on the Settings screen as well, which is why the list is
   * re-read whenever this tab becomes visible again.
   */
  const [runConfigs, setRunConfigs] = useState<RunConfig[]>([]);
  const [runConfigsLoaded, setRunConfigsLoaded] = useState(false);
  const [settingsRead, setSettingsRead] = useState(false);
  // Written only once the folder is known: before that it would name none.
  useEffect(() => {
    if (!settingsRead) {
      return;
    }
    composerMemory.keepProject(
      composerProject.source === 'folder'
        ? null
        : {
            projectId: composerProject.projectId,
            source: composerProject.source,
            folder,
          },
    );
  }, [composerMemory, settingsRead, composerProject, folder]);
  const [runConfigPickerOpen, setRunConfigPickerOpen] = useState(false);
  /** Whether the dialog opens on the LIST or straight into a new entry. */
  const [runConfigPickerMode, setRunConfigPickerMode] = useState<
    'list' | 'new'
  >('list');
  /**
   * Why a configuration's branch was not taken. Its own state rather than
   * `error`: it is a partial success — the rest of the configuration applied —
   * and it is reported through the composer's notice strip, in amber.
   */
  const [runConfigBranchNotice, setRunConfigBranchNotice] = useState<{
    cwd: string;
    message: string;
  } | null>(null);
  /**
   * The user's fast actions — read here rather than in the bar, because the
   * composer is what a press writes into and this screen already owns that
   * text. Editing them lives in Settings; this side only reads.
   */
  const [fastActions, setFastActions] = useState<FastAction[]>([]);

  return {
    sendAttempts,
    pendingSends,
    setSendFailure,
    sendFailure,
    teamSlug,
    savedAgents,
    savedAgentId,
    teamsLoaded,
    teams,
    fullTeamNames,
    savedAgent,
    setTarget,
    setAgentPicks,
    setApprovalMode,
    editPicks,
    setAutoCompactPercent,
    agentKind,
    sessionAgent,
    configDirs,
    recentConfigDirsByAgent,
    configProfiles,
    sessionPickerOpen,
    sessionQuery,
    folder,
    setFolder,
    setRunConfigs,
    setRunConfigsLoaded,
    setRecentFolders,
    startPicksRead,
    setFastActions,
    setConfigProfiles,
    setSettingsRead,
    setComposerProject,
    setCliDetections,
    recentFolders,
    composerProject,
    efforts,
    models,
    modelParameters,
    contextWindows,
    autoCompactPercent,
    approvalMode,
    configDir,
    setAppliedConfig,
    settingsRead,
    setSessionsLoading,
    setSessionsError,
    sessionQueryAsked,
    setSessionListing,
    sessionsAsk,
    setResumingSessionId,
    setSessionPickerOpen,
    replyTo,
    ownPicks,
    target,
    runConfigs,
    setRunConfigBranchNotice,
    setRunConfigPickerOpen,
    setRunConfigPickerMode,
    runConfigBranchNotice,
    cliDetections,
    openWaits,
    setSessionAgent,
    recentConfigDirs,
    fastActions,
    appliedConfig,
    runConfigPickerOpen,
    runConfigPickerMode,
    runConfigsLoaded,
    sessionListing,
    sessionsLoading,
    sessionsError,
    resumingSessionId,
    setSessionsAsk,
    places,
    placing,
  };
}

export type NewChatChoicesPart = ReturnType<typeof useNewChatChoices>;
