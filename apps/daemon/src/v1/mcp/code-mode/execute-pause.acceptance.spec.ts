import { afterAll, describe, expect, it } from 'vitest';

import { heldTimer } from '../../../__tests__/frozen-clock';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { toolCallHandBackMs } from '../../agents/utils/tool-call-hand-back';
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
function deploying(options: SinkOptions = {}, onLook?: () => void) {
  const looks: number[] = [];
  const modes = new GeniroToolsModeService();
  modes.set('code');
  const { server, codeMode } = buildExecuteServer(sandbox, modes, [
    new FakeTool('deploy_state', 'Reads the deploy.', () => {
      looks.push(Date.now());
      onLook?.();
      return {
        content: [
          { type: 'text', text: JSON.stringify({ ready: looks.length === 3 }) },
        ],
        isError: false,
      };
    }),
  ]);
  const { deliverLater } = lendSink(codeMode, options);
  return { server, looks, deliverLater };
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
    // Never fired: a script slow to get here is refused its pause, not handed back.
    heldTimer(toolCallHandBackMs(5_000));

    const answer = executeAnswerOf(
      await executeCall(
        server,
        "await geniro.update_task({ id: 't1' }); await sleep(8_000);",
      ),
    );

    expect(answer.error).toMatchObject({
      kind: 'runtime',
      message: expect.stringContaining(
        'left for this script to answer in time',
      ),
    });
    expect(
      answer.started?.calls.map(({ call, state }) => [call, state]),
    ).toEqual([['geniro.update_task({"id":"t1"})', 'done']]);
  });

  describe('whose turn ended by itself while it slept', () => {
    const LOOK_AGAIN =
      'await geniro.deploy_state({}); await sleep(300); await geniro.deploy_state({}); return "went on";';

    it.each([
      ['with no turn after it', null],
      ['with the next turn already running', { turn: 2 }],
    ])('runs nothing after the pause, %s', async (_when, next) => {
      let turn: object | null = { turn: 1 };
      // Once the first look is answered, before the pause after it can end.
      const { server, looks } = deploying({ turn: () => turn }, () => {
        setImmediate(() => {
          turn = next;
        });
      });

      const answer = executeAnswerOf(await executeCall(server, LOOK_AGAIN));
      expect(answer.error).toMatchObject({
        kind: 'cancelled',
        message: expect.stringContaining('turn ended while it slept'),
      });
      expect(answer.started?.calls).toHaveLength(1);
      expect(looks).toHaveLength(1);
    });

    it('still delivers the result of a call it had out', async () => {
      let turn: object | null = { turn: 1 };
      let finish: (() => void) | null = null;
      const modes = new GeniroToolsModeService();
      modes.set('code');
      const slow = new FakeTool('slow_save', 'Saves slowly.', () => ({
        content: [{ type: 'text', text: 'saved late' }],
        isError: false,
      }));
      const save = slow.call.bind(slow);
      slow.call = async (...args) => {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return save(...args);
      };
      const { server, codeMode } = buildExecuteServer(sandbox, modes, [slow]);
      const { deliverLater } = lendSink(codeMode, { turn: () => turn });

      const answering = executeCall(
        server,
        'await Promise.all([geniro.slow_save({}), sleep(300)]);',
      );
      await expect.poll(() => finish).not.toBeNull();
      turn = null;
      expect(executeAnswerOf(await answering).error?.kind).toBe('waiting');
      (finish as (() => void) | null)?.();

      await expect
        .poll(() => deliverLater.mock.calls[0]?.[1])
        .toContain('saved late');
    });

    it.each([
      ['a sub-agent, which works on after the turn', { executeCall: null }],
      ['work the CLI does with no turn running', { turn: () => null }],
    ])('goes on when it was started by %s', async (_who, options) => {
      let turn: object | null = { turn: 1 };
      const { server, looks } = deploying({ turn: () => turn, ...options });

      const answering = executeCall(server, LOOK_AGAIN);
      await expect.poll(() => looks.length).toBe(1);
      turn = null;

      expect(executeAnswerOf(await answering).result).toBe('went on');
      expect(looks).toHaveLength(2);
    });
  });
});
