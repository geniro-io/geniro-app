import { Injectable, type OnModuleInit } from '@nestjs/common';

import { ProjectQueueService } from '../../projects/services/project-queue.service';
import { CommandCenterDoneDismissalDao } from '../dao/command-center-done-dismissal.dao';
import { decisionStands } from '../utils/decision-stands';
import { CommandCenterService } from './command-center.service';

/**
 * Tells the autopilot's count which settled runs' threads wait on the user's
 * decision — read off the same board cards and dismissals the Inbox and the
 * header draw — so such a card keeps its slot until it leaves for a column
 * that hands it back.
 */
@Injectable()
export class CommandCenterSlotHolds implements OnModuleInit {
  constructor(
    private readonly queue: ProjectQueueService,
    private readonly board: CommandCenterService,
    private readonly dismissals: CommandCenterDoneDismissalDao,
  ) {}

  onModuleInit(): void {
    this.queue.useDecisionHolds((runIds) => this.deciding(runIds));
  }

  async deciding(runIds: readonly string[]): Promise<ReadonlySet<string>> {
    const { managerRunId, runs } = await this.board.activeThreads(runIds);
    if (runs.length === 0) {
      return new Set();
    }
    const cards = await this.board.cardsOf(managerRunId, runs, Date.now());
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
