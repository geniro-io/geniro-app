import { Plus, Users } from 'lucide-react';
import { useMemo } from 'react';

import { teamSlugOf } from '../chats/composer-values';
import { EmptyState } from '../components/empty-state';
import { ErrorText } from '../components/error-text';
import { LIBRARY_GRID_CLASS } from '../components/library-card';
import { DataState } from '../components/load-state';
import {
  PAGE_BODY_SCROLL,
  PageHeader,
  PEOPLE_PAGE_COLUMN,
} from '../components/page-header';
import { RowActionsMenu } from '../components/row-actions-menu';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import type { ProjectTargetRef } from '../projects/use-projects';
import { macDialogRow } from '../remote/on-your-mac';
import { targetOf } from '../tasks/task-target';
import { isUnreadable, type LibraryEntry } from './library-order';
import { TeamCard, UnreadableTeamCard } from './team-card';

/**
 * The library of teams: a grid of cards, one per `*.team.yaml`, under a header
 * that creates one, with Import in its ⋯. `entries` is null until the first
 * read lands, and is drawn in its own order. `projects` are those a card
 * counts as running on its team.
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
  onNew,
  onImport,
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
  onNew: () => void;
  onImport: () => void;
  /** The setup problems the daemon found for a team; undefined until it has read it. */
  warningsOf?: (
    slug: string,
  ) =>
    | { count: number; blocking: boolean; mcpCheckedAt: string | null }
    | undefined;
}): React.JSX.Element {
  const projectsOf = useMemo(() => projectsByTeam(projects ?? []), [projects]);
  const hasTeams = entries === null || entries.length > 0;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Teams"
        actions={
          <>
            <RowActionsMenu
              label="Teams actions"
              items={[
                { value: 'import', label: 'Import team…', ...macDialogRow() },
              ]}
              onSelect={onImport}
            />
            {hasTeams ? <NewTeamButton onNew={onNew} iconOnPhone /> : null}
          </>
        }
        column={PEOPLE_PAGE_COLUMN}
      />
      <div className={PAGE_BODY_SCROLL}>
        <div
          className={cn(
            PEOPLE_PAGE_COLUMN,
            'flex flex-col gap-[28px] pt-[24px] pb-[40px] max-sm:pt-[16px]',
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
                actions={<NewTeamButton onNew={onNew} />}>
                Agents that work together. Runs start from the Chats page.
              </EmptyState>
            }>
            {(list) => (
              <ul data-slot="team-library" className={LIBRARY_GRID_CLASS}>
                {list.map((entry) => {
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
            )}
          </DataState>
        </div>
      </div>
    </div>
  );
}

function NewTeamButton({
  onNew,
  iconOnPhone = false,
}: {
  onNew: () => void;
  iconOnPhone?: boolean;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      className={cn(
        'gap-[6px] rounded-control',
        iconOnPhone && 'max-sm:rounded-full max-sm:px-0',
        iconOnPhone && PHONE_TOUCH_TILE_CLASS,
      )}
      onClick={onNew}>
      <Plus aria-hidden="true" className="size-[14px] shrink-0" />
      <span className={iconOnPhone ? 'max-sm:sr-only' : undefined}>
        New team
      </span>
    </Button>
  );
}

/** The names of the projects that run on each team, in the order they are listed. */
function projectsByTeam(
  projects: readonly ProjectTargetRef[],
): Map<string, string[]> {
  const byTeam = new Map<string, string[]>();
  for (const project of projects) {
    const target = targetOf(project);
    const slug = target === null ? null : teamSlugOf(target);
    if (slug !== null) {
      byTeam.set(slug, [...(byTeam.get(slug) ?? []), project.name]);
    }
  }
  return byTeam;
}
