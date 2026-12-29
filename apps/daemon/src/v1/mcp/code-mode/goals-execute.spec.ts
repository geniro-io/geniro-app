import { afterAll, describe, expect, it, vi } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type { GoalWritersBroker } from '../../agents/services/goal-writers.broker';
import type { GoalsService } from '../../agents/services/goals.service';
import { GoalsTool } from '../tools/goals/goals.tool';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  lendSink,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

const GOAL = {
  id: 'g1',
  text: 'Ship the migration',
  source: 'agent',
  status: 'open',
  evidence: null,
};

function build() {
  const goals = {
    isTeamRun: async () => false,
    add: vi.fn(async (..._args: unknown[]) => ({
      status: 'ok',
      goals: [GOAL],
      changed: [GOAL],
    })),
  };
  const writers = { canWrite: () => true, isTeamMember: () => false };
  const modes = new GeniroToolsModeService();
  modes.set('code');
  const { server, codeMode } = buildExecuteServer(sandbox, modes, [
    new GoalsTool(
      goals as unknown as GoalsService,
      writers as unknown as GoalWritersBroker,
    ),
  ]);
  lendSink(codeMode);
  return { server, goals };
}

describe('goals called from a script that never read its description', () => {
  it('refuses a title sent beside the action with one line, writes nothing, and takes the call the line shows', async () => {
    const { server, goals } = build();

    const reply = await executeCall(
      server,
      `
        try {
          await geniro.goals({ action: 'add', title: 'Ship the migration' });
          return 'recorded';
        } catch (e) {
          return e.message;
        }
      `,
    );

    const refusal = String(executeAnswerOf(reply).result);
    expect(refusal).toBe(
      "INVALID_ARGS: unknown argument 'title' — this tool takes 'action', 'goals', 'id', 'text', 'check', 'status', 'evidence', 'picture', 'page'; for example {\"action\":\"add\",\"goals\":[{\"text\":\"The migration is shipped\",\"source\":\"agent\"}]}",
    );
    expect(refusal).not.toContain('\n');
    expect(goals.add).not.toHaveBeenCalled();

    const example = refusal.slice(refusal.indexOf('for example ') + 12);
    const again = await executeCall(
      server,
      `return await geniro.goals(${example});`,
    );
    expect(executeAnswerOf(again).error).toBeUndefined();
    expect(goals.add).toHaveBeenCalledTimes(1);
    expect(goals.add.mock.calls[0]?.[2]).toEqual([
      { text: 'The migration is shipped', source: 'agent' },
    ]);
  });

  it('writes nothing when a goal’s text and title disagree', async () => {
    const { server, goals } = build();

    const reply = await executeCall(
      server,
      `
        try {
          await geniro.goals({ action: 'add', goals: [{ text: 'Check CI', title: 'Get acceptance' }] });
          return 'recorded';
        } catch (e) {
          return e.message;
        }
      `,
    );

    expect(String(executeAnswerOf(reply).result)).toContain('send text once');
    expect(goals.add).not.toHaveBeenCalled();
  });

  it('shows the call that closes a goal, not one that adds, when a close is refused', async () => {
    const { server, goals } = build();

    const reply = await executeCall(
      server,
      `
        try {
          await geniro.goals({ action: 'complete', id: 'g1', status: 'achieved', title: 'Ship it' });
          return 'recorded';
        } catch (e) {
          return e.message;
        }
      `,
    );

    const refusal = String(executeAnswerOf(reply).result);
    expect(refusal).toMatch(
      /; for example \{"action":"complete","id":"g1","status":"achieved","evidence":"[^"]+"\}$/,
    );
    expect(refusal).not.toContain('"action":"add"');
    expect(refusal).not.toContain('\n');
    expect(goals.add).not.toHaveBeenCalled();
  });
});
