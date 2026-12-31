import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import type { TaskBoardToolAnswer } from '../../teams/teams.types';
import { BoardReceiptDao } from '../dao/board-receipt.dao';
import type { Task } from '../entity/task.entity';
import { boardToolArgs } from '../utils/board-tools';

type Args = Record<string, unknown>;

const MADE_ALREADY: TaskBoardToolAnswer = {
  text: 'This was written already. Nothing was changed.',
  isError: false,
};

/** What of an `update_task` call names its card and is no change of it. */
const NAMES_CARD: ReadonlySet<string> = new Set(['task', 'fromStatus']);

/**
 * Makes a change of a card once however often it is asked, across a restart
 * too. One cut off in the middle is finished: a field that is not as it was
 * before was written then, or by the user since, and is left as it stands.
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
    { id, runId }: { id: string; runId: string },
    args: Args,
    cardNow: () => Promise<Task | null>,
    write: (args: Args) => Promise<TaskBoardToolAnswer>,
  ): Promise<TaskBoardToolAnswer> {
    const running =
      this.running.get(id) ??
      this.make({ id, runId }, args, cardNow, write).finally(() => {
        this.running.delete(id);
      });
    this.running.set(id, running);
    return running;
  }

  private async make(
    { id, runId }: { id: string; runId: string },
    args: Args,
    cardNow: () => Promise<Task | null>,
    write: (args: Args) => Promise<TaskBoardToolAnswer>,
  ): Promise<TaskBoardToolAnswer> {
    const receipt = await this.dao.read(id);
    if (receipt !== null && receipt.before === null) {
      return MADE_ALREADY;
    }
    const now = fieldsOf(await cardNow());
    if (receipt === null) {
      await this.dao.begin({ id, runId, before: JSON.stringify(now) });
    }
    const left =
      receipt === null
        ? args
        : unwritten(args, asRecord(parseJsonColumn(receipt.before)) ?? {}, now);
    const answer = left === null ? MADE_ALREADY : await write(left);
    await this.dao.finish(id);
    return answer;
  }
}

function fieldsOf(card: Task | null): Args {
  if (card === null) {
    return {};
  }
  const { attachments, ...rest } = card as unknown as Args;
  return Object.fromEntries(
    boardToolArgs('update_task')
      .filter((field) => !NAMES_CARD.has(field))
      .map((field) => [field, field === 'files' ? attachments : rest[field]]),
  );
}

/** What of the change is still to be made; null for nothing. */
function unwritten(args: Args, before: Args, now: Args): Args | null {
  const left = Object.entries(args).filter(
    ([field]) =>
      NAMES_CARD.has(field) || (before[field] ?? null) === (now[field] ?? null),
  );
  return left.every(([field]) => NAMES_CARD.has(field))
    ? null
    : Object.fromEntries(left);
}
