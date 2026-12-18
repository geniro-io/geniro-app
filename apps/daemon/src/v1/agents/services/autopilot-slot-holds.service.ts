import { Injectable, type OnModuleInit } from '@nestjs/common';

import { ProjectQueueService } from '../../projects/services/project-queue.service';
import { ApprovalRegistry } from './approval-registry';
import { RunLiveWork } from './run-live-work.service';

/**
 * Tells the autopilot's count which runs keep their card's slot after their
 * turn ended: one whose card waits on the user, and one whose work outside a
 * turn is still out. Both answers live here, in memory, and are rebuilt at
 * boot from the standing cards the registry rehydrates.
 */
@Injectable()
export class AutopilotSlotHolds implements OnModuleInit {
  constructor(
    private readonly queue: ProjectQueueService,
    private readonly approvals: ApprovalRegistry,
    private readonly liveWork: RunLiveWork,
  ) {}

  onModuleInit(): void {
    this.queue.useSlotHoldsBetweenTurns((runId) => this.holds(runId));
  }

  holds(runId: string): boolean {
    return (
      this.approvals.awaitingFor(runId) !== null ||
      this.liveWork.heldBy(runId) !== null
    );
  }
}
