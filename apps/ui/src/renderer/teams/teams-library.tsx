import { Search, Users } from 'lucide-react';
import { useMemo } from 'react';

import { useProjectColors } from '../command-center/project-colors';
import { CREATE_PILL_ROOM, CreatePill } from '../components/create-pill';
import { EmptyState } from '../components/empty-state';
import { ErrorText } from '../components/error-text';
import { GroupBand } from '../components/group-band';
import {
  IMPORT_LABEL,
  LibraryHeader,
  LibraryImportAction,
  LibraryNewButton,
} from '../components/library-header';
import { type LiveValue, useLiveValue } from '../components/live-value';
import { DataState, LoadFailed } from '../components/load-state';
import { AvatarStack } from '../components/member-avatar';
import { PAGE_BODY_SCROLL } from '../components/page-header';
import { useProjectChoice } from '../components/project-filter';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/skeleton';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { plural } from '../plural';
import { isRemoteRuntime } from '../remote/remote-session';
import {
  libraryBands,
  type LibraryProject,
  searchOf,
  type TeamBandPlan,
  teamsOfProject,
} from './library-bands';
import { isUnreadable, type LibraryEntry } from './library-order';
import { ProjectDot } from './project-mark';
import { TeamRow } from './team-row';
import { TeamsDisplay, TeamsFilter } from './teams-view-controls';
import type { LibraryHealth } from './use-team-health';
import { useTeamsView } from './use-teams-view';

const NO_PROJECTS: readonly LibraryProject[] = [];
const NONE: readonly string[] = [];

/**
 * The Teams tab of the Agents section, one row a `*.team.yaml`: a team is a
 * band, and under it stand the team as it is everywhere and the projects it
 * differs in. `entries` is null until the first read lands, and is drawn in its
 * own order, narrowed by `query` and by what the page's filter holds.
 */
export function TeamsLibrary({
  entries,
  error,
  onRetry,
  query,
  projects,
  projectsError = null,
  onRetryProjects,
  onOpen,
  onDelete,
  deleteAsking = null,
  onDeleteDropped,
  onNew,
  onImport,
  healthOf,
  healthPending = false,
  healthUnread = NONE,
  onRetryHealth,
}: {
  entries: readonly LibraryEntry[] | null;
  error: string | null;
  onRetry?: () => void;
  /** What the search holds. */
  query: LiveValue<string>;
  /** Undefined until they are read. */
  projects?: readonly LibraryProject[];
  /** Why the projects could not be read. */
  projectsError?: string | null;
  onRetryProjects?: () => void;
  onOpen: (slug: string) => void;
  onDelete: (entry: LibraryEntry) => void;
  /** The slug of the team whose delete question is being read, or null. */
  deleteAsking?: string | null;
  onDeleteDropped?: () => void;
  onNew: () => void;
  onImport: () => void;
  /** The setup problems the daemon found for a team; undefined until it has read it. */
  healthOf?: (slug: string) => LibraryHealth | undefined;
  /** Some team's setup is still being read for the first time. */
  healthPending?: boolean;
  /** The slugs of the teams whose setup could not be read. */
  healthUnread?: readonly string[];
  onRetryHealth?: () => void;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  const known = projects ?? NO_PROJECTS;
  const search = useLiveValue(query).trim();
  const [view, onView] = useTeamsView();
  const { grouping, ordering, needsSetup, folded } = view;
  const choice = useProjectChoice(
    'geniro:teams-project',
    projects ?? null,
    projectsError !== null,
  );
  const { picked } = choice;
  const colors = useProjectColors(projects ?? null);
  const { bands, unknown } = useMemo(() => {
    const list = entries ?? [];
    const inProject =
      picked === null ? () => true : teamsOfProject(picked, list);
    const found = searchOf(list, known, search);
    const asked = (entry: LibraryEntry): boolean =>
      inProject(entry) && found(entry);
    return {
      bands: libraryBands(list, {
        projects: projects ?? null,
        grouping,
        ordering,
        shown: (entry) =>
          asked(entry) &&
          (!needsSetup ||
            isUnreadable(entry) ||
            (healthOf?.(entry.slug)?.count ?? 0) > 0),
      }),
      /** The teams the filter cannot tell about. */
      unknown: needsSetup
        ? list.filter(
            (entry) => healthUnread.includes(entry.slug) && asked(entry),
          )
        : [],
    };
  }, [
    entries,
    picked,
    projects,
    known,
    search,
    grouping,
    ordering,
    needsSetup,
    healthOf,
    healthUnread,
  ]);
  const hasTeams = entries === null || entries.length > 0;
  const newButton = <LibraryNewButton label="New team" onPress={onNew} />;
  const importAction = (
    <LibraryImportAction menuLabel="More team actions" onImport={onImport} />
  );
  const showAll = (): void => {
    choice.choose(null);
    onView({ needsSetup: false });
  };
  const loading =
    choice.pending ||
    (entries !== null &&
      projects === undefined &&
      projectsError === null &&
      entries.some(({ projectId }) => projectId !== null)) ||
    (needsSetup && healthPending);
  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <LibraryHeader
        view="teams"
        actions={
          hasTeams ? (
            <>
              {narrow ? null : newButton}
              {importAction}
            </>
          ) : isRemoteRuntime() ? (
            importAction
          ) : null
        }
        search={{ query, label: 'Search teams' }}
        filter={
          hasTeams ? (
            <>
              <TeamsFilter
                projects={known}
                picked={picked}
                colors={colors}
                needsSetup={needsSetup}
                onProject={choice.choose}
                onNeedsSetup={(next) => onView({ needsSetup: next })}
              />
              <TeamsDisplay view={view} onView={onView} />
            </>
          ) : undefined
        }
      />
      {hasTeams ? <CreatePill label="New team" onPress={onNew} /> : null}
      <div className={PAGE_BODY_SCROLL}>
        <div
          className={cn(
            'flex min-h-full flex-col px-[8px] pt-[8px] pb-[40px] max-sm:px-0 max-sm:pt-0',
            CREATE_PILL_ROOM,
          )}>
          {error && entries !== null ? (
            <ErrorText className="px-[12px] pb-[8px] max-sm:px-[16px] max-sm:pt-[8px]">
              {error}
            </ErrorText>
          ) : null}
          {choice.unread && entries !== null ? (
            <LoadFailed
              layout="inline"
              className="px-[12px] pb-[8px] max-sm:px-[16px] max-sm:pt-[8px]"
              what="the projects, so every team is listed"
              message={projectsError ?? ''}
              onRetry={onRetryProjects}
            />
          ) : null}
          {unknown.length > 0 && !loading ? (
            <LoadFailed
              layout="inline"
              className="px-[12px] pb-[8px] max-sm:px-[16px] max-sm:pt-[8px]"
              what={`whether ${
                unknown.length === 1
                  ? unknown[0]!.name
                  : plural(unknown.length, 'other team')
              } need${unknown.length === 1 ? 's' : ''} setup`}
              onRetry={onRetryHealth}
            />
          ) : null}

          <DataState
            what="teams"
            data={loading ? null : entries}
            isEmpty={() => !hasTeams}
            error={error}
            loading={<TeamsSkeleton />}
            {...(onRetry === undefined ? {} : { onRetry })}
            empty={
              <EmptyState
                icon={<Users aria-hidden="true" />}
                heading="No teams yet"
                actions={
                  <>
                    {newButton}
                    {isRemoteRuntime() ? null : (
                      <Button
                        type="button"
                        variant="secondary"
                        className="rounded-control"
                        onClick={onImport}>
                        {IMPORT_LABEL}
                      </Button>
                    )}
                  </>
                }>
                Agents that work together, with a lead and shared instructions.
                You can work without one.
              </EmptyState>
            }>
            {() =>
              bands.length === 0 && unknown.length > 0 ? null : bands.length ===
                0 ? (
                <EmptyState
                  icon={<Search aria-hidden="true" />}
                  actions={
                    picked === null && !needsSetup ? undefined : (
                      <Button
                        type="button"
                        variant="secondary"
                        className="rounded-control"
                        onClick={showAll}>
                        Show all teams
                      </Button>
                    )
                  }>
                  {nothingFound(picked?.name ?? null, needsSetup, search)}
                </EmptyState>
              ) : (
                bands.map((band) => {
                  const open = search !== '' || !folded.includes(band.key);
                  const rows = open ? (
                    <ul className="m-0 flex list-none flex-col p-0">
                      {band.rows.map((plan) => (
                        <TeamRow
                          key={plan.entry.slug}
                          plan={plan}
                          color={
                            plan.projectId === null
                              ? undefined
                              : colors.get(plan.projectId)
                          }
                          projectGone={
                            plan.projectId !== null &&
                            projects !== undefined &&
                            !known.some(({ id }) => id === plan.projectId)
                          }
                          indented={band.name !== null}
                          health={healthOf?.(plan.entry.slug)}
                          onOpen={onOpen}
                          onDelete={onDelete}
                          deleteAsking={deleteAsking === plan.entry.slug}
                          onDeleteDropped={onDeleteDropped}
                        />
                      ))}
                    </ul>
                  ) : null;
                  return band.name === null ? (
                    <div key={band.key} data-slot="team-library">
                      {rows}
                    </div>
                  ) : (
                    <section
                      key={band.key}
                      aria-label={band.name}
                      data-slot="team-library">
                      <GroupBand
                        open={open}
                        onToggle={
                          search === ''
                            ? () =>
                                onView({
                                  folded: open
                                    ? [...folded, band.key]
                                    : folded.filter((key) => key !== band.key),
                                })
                            : undefined
                        }
                        icon={bandIcon(band, colors)}
                        label={band.name}
                        note={bandNote(band)}
                      />
                      {rows}
                    </section>
                  );
                })
              )
            }
          </DataState>
        </div>
      </div>
    </div>
  );
}

function bandIcon(
  { team, projectId }: TeamBandPlan,
  colors: ReturnType<typeof useProjectColors>,
): React.ReactNode {
  if (projectId !== null) {
    return <ProjectDot color={colors.get(projectId)} />;
  }
  return team === null || isUnreadable(team) ? undefined : (
    <AvatarStack
      size={20}
      max={4}
      total={team.memberCount}
      ringClassName="ring-muted"
      people={team.portrait.map(({ id, name, avatar }) => ({
        key: id,
        name,
        avatar,
      }))}
    />
  );
}

function bandNote({ team, rows }: TeamBandPlan): React.ReactNode {
  if (team === null) {
    return rows.length;
  }
  return isUnreadable(team) ? undefined : plural(team.memberCount, 'agent');
}

/** Rows of the list's own height while it is read. */
function TeamsSkeleton(): React.JSX.Element {
  return (
    <div
      role="status"
      aria-label="Loading teams"
      data-slot="teams-skeleton"
      className="flex flex-col">
      {['w-[31%]', 'w-[45%]', 'w-[36%]', 'w-[49%]', 'w-[28%]'].map((width) => (
        <div
          key={width}
          className="flex h-[40px] items-center gap-[10px] px-[12px] max-sm:h-[60px] max-sm:px-[16px]">
          <Skeleton className="w-[15px] shrink-0" />
          <Skeleton className="w-[120px] shrink-0" />
          <Skeleton className={cn(width, 'max-sm:hidden')} />
        </div>
      ))}
    </div>
  );
}

function nothingFound(
  project: string | null,
  needsSetup: boolean,
  search: string,
): string {
  const where = project === null ? '' : ` in ${project}`;
  if (search !== '') {
    return `No team${where} matches “${search}”.`;
  }
  return needsSetup
    ? `No team${where} needs setup.`
    : `No team works${where} yet.`;
}
