import { Injectable, type OnModuleInit } from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { readThreadOutcome } from '../../agents/utils/run-goals';
import { readUserFlag } from '../../agents/utils/user-flag';
import { ProjectQueueService } from '../../projects/services/project-queue.service';
import { CommandCenterDoneDismissalDao } from '../dao/command-center-done-dismissal.dao';
import { asksForDecision, decisionStands } from '../utils/decision-stands';
import { CommandCenterService } from './command-center.service';

/**
 * Tells the autopilot's count which settled runs' threads wait on the user's
 * decision — read off the same board cards and dismissals the Inbox and the
 * header draw — so such a card keeps its slot until it leaves for a column
 * that hands it back. Only a thread whose own row asks the user for something
 * is read as a card: the queue asks about every finished card of a project, and
 * a board card costs a read of its transcript.
 */
@Injectable()
export class CommandCenterSlotHolds implements OnModuleInit {
  constructor(
    private readonly queue: ProjectQueueService,
    private readonly board: CommandCenterService,
    private readonly dismissals: CommandCenterDoneDismissalDao,
    private readonly runDao: RunDao,
  ) {}

  onModuleInit(): void {
    this.queue.useDecisionHolds((runIds) => this.deciding(runIds));
  }

  async deciding(runIds: readonly string[]): Promise<ReadonlySet<string>> {
    const asking = (await this.runDao.askedFactsOf(runIds))
      .filter((run) =>
        asksForDecision({
          flag: readUserFlag(run.userFlag),
          outcome: readThreadOutcome(run.threadOutcome),
        }),
      )
      .map((run) => run.id);
    if (asking.length === 0) {
      return new Set();
    }
    const { managerRunId, runs } = await this.board.activeThreads(asking);
    if (runs.length === 0) {
      return new Set();
    }
    const cards = await this.board.finishesOf(runs);
    const dismissals = new Map(
      (
        await this.dismissals.list(
          managerRunId,
          cards.map((card) => card.run.id),
        )
      ).map((row) => [row.runId, row]),
    );
    return new Set(
      cards
        .filter((card) =>
          decisionStands(card, dismissals.get(card.run.id) ?? null),
        )
        .map((card) => card.run.id),
    );
  }
}
