import { afterAll, describe, expect, it, vi } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type { RunOutcomeBroker } from '../../agents/services/run-outcome.broker';
import { RecordOutcomeTool } from '../tools/record-outcome/record-outcome.tool';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  lendSink,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

const PR = {
  pr_number: 12,
  pr_url: 'https://github.com/o/r/pull/12',
  draft: true,
  review_rounds: 1,
  acceptance: 'not_yet',
};

function build() {
  const outcomes = {
    canUse: () => true,
    recordThread: vi.fn(async (..._args: unknown[]) => ({
      status: 'recorded',
      seq: 1,
    })),
    record: vi.fn(async (..._args: unknown[]) => ({
      status: 'recorded',
      seq: 2,
      questionsAsked: 0,
    })),
  };
  const modes = new GeniroToolsModeService();
  modes.set('code');
  const { server, codeMode } = buildExecuteServer(sandbox, modes, [
    new RecordOutcomeTool(outcomes as unknown as RunOutcomeBroker),
  ]);
  lendSink(codeMode);
  return { server, outcomes };
}

describe('record_outcome from a script that never read its description', () => {
  it('refuses a pull request sent beside the outcome by naming its fields, and records nothing', async () => {
    const { server, outcomes } = build();

    const reply = await executeCall(
      server,
      `
        try {
          await geniro.record_outcome({
            outcome: 'success',
            summary: 'Shipped',
            pr: { number: 12, url: 'https://github.com/o/r/pull/12' },
          });
          return 'recorded';
        } catch (e) {
          return e.message;
        }
      `,
    );

    const refusal = String(executeAnswerOf(reply).result);
    for (const word of [
      ...Object.keys(PR),
      'accepted',
      'changes_requested',
      'not_yet',
      'not_needed',
      'in a second call of its own',
    ]) {
      expect(refusal).toContain(word);
    }
    expect(outcomes.recordThread).not.toHaveBeenCalled();
    expect(outcomes.record).not.toHaveBeenCalled();
  });

  it('records both the outcome and the pull request in the one attempt that follows the refusal', async () => {
    const { server, outcomes } = build();

    const reply = await executeCall(
      server,
      `
        await geniro.record_outcome({ outcome: 'success', summary: 'Shipped' });
        await geniro.record_outcome(${JSON.stringify(PR)});
        return 'both';
      `,
    );

    expect(executeAnswerOf(reply)).toMatchObject({ result: 'both', calls: 2 });
    expect(outcomes.recordThread).toHaveBeenCalledTimes(1);
    expect(outcomes.recordThread.mock.calls[0]?.[3]).toMatchObject({
      kind: 'success',
      summary: 'Shipped',
    });
    expect(outcomes.record).toHaveBeenCalledTimes(1);
    expect(outcomes.record.mock.calls[0]?.[3]).toMatchObject({
      prNumber: 12,
      prUrl: PR.pr_url,
      draft: true,
      reviewRounds: 1,
      acceptance: 'not_yet',
    });
  });
});
