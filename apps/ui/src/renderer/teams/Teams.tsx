import { useRef } from 'react';

import { LoadingState } from '../components/load-state';
import { useWrittenRef } from '../components/use-written-ref';
import { OpenTeamPage } from './screen/open-team-page';
import { TeamOpeningPage } from './screen/team-opening-page';
import type { TeamsLater } from './screen/teams-later';
import { TeamsLibraryPage } from './screen/teams-library-page';
import type { TeamsScreen, TeamsScreenInput } from './screen/teams-screen';
import { useMemberSettings } from './screen/use-member-settings';
import { useOpenTeamFile } from './screen/use-open-team-file';
import { useTeamBackEntries } from './screen/use-team-back-entries';
import { useTeamChats } from './screen/use-team-chats';
import { useTeamDialogs } from './screen/use-team-dialogs';
import { useTeamEdits } from './screen/use-team-edits';
import { useTeamFacts } from './screen/use-team-facts';
import { useTeamFit } from './screen/use-team-fit';
import { useTeamLeaving } from './screen/use-team-leaving';
import { useTeamLibraryActions } from './screen/use-team-library-actions';
import { useTeamLoading } from './screen/use-team-loading';
import { useTeamPageState } from './screen/use-team-page-state';
import { useTeamReadBack } from './screen/use-team-read-back';
import { useTeamSaving } from './screen/use-team-saving';

/**
 * The Teams page: compose a team of members — who takes the first message,
 * what each does, which instruction blocks reach whom, and the stages a run
 * walks — backed by the daemon's YAML library (`*.team.yaml`, the source of
 * truth). Every member may call every other; nothing is wired. Runs start from
 * the Chats page.
 */
export function Teams({
  handle,
  client,
  active = true,
  firstLaunch = null,
  onFirstLaunchHandled,
  openRequest = null,
  onOpenRequestHandled,
  onTeamShown,
  onSectionShown,
  onOpenSettings,
  onOpenMcpServers,
  onOpenProject,
  onOpenThread,
  onOpenAgent,
  onOpenKnowledge,
  homeSignal = 0,
}: TeamsScreenInput): React.JSX.Element {
  const screen: TeamsScreen = {
    handle,
    client,
    active,
    firstLaunch,
    onFirstLaunchHandled,
    openRequest,
    onOpenRequestHandled,
    onTeamShown,
    onSectionShown,
    onOpenSettings,
    onOpenMcpServers,
    onOpenProject,
    onOpenThread,
    onOpenAgent,
    onOpenKnowledge,
    homeSignal,
  };
  const later = useRef<TeamsLater>(null as never);
  const teamFile = useOpenTeamFile({ screen });
  const pageState = useTeamPageState({ screen, teamFile, later });
  const teamFacts = useTeamFacts({ screen, teamFile, pageState });
  const loadingParts = useTeamLoading({ screen, teamFile, pageState, later });
  const savingParts = useTeamSaving({
    screen,
    teamFile,
    pageState,
    loadingParts,
    later,
  });
  const readBackParts = useTeamReadBack({
    screen,
    teamFile,
    pageState,
    loadingParts,
    savingParts,
  });
  const leavingParts = useTeamLeaving({
    teamFile,
    pageState,
    loadingParts,
    savingParts,
    later,
  });
  const chatParts = useTeamChats({ screen, teamFile, pageState, loadingParts });
  const fitParts = useTeamFit({ screen, teamFile, teamFacts });
  const libraryParts = useTeamLibraryActions({
    screen,
    teamFile,
    pageState,
    loadingParts,
    savingParts,
    leavingParts,
    chatParts,
    fitParts,
  });
  const editParts = useTeamEdits({
    teamFile,
    pageState,
    teamFacts,
    savingParts,
  });
  const memberParts = useMemberSettings({
    screen,
    teamFile,
    pageState,
    loadingParts,
    savingParts,
    editParts,
  });
  const backParts = useTeamBackEntries({
    screen,
    teamFile,
    pageState,
    loadingParts,
    leavingParts,
    editParts,
  });
  const dialogParts = useTeamDialogs({
    screen,
    teamFile,
    pageState,
    teamFacts,
    loadingParts,
    leavingParts,
    libraryParts,
  });
  useWrittenRef(later, {
    reloadAfterChatTurn: readBackParts.reloadAfterChatTurn,
    readBack: readBackParts.readBack,
    pendingTexts: savingParts.pendingTexts,
    markSaved: savingParts.markSaved,
    editTeam: editParts.editTeam,
  });
  const { team } = teamFile;
  const { opening, opened } = pageState;

  if (!handle) {
    return <LoadingState>Connecting to the daemon…</LoadingState>;
  }

  if (team === null && opening !== null) {
    return (
      <TeamOpeningPage
        teamFile={teamFile}
        pageState={pageState}
        teamFacts={teamFacts}
        loadingParts={loadingParts}
        leavingParts={leavingParts}
        backParts={backParts}
        dialogParts={dialogParts}
        opening={opening}
      />
    );
  }

  if (team === null || opened === null) {
    return (
      <TeamsLibraryPage
        screen={screen}
        teamFile={teamFile}
        pageState={pageState}
        teamFacts={teamFacts}
        loadingParts={loadingParts}
        libraryParts={libraryParts}
        dialogParts={dialogParts}
      />
    );
  }

  return (
    <OpenTeamPage
      screen={screen}
      teamFile={teamFile}
      pageState={pageState}
      teamFacts={teamFacts}
      loadingParts={loadingParts}
      savingParts={savingParts}
      readBackParts={readBackParts}
      leavingParts={leavingParts}
      chatParts={chatParts}
      fitParts={fitParts}
      libraryParts={libraryParts}
      editParts={editParts}
      memberParts={memberParts}
      backParts={backParts}
      dialogParts={dialogParts}
      team={team}
      opened={opened}
    />
  );
}
