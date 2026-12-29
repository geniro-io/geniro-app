import { describe, expect, it } from 'vitest';

import type { ProjectQueueService } from '../../projects/services/project-queue.service';
import { ApprovalRegistry } from './approval-registry';
import { AutopilotSlotHolds } from './autopilot-slot-holds.service';
import type { RunLiveWork } from './run-live-work.service';

function setUp(heldBy: (runId: string) => string | null = () => null): {
  approvals: ApprovalRegistry;
  installed: () => ((runId: string) => boolean) | null;
} {
  const approvals = new ApprovalRegistry();
  let reader: ((runId: string) => boolean) | null = null;
  const queue = {
    useSlotHoldsBetweenTurns: (next: (runId: string) => boolean) => {
      reader = next;
    },
  } as unknown as ProjectQueueService;
  new AutopilotSlotHolds(queue, approvals, {
    heldBy,
  } as unknown as RunLiveWork).onModuleInit();
  return { approvals, installed: () => reader };
}

describe('AutopilotSlotHolds', () => {
  it('holds the slot of a run whose question card waits on the user', () => {
    const { approvals, installed } = setUp();
    approvals.track({
      runId: 'run-1',
      memberId: 'main',
      requestId: 'q-1',
      toolName: 'ask_user_question',
      input: {},
      question: true,
      origin: 'geniro',
      deferred: true,
      respond: () => true,
    });

    expect(installed()?.('run-1')).toBe(true);
    expect(installed()?.('run-2')).toBe(false);
  });

  it('holds the slot of a run whose work outside a turn is still out', () => {
    const { installed } = setUp((runId) =>
      runId === 'run-1' ? 'monitor' : null,
    );

    expect(installed()?.('run-1')).toBe(true);
    expect(installed()?.('run-2')).toBe(false);
  });
});
