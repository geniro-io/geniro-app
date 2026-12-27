import { describe, expect, it, vi } from 'vitest';

import type { CallBroker } from '../../../teams/services/call-broker.service';
import type { CallEnvelope } from '../../../teams/teams.types';
import type { McpCallContext } from '../../mcp.types';
import { brokerOnly } from '../__tests__/agent-calls-double';
import { AwaitAgentTool } from './await-agent.tool';

function toolAnswering(envelope: CallEnvelope): AwaitAgentTool {
  const calls = {
    awaitAgent: vi.fn(() => Promise.resolve(envelope)),
    unreadTeamNotes: () => 0,
    currentStage: () => null,
  } as unknown as CallBroker;
  return new AwaitAgentTool(calls, brokerOnly(calls));
}

const context = {
  runId: 'run-1',
  memberId: 'orch',
  conversationId: null,
  caller: 'orch',
  requestId: 1,
  remote: false,
  whileCancellable: (run) => run(new AbortController().signal),
} satisfies McpCallContext;

describe('await_agent', () => {
  it('answers an already collected call as a result, not as an error', async () => {
    const tool = toolAnswering({
      status: 'already_collected',
      call_id: 'call-1',
      can_receive_new: true,
    });

    const result = await tool.call(tool.name, { call_id: 'call-1' }, context);

    expect(result.isError).toBe(false);
    expect(JSON.parse(result.content[0]?.text ?? '')).toEqual({
      status: 'already_collected',
      call_id: 'call-1',
      can_receive_new: true,
    });
  });

  it('still answers a refusal as an error', async () => {
    const tool = toolAnswering({
      status: 'error',
      error: "UNKNOWN_CALL: no un-collected async call 'call-9' started by you",
    });

    const result = await tool.call(tool.name, { call_id: 'call-9' }, context);

    expect(result.isError).toBe(true);
  });
});
