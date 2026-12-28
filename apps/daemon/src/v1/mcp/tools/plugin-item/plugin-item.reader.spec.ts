import { describe, expect, it } from 'vitest';

import {
  type HostPluginItemAnswer,
  type HostPluginItemInput,
} from '../../../agents/chat.types';
import { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import type { McpCallContext, McpListContext } from '../../mcp.types';
import { pluginItemResultText, readPluginItemArgs } from './plugin-item.reader';
import { PluginItemTool } from './plugin-item.tool';

const LISTING: McpListContext = {
  runId: 'manager-1',
  memberId: 'agent',
  conversationId: null,
};
const CONTEXT = { ...LISTING, caller: 'agent', requestId: 1 } as McpCallContext;

describe('readPluginItemArgs', () => {
  it('reads a listing and an action, and refuses a number with nothing to do', () => {
    expect(readPluginItemArgs({})).toMatchObject({ ok: true });
    expect(
      readPluginItemArgs({ message: 'p1', number: 2, action: 'start' }),
    ).toMatchObject({
      ok: true,
      query: { message: 'p1', number: 2, action: 'start' },
    });
    expect(readPluginItemArgs({ message: 'p1', number: 2 }).ok).toBe(false);
    expect(readPluginItemArgs({ number: 0, action: 'x' }).ok).toBe(false);
  });
});

describe('PluginItemTool', () => {
  it('is the manager’s alone, and answers with JSON first', async () => {
    const managers = new CommandCenterBroker();
    const asked: [string, HostPluginItemInput][] = [];
    const answer: HostPluginItemAnswer = {
      status: 'refused',
      code: 'NO_SUCH_ITEM',
      reason: 'no',
    };
    const tool = new PluginItemTool(managers, {
      forManager: async (runId, input) => {
        asked.push([runId, input]);
        return answer;
      },
    });
    expect(tool.list(LISTING)).toEqual([]);
    managers.register('manager-1', 'agent', { managerRunId: 'manager-1' });
    expect(tool.list(LISTING)).toHaveLength(1);

    await tool.call(
      'plugin_item',
      { message: 'p1', number: 9, action: 'start' },
      CONTEXT,
    );

    expect(asked).toEqual([
      ['manager-1', { message: 'p1', number: 9, action: 'start' }],
    ]);
    expect(JSON.parse(pluginItemResultText(answer).split('\n')[0]!)).toEqual(
      answer,
    );
  });
});
