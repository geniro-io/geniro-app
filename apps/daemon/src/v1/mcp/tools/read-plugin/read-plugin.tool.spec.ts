import { describe, expect, it, vi } from 'vitest';

import type { PluginProposalBroker } from '../../../agents/services/plugin-proposal.broker';
import type {
  PluginCopy,
  PluginListing,
  PluginProposalService,
} from '../../../plugins/services/plugin-proposal.service';
import type { McpCallContext } from '../../mcp.types';
import { ReadPluginTool } from './read-plugin.tool';

const CONTEXT = {
  runId: 'run-1',
  memberId: 'agent',
  conversationId: null,
} as unknown as McpCallContext;

const LISTING: PluginListing = {
  slug: 'deploys',
  name: 'Deploys',
  state: 'approved',
  kind: 'page',
  folders: ['/srv/deploys'],
};

const COPY: PluginCopy = {
  slug: 'deploys',
  dir: '/tmp/geniro-plugin-deploys-x',
  state: 'approved',
  error: null,
  base: 'a'.repeat(64),
  files: ['index.html', 'plugin.yaml'],
  sample: { n: 1 },
};

function setup(offered = true) {
  const canPropose = vi.fn(() => offered);
  const proposals = {
    listFor: vi.fn(async (runId: string) =>
      runId === 'run-1' ? [LISTING] : [],
    ),
    copyFor: vi.fn(async (runId: string, slug: string) =>
      runId === 'run-1' && slug === 'deploys' ? COPY : null,
    ),
  };
  const tool = new ReadPluginTool(
    { canPropose } as unknown as PluginProposalBroker,
    proposals as unknown as PluginProposalService,
  );
  const call = async (args: Record<string, unknown>) => {
    const { content, isError } = await tool.call('read_plugin', args, CONTEXT);
    const [first] = content;
    return { text: first?.type === 'text' ? first.text : '', isError };
  };
  return { tool, call, proposals };
}

describe('ReadPluginTool', () => {
  it("lists the chat's plugins without a slug, and answers a copy with the version to quote for one", async () => {
    const { call } = setup();

    const listed = await call({});
    expect(JSON.parse(listed.text)).toEqual({ plugins: [LISTING] });
    const copied = await call({ slug: 'deploys' });
    expect(copied.isError).toBe(false);
    expect(JSON.parse(copied.text)).toEqual(COPY);
  });

  it('refuses a plugin the chat does not show', async () => {
    const { call } = setup();

    expect(await call({ slug: 'elsewhere' })).toMatchObject({ isError: true });
  });

  it('is neither listed nor answered where plugins cannot be proposed', async () => {
    const { tool, call, proposals } = setup(false);

    expect(tool.list(CONTEXT)).toEqual([]);
    expect(await call({ slug: 'deploys' })).toMatchObject({ isError: true });
    expect(proposals.copyFor).not.toHaveBeenCalled();
  });
});
