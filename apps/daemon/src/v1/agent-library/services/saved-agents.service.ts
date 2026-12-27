import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';

import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type {
  CreateSavedAgent,
  LibraryPlace,
  SavedAgentList,
  SavedAgentWire,
  SaveSavedAgent,
} from '../agent-library.types';
import { basedOnIt } from '../utils/library-scope';
import { AgentLibraryStore } from './agent-library-store.service';
import { LibraryPlacesService } from './library-places.service';

/** The Agents page's reads and writes of saved agents, held to where each one is used. */
@Injectable()
export class SavedAgentsService implements OnModuleInit {
  constructor(
    private readonly store: AgentLibraryStore,
    private readonly places: LibraryPlacesService,
    private readonly projects: ProjectDao,
    private readonly projectEvents: ProjectEventBus,
    private readonly em: EntityManager,
  ) {}

  onModuleInit(): void {
    this.places.addSource(async ({ kind, id }) =>
      kind !== 'agent'
        ? []
        : basedOnIt(this.store.entriesOf(await this.store.files()), id).map(
            (entry) => ({
              kind: 'agent',
              id: entry.id,
              name: entry.name,
              projectId: entry.projectId,
            }),
          ),
    );
  }

  list(): Promise<SavedAgentList> {
    return this.store.list();
  }

  get(id: string): Promise<SavedAgentWire> {
    return this.store.get(id);
  }

  async placesOf(id: string): Promise<{ places: LibraryPlace[] }> {
    return { places: await this.places.of({ kind: 'agent', id }) };
  }

  /** The first agent a project bases on the one it works with takes its place there. */
  async create(input: CreateSavedAgent): Promise<SavedAgentWire> {
    const made = await this.store.create(input);
    if (made.basedOn !== null && made.projectId !== null) {
      const em = this.em.fork();
      const project = await this.projects.getById(made.projectId, em);
      if (project !== null && project.agentId === made.basedOn) {
        project.agentId = made.id;
        await em.flush();
        this.projectEvents.publish({ projectId: project.id });
      }
    }
    return made;
  }

  async save(id: string, input: SaveSavedAgent): Promise<SavedAgentWire> {
    if (input.projectId !== undefined && input.projectId !== null) {
      const held = await this.store.get(id);
      if (held.projectId !== input.projectId) {
        await this.places.refuseInUse(
          { kind: 'agent', id, name: held.agent.name },
          'moved into one project',
          input.projectId,
        );
      }
    } else if (input.projectId === null) {
      const held = await this.store.get(id);
      if (held.basedOn !== null && held.projectId !== null) {
        await this.places.refuseInUse(
          { kind: 'agent', id, name: held.agent.name },
          'moved out of its project',
        );
      }
    }
    return this.store.save(id, input);
  }

  makeIndependent(id: string): Promise<SavedAgentWire> {
    return this.store.makeIndependent(id);
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    const name = await this.store
      .get(id)
      .then(({ agent }) => agent.name)
      .catch(() => id);
    await this.places.refuseInUse({ kind: 'agent', id, name }, 'deleted');
    await this.store.remove(id);
    return { deleted: true };
  }
}
