import { Users } from 'lucide-react';
import { useContext, useMemo, useState } from 'react';

import { ImportDialog } from '../agents/import-dialog';
import { libraryGroups } from '../agents/library-groups';
import { LibraryNavContext } from '../agents/library-nav';
import { NewTeamDialog } from '../agents/new-team-dialog';
import { useSavedAgents } from '../agents/use-saved-agents';
import { EmptyState } from '../components/empty-state';
import { ErrorText } from '../components/error-text';
import { LIBRARY_GRID_CLASS } from '../components/library-card';
import { LibraryGroup } from '../components/library-group';
import {
  LibraryHeader,
  LibraryImportAction,
  LibraryNewButton,
} from '../components/library-header';
import { DataState } from '../components/load-state';
import {
  PAGE_BODY_SCROLL,
  PEOPLE_PAGE_COLUMN,
} from '../components/page-header';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import type { ProjectTargetRef } from '../projects/use-projects';
import { isUnreadable, type LibraryEntry } from './library-order';
import { TeamCard, UnreadableTeamCard } from './team-card';

/**
 * The Teams tab of the Agents section: a card per `*.team.yaml`, by where the
 * team lives. `entries` is null until the first read lands, and is drawn in its
 * own order. `projects` are those a card counts as running on its team.
 */
export function TeamsLibrary({
  entries,
  error,
  onRetry,
  projects,
  onOpen,
  onDelete,
  deleteAsking = null,
  onDeleteDropped,
  warningsOf,
}: {
  entries: readonly LibraryEntry[] | null;
  error: string | null;
  onRetry?: () => void;
  projects?: readonly ProjectTargetRef[];
  onOpen: (slug: string) => void;
  onDelete: (entry: LibraryEntry) => void;
  /** The slug of the team whose delete question is being read, or null. */
  deleteAsking?: string | null;
  onDeleteDropped?: () => void;
  onNew?: () => void;
  onImport?: () => void;
  /** The setup problems the daemon found for a team; undefined until it has read it. */
  warningsOf?: (
    slug: string,
  ) =>
    | { count: number; blocking: boolean; mcpCheckedAt: string | null }
    | undefined;
}): React.JSX.Element {
  const library = useContext(LibraryNavContext);
  const narrow = useNarrowViewport();
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const saved = useSavedAgents(library.apis?.agentLibrary ?? null, {
    enabled: creating,
  });
  const projectsOf = useMemo(() => projectsByTeam(projects ?? []), [projects]);
  const { names, basedOnIt } = useMemo(() => relations(entries), [entries]);
  const hasTeams = entries === null || entries.length > 0;
  const newButton = (compact: boolean): React.JSX.Element => (
    <LibraryNewButton
      label="New team"
      compact={compact}
      onPress={() => setCreating(true)}
    />
  );
  const pickImport = async (): Promise<void> => {
    const path = await window.geniro.pickTeamImport();
    if (path !== null) {
      setImporting(path);
    }
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <LibraryHeader
        tab="teams"
        onTab={(tab) => {
          if (tab === 'agents') {
            library.showAgents();
          }
        }}
        actions={
          <>
            <LibraryImportAction
              menuLabel="Teams actions"
              onImport={() => void pickImport()}
            />
            {hasTeams || !narrow ? newButton(narrow) : null}
          </>
        }
      />
      <div className={PAGE_BODY_SCROLL}>
        <div
          className={cn(
            PEOPLE_PAGE_COLUMN,
            'flex flex-col gap-[28px] pt-[24px] pb-[40px] max-sm:pt-[12px]',
          )}>
          {error && entries !== null ? <ErrorText>{error}</ErrorText> : null}

          <DataState
            what="teams"
            data={entries}
            isEmpty={() => !hasTeams}
            error={error}
            loading="Loading teams…"
            {...(onRetry === undefined ? {} : { onRetry })}
            empty={
              <EmptyState
                icon={<Users aria-hidden="true" />}
                heading="No teams yet"
                actions={newButton(false)}>
                Agents that work together, with a lead and shared instructions.
                You can work without one.
              </EmptyState>
            }>
            {(list) =>
              libraryGroups(
                list,
                (entry) =>
                  isUnreadable(entry) ? null : (entry.projectId ?? null),
                projects ?? [],
              ).map((group) => (
                <LibraryGroup key={group.key} project={group.project}>
                  <ul data-slot="team-library" className={LIBRARY_GRID_CLASS}>
                    {group.entries.map((entry) => {
                      if (isUnreadable(entry)) {
                        return (
                          <UnreadableTeamCard
                            key={entry.slug}
                            team={entry}
                            onOpen={onOpen}
                            onDelete={onDelete}
                            deleteAsking={deleteAsking === entry.slug}
                            onDeleteDropped={onDeleteDropped}
                          />
                        );
                      }
                      const warnings = warningsOf?.(entry.slug);
                      return (
                        <TeamCard
                          key={entry.slug}
                          summary={entry}
                          basedOnName={
                            entry.basedOn
                              ? (names.get(entry.basedOn) ?? entry.basedOn)
                              : null
                          }
                          basedCount={basedOnIt.get(entry.slug) ?? 0}
                          warningCount={warnings?.count ?? null}
                          warningsCheckedAt={warnings?.mcpCheckedAt ?? null}
                          blocking={warnings?.blocking ?? false}
                          projects={projectsOf.get(entry.slug)}
                          onOpen={onOpen}
                          onDelete={onDelete}
                          deleteAsking={deleteAsking === entry.slug}
                          onDeleteDropped={onDeleteDropped}
                        />
                      );
                    })}
                  </ul>
                </LibraryGroup>
              ))
            }
          </DataState>
        </div>
      </div>
      {creating && library.apis !== null ? (
        <NewTeamDialog
          api={library.apis.teams}
          agents={saved.agents}
          projects={projects ?? []}
          onClose={() => setCreating(false)}
          onCreated={(slug) => {
            setCreating(false);
            onOpen(slug);
          }}
          onNewAgent={() => {
            setCreating(false);
            library.showAgents();
          }}
        />
      ) : null}
      {importing === null || library.apis === null ? null : (
        <ImportDialog
          key={importing}
          api={library.apis.libraryExchange}
          path={importing}
          onClose={() => setImporting(null)}
          onImported={(imported) => {
            setImporting(null);
            if (imported.kind === 'team') {
              onOpen(imported.id);
            }
          }}
        />
      )}
    </div>
  );
}

/** Each team's name by slug, and how many teams are based on it. */
function relations(entries: readonly LibraryEntry[] | null): {
  names: Map<string, string>;
  basedOnIt: Map<string, number>;
} {
  const names = new Map<string, string>();
  const basedOnIt = new Map<string, number>();
  for (const entry of entries ?? []) {
    names.set(entry.slug, entry.name);
    if (!isUnreadable(entry) && entry.basedOn) {
      basedOnIt.set(entry.basedOn, (basedOnIt.get(entry.basedOn) ?? 0) + 1);
    }
  }
  return { names, basedOnIt };
}

/** The names of the projects that run on each team, in the order they are listed. */
function projectsByTeam(
  projects: readonly ProjectTargetRef[],
): Map<string, string[]> {
  const byTeam = new Map<string, string[]>();
  for (const project of projects) {
    const slug = project.teamSlug;
    if (slug) {
      byTeam.set(slug, [...(byTeam.get(slug) ?? []), project.name]);
    }
  }
  return byTeam;
}
