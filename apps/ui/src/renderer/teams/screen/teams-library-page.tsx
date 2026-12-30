import { useMemo } from 'react';

import { NewTeamDialog } from '../../agents/new-team-dialog';
import { type LiveValue, useLiveValue } from '../../components/live-value';
import type { createDaemonApis } from '../../daemon-api';
import type { DaemonClient } from '../../daemon-client';
import { useProjectRefsRead } from '../../projects/use-projects';
import { FirstTeamDialog } from '../first-team-dialog';
import { baseReturnsWithout } from '../library-bands';
import { isUnreadable, type LibraryEntry } from '../library-order';
import { TeamsLibrary } from '../teams-library';
import { useLibraryHealth } from '../use-team-health';
import type { TeamsScreen } from './teams-screen';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamDialogsPart } from './use-team-dialogs';
import type { TeamFactsPart } from './use-team-facts';
import type { TeamLibraryActionsPart } from './use-team-library-actions';
import type { TeamLoadingPart } from './use-team-loading';
import type { TeamPageStatePart } from './use-team-page-state';

/**
 * The library, reading the list and each team's setup itself: the open
 * team's page never redraws for a re-read of the library or of the projects.
 */
function LiveTeamsLibrary({
  apis,
  client,
  active,
  library,
  ...page
}: {
  apis: ReturnType<typeof createDaemonApis> | null;
  client: DaemonClient | null;
  active: boolean;
  library: LiveValue<LibraryEntry[] | null>;
} & Omit<
  React.ComponentProps<typeof TeamsLibrary>,
  | 'entries'
  | 'projects'
  | 'projectsError'
  | 'onRetryProjects'
  | 'healthOf'
  | 'healthPending'
  | 'healthUnread'
  | 'onRetryHealth'
>): React.JSX.Element {
  const entries = useLiveValue(library);
  const slugs = useMemo(
    () =>
      (entries ?? [])
        .filter((entry) => !isUnreadable(entry))
        .map((entry) => entry.slug),
    [entries],
  );
  const { byTeam, pending, unread, retry } = useLibraryHealth(apis, slugs, {
    active,
    signInEvents: client,
  });
  const projectRead = useProjectRefsRead(apis, client);
  const healthOf = useMemo(() => (slug: string) => byTeam.get(slug), [byTeam]);
  return (
    <TeamsLibrary
      entries={entries}
      projects={projectRead.projects ?? undefined}
      projectsError={projectRead.error}
      onRetryProjects={projectRead.reload}
      healthOf={healthOf}
      healthPending={pending}
      healthUnread={unread}
      onRetryHealth={retry}
      {...page}
    />
  );
}

/** The list of teams. */
export function TeamsLibraryPage({
  screen,
  teamFile,
  pageState,
  teamFacts,
  loadingParts,
  libraryParts,
  dialogParts,
}: {
  screen: TeamsScreen;
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  teamFacts: TeamFactsPart;
  loadingParts: TeamLoadingPart;
  libraryParts: TeamLibraryActionsPart;
  dialogParts: TeamDialogsPart;
}): React.JSX.Element {
  const { client, active, onOpenAgent } = screen;
  const { apis, library, api } = teamFile;
  const {
    createOpen,
    teamDelete,
    librarySearch,
    setCreateOpen,
    setNewAgentOpen,
  } = pageState;
  const { savedAgents, projects } = teamFacts;
  const {
    error,
    refreshList,
    openTeam,
    setError,
    newTeam,
    firstTeam,
    firstTeamMade,
  } = loadingParts;
  const { importTeam, startFirstTeam, closeFirstTeam } = libraryParts;
  const { newAgentDialog, importDialog, deleteDialog } = dialogParts;
  return (
    <>
      <LiveTeamsLibrary
        apis={apis}
        client={client}
        active={active}
        library={library}
        error={createOpen || teamDelete.question !== null ? null : error}
        onRetry={() => void refreshList()}
        query={librarySearch}
        onOpen={(slug) => void openTeam(slug)}
        onDelete={(entry) => {
          setError(null);
          void teamDelete.ask({
            slug: entry.slug,
            name: entry.name,
            nameUsable: !isUnreadable(entry) || entry.nameUsable,
            basedOn:
              entry.basedOn === null
                ? null
                : (library.get()?.find((other) => other.slug === entry.basedOn)
                    ?.name ?? entry.basedOn),
            project:
              projects.find(({ id }) => id === entry.projectId)?.name ?? null,
            baseReturns: baseReturnsWithout(
              entry.slug,
              projects,
              library.get() ?? [],
            ),
          });
        }}
        deleteAsking={teamDelete.asking}
        onDeleteDropped={teamDelete.drop}
        onNew={newTeam}
        onImport={() => void importTeam()}
      />

      {!createOpen || api === null ? null : (
        <NewTeamDialog
          api={api}
          saved={savedAgents}
          projects={projects}
          onClose={() => setCreateOpen(false)}
          onCreated={(slug) => {
            setCreateOpen(false);
            void openTeam(slug);
          }}
          onNewAgent={() => {
            setCreateOpen(false);
            setNewAgentOpen(true);
          }}
        />
      )}
      {firstTeam === null ? null : (
        <FirstTeamDialog
          brief={firstTeam.brief}
          earlier={firstTeam.teamMethod}
          teamMade={firstTeamMade !== null}
          onStart={startFirstTeam}
          onClose={closeFirstTeam}
        />
      )}
      {newAgentDialog((wire) => onOpenAgent?.(wire.id))}
      {importDialog}
      {deleteDialog}
    </>
  );
}
