import { Injectable, type OnModuleInit } from '@nestjs/common';

import { MachineLinks } from '../../machines/services/machine-links.service';
import { machineIdOf } from '../../machines/utils/machine-location';
import {
  liveOnItsMachine,
  readMachineState,
} from '../../machines/utils/machine-state';
import {
  ProjectQueueService,
  type SlotRun,
} from '../../projects/services/project-queue.service';
import { ApprovalRegistry } from './approval-registry';
import { RunLiveWork } from './run-live-work.service';

/**
 * Tells the autopilot's count which runs keep their card's slot after their
 * turn ended: one whose card waits on the user, and one whose work outside a
 * turn is still out. Both answers live here, in memory, and are rebuilt at
 * boot from the standing cards the registry rehydrates. A chat on a server has
 * its work there, as the server last said while it answers.
 */
@Injectable()
export class AutopilotSlotHolds implements OnModuleInit {
  constructor(
    private readonly queue: ProjectQueueService,
    private readonly approvals: ApprovalRegistry,
    private readonly liveWork: RunLiveWork,
    private readonly links: MachineLinks,
  ) {}

  onModuleInit(): void {
    this.queue.useSlotHoldsBetweenTurns((run) => this.holds(run));
  }

  holds(run: SlotRun): boolean {
    return (
      this.approvals.awaitingFor(run.id) !== null ||
      this.liveWork.heldBy(run.id) !== null ||
      this.holdsOnItsServer(run)
    );
  }

  private holdsOnItsServer({ location, remoteState }: SlotRun): boolean {
    const machineId = machineIdOf(location);
    return (
      machineId !== null &&
      this.links.open(machineId) !== null &&
      liveOnItsMachine(readMachineState(remoteState)) !== null
    );
  }
}
