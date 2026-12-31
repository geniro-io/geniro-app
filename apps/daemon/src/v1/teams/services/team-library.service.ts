import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import type { LibraryPlace } from '../../agent-library/agent-library.types';
import { LibraryPlacesService } from '../../agent-library/services/library-places.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type {
  OwnTeamDefinition,
  TeamChangeLogRecord,
  TeamChanges,
  TeamWire,
} from '../teams.types';
import { ownsConnections } from '../utils/team-overlay';
import { TeamChangeLogService } from './team-change-log.service';
import { TeamOverlayService } from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

/** The Teams page's writes of a team's own file, held to where the team is used. */
@Injectable()
export class TeamLibraryService implements OnModuleInit {
  constructor(
    private readonly store: TeamStoreService,
    private readonly overlays: TeamOverlayService,
    private readonly places: LibraryPlacesService,
    private readonly projects: ProjectDao,
    private readonly em: EntityManager,
    private readonly changeLog: TeamChangeLogService,
  ) {}

  onModuleInit(): void {
    this.places.addSource(async ({ kind, id }) => {
      const files = await this.store.files();
      const based = [...files.teams].flatMap(([slug, { document }]) =>
        document.kind === 'based' ? [{ slug, ...document.definition }] : [],
      );
      return [...files.teams].flatMap(([slug, { document }]) => {
        if (document.kind === 'inline') {
          return [];
        }
        const { definition } = document;
        const inIt = (
          'basedOn' in definition
            ? (definition.changes.add ?? []).map((ref) => ({
                ...ref,
                changes: definition.changes.members?.[ref.id],
              }))
            : definition.members
        ).filter(({ uses }) => uses === id);
        const named =
          kind === 'team'
            ? 'basedOn' in definition && definition.basedOn === id
            : inIt.length > 0;
        const ownIn =
          kind === 'team'
            ? []
            : [
                ...(inIt.some(({ changes }) => ownsConnections(changes))
                  ? [{ id: slug, name: definition.name }]
                  : []),
                ...based
                  .filter(
                    ({ basedOn, changes }) =>
                      basedOn === slug &&
                      inIt.some((ref) =>
                        ownsConnections(changes.members?.[ref.id]),
                      ),
                  )
                  .map((team) => ({ id: team.slug, name: team.name })),
              ];
        return named
          ? [
              {
                kind: 'team' as const,
                id: slug,
                name: definition.name,
                projectId: definition.project ?? null,
                ...(ownIn.length === 0 ? {} : { ownConnectionsIn: ownIn }),
              },
            ]
          : [];
      });
    });
    this.places.addSource(async ({ kind, id }) =>
      (await this.projects.listAll(this.em.fork()))
        .filter((project) =>
          kind === 'team' ? project.teamSlug === id : project.agentId === id,
        )
        .map((project) => ({
          kind: 'project',
          id: project.id,
          name: project.name,
          projectId: project.id,
        })),
    );
  }

  createOf(definition: OwnTeamDefinition): Promise<TeamWire> {
    return this.store.createOf(definition);
  }

  createBased(
    slug: string,
    input: { name: string; projectId: string | null },
  ): Promise<TeamWire> {
    return this.overlays.createFor(slug, input);
  }

  saveDefinition(
    slug: string,
    definition: OwnTeamDefinition,
    baseHash?: string,
  ): Promise<TeamWire> {
    return this.store.saveDefinition(slug, definition, baseHash);
  }

  saveChanges(
    slug: string,
    changes: TeamChanges,
    baseHash?: string,
  ): Promise<TeamWire> {
    return this.store.saveChanges(slug, changes, baseHash);
  }

  /** Rename a team or move it; one named where it could not work after the move stays. */
  async place(
    slug: string,
    next: { name?: string; projectId?: string | null },
    baseHash?: string,
  ): Promise<TeamWire> {
    const held = await this.store.get(slug);
    if (next.projectId !== undefined && next.projectId !== held.projectId) {
      await this.places.refuseInUse(
        { kind: 'team', id: slug, name: held.team.name },
        'moved',
        held.projectId === null ? next.projectId : null,
      );
    }
    return this.store.place(slug, next, baseHash);
  }

  /** What was written into a based team since it, or the project's differences it came from, existed; newest first. */
  async changesOf(slug: string): Promise<TeamChangeLogRecord[]> {
    const base = await this.store.baseSlugOf(slug);
    if (base === null) {
      throw new NotFoundException('TEAM_NOT_FOUND', `No team '${slug}'`);
    }
    return (await this.changeLog.entriesWithOverlaysOf(base))
      .filter(({ teamChild }) => teamChild === (base === slug ? null : slug))
      .reverse();
  }

  async placesOf(slug: string): Promise<{ places: LibraryPlace[] }> {
    return { places: await this.places.of({ kind: 'team', id: slug }) };
  }

  /** Refuse while a project, an open card, a schedule or a run configuration names it, or a team is based on it. */
  async refuseDeleteInUse(slug: string): Promise<void> {
    const name = (await this.store.nameOf(slug).catch(() => null)) ?? slug;
    await this.places.refuseInUse({ kind: 'team', id: slug, name }, 'deleted');
  }
}
