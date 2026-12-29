import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { CHAT_DEFAULT_APPROVAL } from '../../agents/chat.types';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import {
  type ScheduleTarget,
  ScheduleTargetSchema,
} from '../../schedules/schedules.types';
import {
  isRunTargetProblem,
  resolveRunTarget,
  RUN_TARGET_PROBLEM_REASON,
} from '../../tasks/utils/run-target';
import { namedWorker, projectLevel } from '../../tasks/utils/worker';
import { MessageTriggerDao } from '../dao/message-trigger.dao';
import type {
  CreateTriggerInput,
  UpdateTriggerInput,
} from '../dto/triggers.dto';
import { MessageTrigger } from '../entity/message-trigger.entity';
import type { TriggerThread } from '../entity/trigger-thread.entity';
import type { TriggerSource, TriggerWire } from '../triggers.types';
import { TriggerEventBus } from './trigger-events.bus';

const NOBODY: ScheduleTarget = {
  agentKind: null,
  teamSlug: null,
  agentId: null,
  model: null,
  effort: null,
  contextWindow: null,
  modelParameters: {},
  approval: null,
  configDir: null,
};

export function triggerTargetOf(
  row: Pick<MessageTrigger, 'target'>,
): ScheduleTarget {
  return ScheduleTargetSchema.parse(JSON.parse(row.target));
}

/** One worker, with what only a bare CLI takes. An app of its own asks before it acts unless the user chose otherwise. */
function settled(target: ScheduleTarget): ScheduleTarget {
  const named = namedWorker(target);
  if (named === 'teamSlug' || named === 'agentId') {
    return { ...NOBODY, [named]: target[named] };
  }
  return { ...target, approval: target.approval ?? CHAT_DEFAULT_APPROVAL };
}

/** Which messages start work: saved, edited and dropped with their project. */
@Injectable()
export class TriggersService implements OnModuleInit {
  private readonly logger = new Logger(TriggersService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly dao: MessageTriggerDao,
    private readonly projects: ProjectDao,
    private readonly projectEvents: ProjectEventBus,
    private readonly events: TriggerEventBus,
  ) {}

  onModuleInit(): void {
    this.projectEvents.allChanges().subscribe(({ projectId }) => {
      void this.dropIfProjectGone(projectId).catch((error: unknown) => {
        this.logger.warn(
          `could not drop the triggers of project ${projectId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    });
  }

  async list(): Promise<TriggerWire[]> {
    return (await this.dao.list()).map((row) => this.toWire(row));
  }

  /** The trigger a message in this place starts, when it is on. */
  async startedIn(
    source: TriggerSource,
    place: string,
  ): Promise<MessageTrigger | null> {
    const row = await this.dao.forPlace(source, place);
    return row?.enabled === true ? row : null;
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
    const target = settled({ ...NOBODY, ...input.target });
    await this.assertRunnable(input.projectId, target);
    await this.assertPlaceFree(input.source, input.place, null);
    const em = this.em.fork();
    const row = Object.assign(new MessageTrigger(), {
      source: input.source,
      place: input.place,
      placeName: input.placeName,
      projectId: input.projectId,
      target: JSON.stringify(target),
      enabled: input.enabled ?? true,
    });
    em.persist(row);
    await em.flush();
    this.events.publish();
    return this.toWire(row);
  }

  async update(id: string, input: UpdateTriggerInput): Promise<TriggerWire> {
    const em = this.em.fork();
    const row = await this.dao.load(id, em);
    if (row === null) {
      throw noTrigger(id);
    }
    const { target: change, ...fields } = input;
    Object.assign(row, fields);
    if (change !== undefined || input.projectId !== undefined) {
      const target = settled({ ...triggerTargetOf(row), ...change });
      await this.assertRunnable(row.projectId, target);
      row.target = JSON.stringify(target);
    }
    if (input.place !== undefined) {
      await this.assertPlaceFree(row.source, row.place, id);
    }
    await em.flush();
    this.events.publish();
    return this.toWire(row);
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

  private async dropIfProjectGone(projectId: string): Promise<void> {
    if (
      (await this.projects.getById(projectId, this.em.fork())) === null &&
      (await this.dao.removeOfProject(projectId)) > 0
    ) {
      this.events.publish();
    }
  }

  private async assertPlaceFree(
    source: TriggerSource,
    place: string,
    own: string | null,
  ): Promise<void> {
    const holder = await this.dao.forPlace(source, place);
    if (holder !== null && holder.id !== own) {
      throw new ConflictException(
        'TRIGGER_PLACE_TAKEN',
        `${holder.placeName} already starts work in a project`,
      );
    }
  }

  private async assertRunnable(
    projectId: string,
    target: ScheduleTarget,
  ): Promise<void> {
    const project = await this.projects.getById(projectId, this.em.fork());
    if (project === null) {
      throw new BadRequestException(
        'TRIGGER_INVALID',
        `no project ${projectId}`,
      );
    }
    const resolved = resolveRunTarget([
      { ...target, modelParameters: JSON.stringify(target.modelParameters) },
      projectLevel(project),
    ]);
    if (isRunTargetProblem(resolved)) {
      throw new BadRequestException(
        'TRIGGER_INVALID',
        RUN_TARGET_PROBLEM_REASON[resolved.reason],
      );
    }
  }

  private toWire(row: MessageTrigger): TriggerWire {
    return {
      id: row.id,
      source: row.source,
      projectId: row.projectId,
      place: row.place,
      placeName: row.placeName,
      target: triggerTargetOf(row),
      enabled: row.enabled,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

function noTrigger(id: string): NotFoundException {
  return new NotFoundException('TRIGGER_NOT_FOUND', `no trigger ${id}`);
}
