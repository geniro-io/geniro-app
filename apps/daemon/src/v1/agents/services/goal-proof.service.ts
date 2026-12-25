import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { readStamp, userDecides } from '../utils/goal-check-rules';
import { AgentEventBus } from './agent-events.bus';
import { CodeStampService } from './code-stamp.service';
import { GoalsService } from './goals.service';
import { TURN_ENDING_KINDS } from './pull-request-capture.service';

/**
 * Whether the checks of a run's goals still speak of the code as it is: read
 * again at every turn's end, before a success is recorded and when the goals
 * list is opened. A goal's status never moves here, only its proof.
 */
@Injectable()
export class GoalProofService implements OnModuleInit {
  private readonly logger = new Logger(GoalProofService.name);

  constructor(
    private readonly goals: GoalsService,
    private readonly stamps: CodeStampService,
    private readonly bus: AgentEventBus,
  ) {}

  onModuleInit(): void {
    this.bus.all().subscribe((event) => {
      if (TURN_ENDING_KINDS.has(event.item.kind)) {
        void this.refresh(event.runId, true);
      }
    });
  }

  /**
   * Compare the code of every passed check, and of everything shown to the user,
   * with the code there now, one
   * reading per folder; `turnEnd` also settles what the goals say of the
   * outcome. Never throws.
   */
  async refresh(runId: string, turnEnd = false): Promise<void> {
    try {
      const rows = await this.goals.checkRows(runId);
      if (rows.length === 0) {
        return;
      }
      const compared = rows.filter(
        ({ check }) =>
          (check.result === 'passed' || userDecides(check)) &&
          readStamp(check.stamp) !== null,
      );
      if (compared.length === 0 && !turnEnd) {
        return;
      }
      const folders = [...new Set(compared.map(({ check }) => check.folder))];
      const read = new Map(
        await Promise.all(
          folders.map(
            async (folder) =>
              [folder, await this.stamps.read(runId, folder)] as const,
          ),
        ),
      );
      await this.goals.compareChecks(
        runId,
        read,
        new Map(
          compared.map(({ goal, check }) => [
            goal.id,
            check.finishedAt?.getTime() ?? null,
          ]),
        ),
        turnEnd,
      );
    } catch (err) {
      this.logger.warn(
        `run ${runId}: could not compare its goals' checks with the code: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
