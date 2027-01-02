import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { BaseException } from '@packages/common';

import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import { persistItemAndEmit } from '../../agents/utils/persist-item';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import type {
  LessonOutcomePayload,
  LessonsFiled,
  LessonsPayload,
} from '../lessons.types';
import { LessonsEventBus } from './lessons-events.bus';

/**
 * Writes the lessons rows into the thread they are about — a passive row,
 * not a turn, so an archived thread takes one too. A thread deleted since
 * takes none: its proposals stay in `lesson_proposals`.
 */
@Injectable()
export class LessonRowWriter implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LessonRowWriter.name);
  /** For threads on machines that did not take them yet, in order. */
  private owed: { runId: string; row: LessonRow }[] = [];
  private telling: Promise<void> = Promise.resolve();
  private stop: () => void = () => undefined;

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly bus: AgentEventBus,
    private readonly calls: ItemCallIndexService,
    private readonly seqs: ItemSeqAllocator,
    @Optional() private readonly events?: LessonsEventBus,
    @Optional() private readonly acts?: MachineActs,
    @Optional() private readonly links?: MachineLinks,
  ) {}

  onModuleInit(): void {
    this.acts?.answers('lessonRow', async (runId, { row }) => {
      await this.write(runId, row as unknown as LessonRow);
      return { written: true };
    });
    this.stop = this.links?.onChanged(() => void this.tell()) ?? this.stop;
  }

  onModuleDestroy(): void {
    this.stop();
  }

  /** Its machine writes the row; one that is silent gets it once it answers. */
  private async tell(): Promise<void> {
    this.telling = this.telling.then(async () => {
      const asked = this.owed;
      this.owed = [];
      for (const { runId, row } of asked) {
        try {
          await this.acts!.ask(runId, {
            kind: 'lessonRow',
            row: { ...row, payload: { ...row.payload } },
          });
        } catch (error) {
          if (
            error instanceof BaseException &&
            error.errorCode === 'MACHINE_CHAT_GONE'
          ) {
            continue;
          }
          this.owed.push({ runId, row });
          this.logger.warn(
            `the lessons of ${runId} are not in its thread yet: ${String(error)}`,
          );
        }
      }
    });
    return this.telling;
  }

  async write(
    runId: string,
    row: LessonRow,
    filed?: LessonsFiled,
  ): Promise<void> {
    const em = this.em.fork();
    if ((await this.runDao.getById(runId, em)) === null) {
      this.events?.publishChanged(runId);
      return;
    }
    if (this.acts?.isElsewhere(runId) === true) {
      this.owed.push({ runId, row });
      await this.tell();
      this.events?.publishChanged(runId, filed);
      return;
    }
    await persistItemAndEmit(
      {
        itemDao: this.itemDao,
        bus: this.bus,
        calls: this.calls,
        seqs: this.seqs,
      },
      em,
      {
        runId,
        memberId: null,
        seq: await this.seqs.reserve(runId),
        kind: row.kind,
        role: null,
        payload: row.payload,
      },
    );
    this.events?.publishChanged(runId, filed);
  }
}

export type LessonRow =
  | { kind: 'lessons'; payload: LessonsPayload }
  | { kind: 'lesson_outcome'; payload: LessonOutcomePayload };
