import { useMemo, useState } from 'react';

import { folderName } from '../chats/directory-select';
import { projectColorsOf } from '../command-center/project-colors';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { useProjects } from '../projects/use-projects';
import { useTeamLibrary } from '../teams/use-team-library';
import {
  DELETED_MARK,
  GLOBAL_PLACE,
  type KnowledgePlace,
  NO_PLACE,
  projectPlace,
  teamPlace,
  UNAVAILABLE_PLACE,
} from './knowledge-text';

/** Every place a document can be filed in: projects, then teams, then Global. */
export function useKnowledgePlaces(
  apis: DaemonApis | null,
  client: DaemonClient | null,
): {
  places: KnowledgePlace[];
  loaded: boolean;
  settled: boolean;
} {
  const { projects, error } = useProjects(apis, client);
  const {
    teams,
    loaded: teamsLoaded,
    failed: teamsFailed,
  } = useTeamLibrary(apis?.teams ?? null, { onFocus: true });

  const places = useMemo(() => {
    const colors = new Map(
      projectColorsOf(projects ?? []).map((row) => [row.id, row.color]),
    );
    return [
      ...(projects ?? []).map((project) => ({
        key: projectPlace(project.id),
        label: project.name,
        hint: folderName(project.folder),
        kind: 'project' as const,
        color: colors.get(project.id),
      })),
      ...teams
        .filter((team) => team.basedOn === null)
        .map((team) => ({
          key: teamPlace(team.slug),
          label: team.name,
          kind: 'team' as const,
          portrait: team.portrait ?? [],
        })),
      { key: GLOBAL_PLACE, label: 'Global', kind: 'global' as const },
    ];
  }, [projects, teams]);
  return {
    places,
    loaded: projects !== null && teamsLoaded,
    settled:
      (projects !== null || error !== null) && (teamsLoaded || teamsFailed),
  };
}

/**
 * `places` by name, the one a form holds always among them: once it is gone
 * it keeps the name it was last seen under, never its id.
 */
export function usePlaceNames(
  places: readonly KnowledgePlace[],
  held: string,
): readonly KnowledgePlace[] {
  const known = places.find((place) => place.key === held);
  const [last, setLast] = useState(known);
  if (known !== undefined && known !== last) {
    setLast(known);
  }
  return useMemo(() => {
    if (known !== undefined || held === NO_PLACE) {
      return places;
    }
    const gone: KnowledgePlace =
      last?.key === held
        ? {
            ...last,
            label: `${last.label}${DELETED_MARK}`,
            deletedName: last.label,
          }
        : {
            key: held,
            label: UNAVAILABLE_PLACE,
            kind: held.startsWith('team:') ? 'team' : 'project',
          };
    return [...places, gone];
  }, [places, known, last, held]);
}
