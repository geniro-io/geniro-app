import { expect, it, vi } from 'vitest';

import { HomeAsks } from '../../machines/services/home-asks.service';
import { RunHomes } from '../../machines/services/run-homes.registry';
import type { McpTool } from '../mcp.types';
import { HomeToolsService } from './home-tools.service';

it('does a call asked again under one id once', async () => {
  const call = vi.fn(async () => ({ content: [], isError: false }));
  const home = new HomeAsks(new RunHomes({} as never));
  new HomeToolsService(
    [{ handles: () => true, call } as unknown as McpTool],
    home,
  ).onModuleInit();
  const ask = {
    kind: 'tool' as const,
    name: 'update_task',
    args: {},
    memberId: 'agent',
    conversationId: null,
  };
  const once = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
  await home.ask('run', { ...ask, once });
  await home.ask('run', { ...ask, once, late: true });
  expect(call).toHaveBeenCalledTimes(1);
  await home.ask('run', ask);
  expect(call).toHaveBeenCalledTimes(2);
});
