import { afterAll, describe, expect, it } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  FakeTool,
  lendSink,
  post,
  type SinkOptions,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

/** A deploy that is ready on the third look. */
function deploying(options: SinkOptions = {}) {
  const looks: number[] = [];
  const modes = new GeniroToolsModeService();
  modes.set('code');
  const { server, codeMode } = buildExecuteServer(sandbox, modes, [
    new FakeTool('deploy_state', 'Reads the deploy.', () => {
      looks.push(Date.now());
      return {
        content: [
          { type: 'text', text: JSON.stringify({ ready: looks.length === 3 }) },
        ],
        isError: false,
      };
    }),
  ]);
  lendSink(codeMode, options);
  return { server, looks };
}

describe('execute — a script that pauses', () => {
  it('looks again after each pause until what it waits for is there', async () => {
    const { server, looks } = deploying();

    const answer = executeAnswerOf(
      await executeCall(
        server,
        'while (!(await geniro.deploy_state({})).ready) { await sleep(100); } return "ready";',
      ),
    );

    expect(answer).toEqual({ result: 'ready', logs: [], calls: 3 });
    expect((looks[2] ?? 0) - (looks[0] ?? 0)).toBeGreaterThanOrEqual(190);
  });

  it('never makes the call after a pause the agent’s stop interrupted', async () => {
    const { server, looks } = deploying();

    const answering = executeCall(
      server,
      'await geniro.deploy_state({}); await sleep(9_000); await geniro.deploy_state({});',
    );
    await expect.poll(() => looks.length).toBe(1);
    await post(server, {
      jsonrpc: '2.0',
      method: 'notifications/cancelled',
      params: { requestId: 1 },
    }).catch(() => undefined);

    expect(executeAnswerOf(await answering).error?.kind).toBe('cancelled');
    expect(looks).toHaveLength(1);
  });

  it('refuses a pause the agent’s own tool call would not outlast, and says which calls took effect', async () => {
    const { server } = deploying({ toolCallDeadlineMs: 5_000 });

    const answer = executeAnswerOf(
      await executeCall(
        server,
        "await geniro.update_task({ id: 't1' }); await sleep(8_000);",
      ),
    );

    expect(answer.error).toMatchObject({
      kind: 'runtime',
      message: expect.stringContaining("would outlast this agent's tool call"),
    });
    expect(
      answer.started?.calls.map(({ call, state }) => [call, state]),
    ).toEqual([['geniro.update_task({"id":"t1"})', 'done']]);
  });
});
