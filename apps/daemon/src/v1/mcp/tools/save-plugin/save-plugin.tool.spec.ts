import { describe, expect, it, vi } from 'vitest';

import type { HostPluginOutcome } from '../../../agents/chat.types';
import type { PluginProposalBroker } from '../../../agents/services/plugin-proposal.broker';
import type {
  PluginProposalRead,
  PluginProposalService,
} from '../../../plugins/services/plugin-proposal.service';
import type { McpCallContext } from '../../mcp.types';
import { SavePluginTool } from './save-plugin.tool';

const CONTEXT = {
  runId: 'run-1',
  memberId: 'agent',
  conversationId: null,
  whileCancellable: <T>(call: (signal: AbortSignal) => Promise<T>) =>
    call(new AbortController().signal),
} as unknown as McpCallContext;

function setup(
  propose: () => Promise<HostPluginOutcome>,
  prepared: PluginProposalRead = {
    ok: true,
    proposal: { id: 'copy-1', slug: 'deploys' },
  } as unknown as PluginProposalRead,
) {
  const asked = vi.fn(propose);
  const settled: [string, boolean][] = [];
  const tool = new SavePluginTool(
    {
      canPropose: () => true,
      answersAtOnce: () => false,
      propose: asked,
    } as unknown as PluginProposalBroker,
    {
      prepare: async () => prepared,
      settled: async (id: string, standing: boolean) => {
        settled.push([id, standing]);
      },
    } as unknown as PluginProposalService,
  );
  return {
    asked,
    settled,
    call: () => tool.call('save_plugin', { dir: '/tmp/plugin' }, CONTEXT),
  };
}

describe('SavePluginTool', () => {
  it.each([
    ['stands after the call', { status: 'posted' as const }, true],
    ['was rejected', { status: 'declined' as const }, false],
    [
      'could not be put up',
      { status: 'unavailable' as const, reason: 'no turn' },
      false,
    ],
  ])(
    'says of the kept files whether their card %s',
    async (_what, outcome, standing) => {
      const { call, settled } = setup(async () => outcome);

      await call();

      expect(settled).toEqual([['copy-1', standing]]);
    },
  );

  it('lets the kept files go when raising the card throws', async () => {
    const { call, settled } = setup(async () => {
      throw new Error('SQLITE_BUSY');
    });

    expect((await call()).isError).toBe(true);
    expect(settled).toEqual([['copy-1', false]]);
  });

  it('answers a change built on files that moved on with PLUGIN_CHANGED and raises no card', async () => {
    const { call, asked } = setup(async () => ({ status: 'posted' }), {
      ok: false,
      code: 'PLUGIN_CHANGED',
      error: 'read again',
    });

    expect(await call()).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'PLUGIN_CHANGED: read again' }],
    });
    expect(asked).not.toHaveBeenCalled();
  });
});
