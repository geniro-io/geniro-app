import { ConflictException } from '@packages/common';
import { describe, expect, it } from 'vitest';

import type { GoalsWriteOutcome } from '../chat.types';
import type { GoalCheckService } from '../services/goal-check.service';
import type { GoalEvidenceService } from '../services/goal-evidence.service';
import type { GoalProofService } from '../services/goal-proof.service';
import type { GoalsService } from '../services/goals.service';
import { GoalsController } from './goals.controller';

describe('GoalsController', () => {
  it('keeps the user’s close of a closed goal a 409 GOAL_CLOSED', async () => {
    const reason = 'g1 is already closed (achieved) — nothing changed';
    const outcome: GoalsWriteOutcome = {
      status: 'unchanged',
      goals: [],
      reason,
    };
    const controller = new GoalsController(
      {
        close: () => Promise.resolve(outcome),
      } as unknown as GoalsService,
      {} as GoalCheckService,
      {} as GoalProofService,
      {} as GoalEvidenceService,
    );

    const closed = controller.close('run-1', 'g1', {
      status: 'achieved',
      evidence: 'done',
    });

    await expect(closed).rejects.toBeInstanceOf(ConflictException);
    await expect(closed).rejects.toMatchObject({
      errorCode: 'GOAL_CLOSED',
      message: reason,
    });
  });

  it('answers Run check of a command that is no longer the one shown with a 409', async () => {
    const controller = new GoalsController(
      {} as GoalsService,
      {
        runForUser: () =>
          Promise.resolve({
            status: 'refused',
            code: 'GOAL_CHECK_CHANGED',
            reason: 'another command now',
          } satisfies GoalsWriteOutcome),
      } as unknown as GoalCheckService,
      {} as GoalProofService,
      {} as GoalEvidenceService,
    );

    await expect(
      controller.runCheck('run-1', 'g1', { command: 'true', folder: '/repo' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
