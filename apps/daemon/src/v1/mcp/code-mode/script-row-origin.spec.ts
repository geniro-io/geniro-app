import { afterAll, describe, expect, it, vi } from 'vitest';

import type { GeniroToolsMode } from '../../agents/chat.types';
import type { ActionBroker } from '../../agents/services/action.broker';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type { MilestoneBroker } from '../../agents/services/milestone.broker';
import type { RunOutcomeBroker } from '../../agents/services/run-outcome.broker';
import { scriptRowId } from '../../agents/utils/script-row-id';
import type { BaseMcpTool } from '../tools/base-mcp-tool';
import { MilestoneTool } from '../tools/milestone/milestone.tool';
import { PublishActionTool } from '../tools/publish-action/publish-action.tool';
import { RecordOutcomeTool } from '../tools/record-outcome/record-outcome.tool';
import {
  buildExecuteServer,
  EXECUTE_CALL,
  executeAnswerOf,
  executeCall,
  lendSink,
  post,
  rpc,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

/**
 * The three Geniro tools whose rows a script can make, each over a broker
 * stub: the broker is where the row is written, so it is the boundary the
 * tool's origin argument is read at. The harness persists only the code
 * mode's own tool_call and tool_result rows, so the row itself is pinned
 * by the broker specs beside each service.
 */
function brokers() {
  const milestone = {
    canUse: () => true,
    record: vi.fn(async (..._args: unknown[]) => ({
      status: 'recorded',
      seq: 1,
    })),
  };
  const outcomes = {
    canUse: () => true,
    recordThread: vi.fn(async (..._args: unknown[]) => ({
      status: 'recorded',
      seq: 1,
    })),
  };
  const actions = {
    canPublish: () => true,
    publish: vi.fn(async (..._args: unknown[]) => ({
      status: 'published',
      seq: 1,
    })),
  };
  const tools: BaseMcpTool[] = [
    new MilestoneTool(milestone as unknown as MilestoneBroker),
    new RecordOutcomeTool(outcomes as unknown as RunOutcomeBroker),
    new PublishActionTool(actions as unknown as ActionBroker),
  ];
  return { milestone, outcomes, actions, tools };
}

function build(mode: GeniroToolsMode = 'code') {
  const modes = new GeniroToolsModeService();
  modes.set(mode);
  const stubs = brokers();
  const { server, codeMode } = buildExecuteServer(sandbox, modes, stubs.tools);
  return { ...stubs, server, codeMode };
}

const SCRIPT = `
  await geniro.milestone({ text: 'Schema migrated', kind: 'done' });
  await geniro.record_outcome({ outcome: 'success', summary: 'Shipped' });
  await geniro.publish_action({ label: 'Ship', message: 'ship it' });
`;

/** The origin a broker was handed, wherever it sits among the call's arguments. */
function originOf(broker: { mock: { calls: unknown[][] } }): unknown {
  return broker.mock.calls[0]?.find(
    (arg) => typeof arg === 'object' && arg !== null && 'scriptCallId' in arg,
  );
}

describe('a script of Geniro calls stamps the rows its calls write', () => {
  it('hands each call the id of its own tool_call row as its origin', async () => {
    const { server, codeMode, milestone, outcomes, actions } = build();
    const { rows, openExecuteCall } = lendSink(codeMode);

    const reply = await executeCall(server, SCRIPT);

    expect(executeAnswerOf(reply).calls).toBe(3);
    expect(openExecuteCall).toHaveBeenCalledTimes(1);
    const calls = rows.filter((row) => row.kind === 'tool_call');
    expect(calls.map((row) => row.payload.id)).toEqual([
      scriptRowId(EXECUTE_CALL, 1),
      scriptRowId(EXECUTE_CALL, 2),
      scriptRowId(EXECUTE_CALL, 3),
    ]);
    expect(originOf(milestone.record)).toEqual({
      scriptCallId: scriptRowId(EXECUTE_CALL, 1),
    });
    expect(originOf(outcomes.recordThread)).toEqual({
      scriptCallId: scriptRowId(EXECUTE_CALL, 2),
    });
    expect(originOf(actions.publish)).toEqual({
      scriptCallId: scriptRowId(EXECUTE_CALL, 3),
    });
  });

  it('files every row under an execute call its CLI announced only after the script had started', async () => {
    const { server, codeMode, milestone } = build();
    const { rows, openExecuteCall, awaitExecuteCall } = lendSink(codeMode);
    openExecuteCall.mockReturnValue(null);
    awaitExecuteCall.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(EXECUTE_CALL), 50);
        }),
    );

    await executeCall(server, SCRIPT);

    expect(rows.map((row) => row.payload.parentCallId)).toEqual(
      rows.map(() => EXECUTE_CALL),
    );
    expect(originOf(milestone.record)).toEqual({
      scriptCallId: scriptRowId(EXECUTE_CALL, 1),
    });
  });

  it('gives no origin to the same tools called directly, outside any script', async () => {
    const { server, milestone, outcomes, actions } = build();

    await post(
      server,
      rpc('tools/call', {
        name: 'milestone',
        arguments: { text: 'Schema migrated', kind: 'done' },
      }),
    );
    await post(
      server,
      rpc('tools/call', {
        name: 'record_outcome',
        arguments: { outcome: 'success', summary: 'Shipped' },
      }),
    );
    await post(
      server,
      rpc('tools/call', {
        name: 'publish_action',
        arguments: { label: 'Ship', message: 'ship it' },
      }),
    );

    expect(milestone.record).toHaveBeenCalledTimes(1);
    expect(originOf(milestone.record)).toBeUndefined();
    expect(outcomes.recordThread).toHaveBeenCalledTimes(1);
    expect(originOf(outcomes.recordThread)).toBeUndefined();
    expect(actions.publish).toHaveBeenCalledTimes(1);
    expect(originOf(actions.publish)).toBeUndefined();
  });

  it('gives no origin to the calls of a script that no turn claimed', async () => {
    const { server, codeMode, milestone, outcomes, actions } = build();
    const { rows, openExecuteCall } = lendSink(codeMode);
    openExecuteCall.mockReturnValueOnce(null);

    const reply = await executeCall(server, SCRIPT);

    expect(executeAnswerOf(reply).calls).toBe(3);
    expect(rows.filter((row) => row.kind === 'tool_call')).toHaveLength(3);
    expect(milestone.record).toHaveBeenCalledTimes(1);
    expect(originOf(milestone.record)).toBeUndefined();
    expect(outcomes.recordThread).toHaveBeenCalledTimes(1);
    expect(originOf(outcomes.recordThread)).toBeUndefined();
    expect(actions.publish).toHaveBeenCalledTimes(1);
    expect(originOf(actions.publish)).toBeUndefined();
  });
});
