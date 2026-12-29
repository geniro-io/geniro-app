import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import type { LibraryEntry } from '../../agent-library/utils/library-scope';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import { MessageTriggerDao } from '../dao/message-trigger.dao';
import type {
  CreateTriggerInput,
  UpdateTriggerInput,
} from '../dto/triggers.dto';
import { MessageTrigger } from '../entity/message-trigger.entity';
import type { TriggerThread } from '../entity/trigger-thread.entity';
import type { TriggerSource, TriggerWire } from '../triggers.types';
import { TriggerEventBus } from './trigger-events.bus';

/** What messages start which team: saved, edited and dropped with their project. */
@Injectable()
export class TriggersService implements OnModuleInit {
  private readonly logger = new Logger(TriggersService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly dao: MessageTriggerDao,
    private readonly projects: ProjectDao,
    private readonly projectEvents: ProjectEventBus,
    private readonly events: TriggerEventBus,
    private readonly teams: TeamStoreService,
    private readonly overlays: TeamOverlayService,
  ) {}

  onModuleInit(): void {
    this.projectEvents.allChanges().subscribe(({ projectId }) => {
      void this.followProject(projectId).catch((error: unknown) => {
        this.logger.warn(
          `could not follow the change of project ${projectId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    });
  }

  async list(): Promise<TriggerWire[]> {
    const library = await this.library();
    return Promise.all(
      (await this.dao.list())
        .filter((row) => isIn(library, row))
        .map((row) => this.toWire(row, library)),
    );
  }

  /** The trigger a message in this place starts, when it is on and its team is in the library. */
  async startedIn(
    source: TriggerSource,
    place: string,
  ): Promise<MessageTrigger | null> {
    const row = await this.dao.forPlace(source, place);
    return row?.enabled === true && isIn(await this.library(), row)
      ? row
      : null;
  }

  /**
   * The trigger that opened a conversation, null once it is off, gone or moved
   * to another place: nothing said there counts any more, whatever trigger the
   * place has now.
   */
  async ofThread({
    triggerId,
    source,
    place,
  }: Pick<
    TriggerThread,
    'triggerId' | 'source' | 'place'
  >): Promise<MessageTrigger | null> {
    const row = await this.startedIn(source, place);
    return row?.id === triggerId ? row : null;
  }

  async create(input: CreateTriggerInput): Promise<TriggerWire> {
    await this.assertRunnable(input.projectId, input.teamSlug);
    await this.assertPlaceFree(input.source, input.place, null);
    const em = this.em.fork();
    const row = Object.assign(new MessageTrigger(), {
      source: input.source,
      place: input.place,
      placeName: input.placeName,
      teamSlug: input.teamSlug,
      projectId: input.projectId,
      enabled: input.enabled ?? true,
    });
    em.persist(row);
    await em.flush();
    this.events.publish();
    return this.toWire(row, await this.library());
  }

  async update(id: string, input: UpdateTriggerInput): Promise<TriggerWire> {
    const em = this.em.fork();
    const row = await this.dao.load(id, em);
    if (row === null) {
      throw noTrigger(id);
    }
    Object.assign(row, input);
    if (input.projectId !== undefined) {
      await this.assertRunnable(row.projectId, row.teamSlug);
    }
    if (input.place !== undefined) {
      await this.assertPlaceFree(row.source, row.place, id);
    }
    await em.flush();
    this.events.publish();
    return this.toWire(row, await this.library());
  }

  /** The chats it started stay, and take nothing more from where they were asked. */
  async remove(id: string): Promise<void> {
    if (!(await this.dao.remove(id))) {
      throw noTrigger(id);
    }
    this.events.publish();
  }

  async removeOfSource(source: TriggerSource): Promise<void> {
    await this.dao.removeOfSource(source);
  }

  /** Its triggers go with a project; while it stands, its settings decide which team they start. */
  private async followProject(projectId: string): Promise<void> {
    const gone =
      (await this.projects.getById(projectId, this.em.fork())) === null;
    if (
      gone
        ? (await this.dao.removeOfProject(projectId)) > 0
        : (await this.dao.list()).some((row) => row.projectId === projectId)
    ) {
      this.events.publish();
    }
  }

  /** A place whose team's file is gone starts nothing and shows nowhere, so it is taken over. */
  private async assertPlaceFree(
    source: TriggerSource,
    place: string,
    own: string | null,
  ): Promise<void> {
    const holder = await this.dao.forPlace(source, place);
    if (holder === null || holder.id === own) {
      return;
    }
    const library = await this.library();
    if (isIn(library, holder)) {
      throw new ConflictException(
        'TRIGGER_PLACE_TAKEN',
        `${holder.placeName} already starts ${teamIn(library, holder.teamSlug).name}`,
      );
    }
    await this.dao.remove(holder.id);
  }

  private async assertRunnable(
    projectId: string,
    teamSlug: string,
  ): Promise<void> {
    if ((await this.projects.getById(projectId, this.em.fork())) === null) {
      throw new BadRequestException(
        'TRIGGER_INVALID',
        `no project ${projectId}`,
      );
    }
    await this.overlays.effectiveBySlug(teamSlug, projectId);
  }

  private async library(): Promise<LibraryEntry[]> {
    return this.teams.entriesOf(await this.teams.files());
  }

  private async toWire(
    row: MessageTrigger,
    library: readonly LibraryEntry[],
  ): Promise<TriggerWire> {
    const { teamSlug, projectId } = row;
    const refusal = await this.overlays.refusalOf(teamSlug, projectId);
    return {
      id: row.id,
      source: row.source,
      team: teamIn(library, teamSlug),
      runs:
        refusal === null
          ? teamIn(
              library,
              (await this.overlays.teamHere(teamSlug, projectId)).slug,
            )
          : null,
      problem:
        refusal === null
          ? null
          : refusal.detail === undefined
            ? refusal.reason
            : `${refusal.reason} Open that team to fix it.`,
      projectId,
      place: row.place,
      placeName: row.placeName,
      enabled: row.enabled,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

function isIn(
  library: readonly LibraryEntry[],
  { teamSlug }: Pick<MessageTrigger, 'teamSlug'>,
): boolean {
  return library.some(({ id }) => id === teamSlug);
}

function teamIn(
  library: readonly LibraryEntry[],
  slug: string,
): TriggerWire['team'] {
  return {
    slug,
    name: library.find(({ id }) => id === slug)?.name ?? slug,
  };
}

function noTrigger(id: string): NotFoundException {
  return new NotFoundException('TRIGGER_NOT_FOUND', `no trigger ${id}`);
}
