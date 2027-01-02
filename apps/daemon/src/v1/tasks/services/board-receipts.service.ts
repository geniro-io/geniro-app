import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { TaskBoardToolAnswer } from '../../teams/teams.types';
import { BoardReceiptDao } from '../dao/board-receipt.dao';
import type { Task } from '../entity/task.entity';
import {
  type CardFields,
  cardFieldsAt,
  cardFieldsOf,
  readCardFields,
} from '../utils/standing-fields';

/** A change of a card as it is asked: under which id, by which chat. */
interface ReceiptedAsk {
  id: string;
  runId: string;
  /** When it was said, where it is told late. */
  said?: Date;
}

/** The card a change is of, and its fields as they stood when it was first asked. */
export interface ReceiptedCard {
  taskId: string;
  before: CardFields;
}

/**
 * Makes a change of a card once however often it is asked, across a restart
 * too: asked again it is answered as it was, a refusal included. One cut off
 * in the middle is finished on the same card, and only in the fields that
 * still are as they were before it.
 */
@Injectable()
export class BoardReceiptsService implements OnModuleInit {
  private readonly logger = new Logger(BoardReceiptsService.name);
  private readonly running = new Map<string, Promise<TaskBoardToolAnswer>>();

  constructor(
    private readonly dao: BoardReceiptDao,
    private readonly bus: AgentEventBus,
  ) {}

  onModuleInit(): void {
    this.bus.allDeleted().subscribe((runId) => {
      void this.dao.forget(runId).catch((error: unknown) => {
        this.logger.warn(`receipts of ${runId} stay: ${String(error)}`);
      });
    });
  }

  once(
    { id, runId, said }: ReceiptedAsk,
    cardNow: () => Promise<Task | null>,
    write: (card: ReceiptedCard | null) => Promise<TaskBoardToolAnswer>,
  ): Promise<TaskBoardToolAnswer> {
    const running =
      this.running.get(id) ??
      this.make({ id, runId, said }, cardNow, write).finally(() => {
        this.running.delete(id);
      });
    this.running.set(id, running);
    return running;
  }

  private async make(
    { id, runId, said }: ReceiptedAsk,
    cardNow: () => Promise<Task | null>,
    write: (card: ReceiptedCard | null) => Promise<TaskBoardToolAnswer>,
  ): Promise<TaskBoardToolAnswer> {
    let receipt = await this.dao.read(id);
    if (receipt === null) {
      const card = await cardNow();
      receipt = await this.dao.begin({
        id,
        runId,
        taskId: card?.id ?? null,
        before: JSON.stringify(
          card === null
            ? {}
            : said === undefined
              ? cardFieldsOf(card)
              : cardFieldsAt(card, said),
        ),
      });
    }
    if (receipt.answer !== null) {
      return JSON.parse(receipt.answer) as TaskBoardToolAnswer;
    }
    const answer = await write(
      receipt.taskId === null
        ? null
        : { taskId: receipt.taskId, before: readCardFields(receipt.before) },
    );
    await this.dao.finish(id, JSON.stringify(answer));
    return answer;
  }
}
