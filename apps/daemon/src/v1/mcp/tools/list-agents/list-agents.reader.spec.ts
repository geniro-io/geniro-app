import { describe, expect, it } from 'vitest';

import { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import type { AgentCallsService } from '../../../teams/services/agent-calls.service';
import type { McpListContext } from '../../mcp.types';
import { ListAgentsTool } from './list-agents.tool';

const LISTING: McpListContext = {
  runId: 'manager-1',
  memberId: 'agent',
  conversationId: null,
};

describe('ListAgentsTool', () => {
  it('is listed to a chat that starts threads, though it calls no agent itself', () => {
    const managers = new CommandCenterBroker();
    const tool = new ListAgentsTool(
      { offers: () => false } as unknown as AgentCallsService,
      managers,
    );
    expect(tool.list(LISTING)).toEqual([]);

    managers.register('manager-1', 'agent', { managerRunId: 'manager-1' });

    expect(tool.list(LISTING).map(({ name }) => name)).toEqual(['list_agents']);
  });
});
