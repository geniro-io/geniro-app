import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  HOST_DELETE_GROUP_TOOL,
  type HostResourceCard,
  type HostResourceOutcome,
} from '../../agents/chat.types';
import type { ResourceCardBroker } from '../../agents/services/resource-card.broker';
import { ResourceCardService } from '../../agents/services/resource-card.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
  ToolArgs,
} from '../mcp.types';
import { ResourceCardTool } from './resource-card-tool';
import { readToolArgs, toolInputSchema } from './tool-args';

const ArgsSchema = z.object({ groupId: z.string() }).strict();

class StubTool extends ResourceCardTool<{ groupId: string }> {
  readonly name = HOST_DELETE_GROUP_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<{ groupId: string }> {
    return readToolArgs(ArgsSchema, args);
  }

  protected instructions(_context: McpListContext): string {
    return 'Delete a group. Use it when asked. Do NOT guess.';
  }

  protected inputSchema(): Record<string, unknown> {
    return toolInputSchema(ArgsSchema);
  }
}

const CARD: HostResourceCard = {
  toolName: HOST_DELETE_GROUP_TOOL,
  plan: { groupId: 'g-1' },
  input: {
    resource: 'group',
    action: 'delete',
    name: 'Clients',
    summary: 'Delete group Clients',
    primary: 'Delete group',
  },
};

const context = {
  runId: 'run-1',
  memberId: 'agent',
  conversationId: null,
  whileCancellable: <T>(call: (signal: AbortSignal) => Promise<T>) =>
    call(new AbortController().signal),
} as unknown as McpCallContext;

const textOf = (result: McpToolResult): string =>
  (result.content[0] as { text: string }).text;

function harness(
  offered: boolean,
  propose: () => Promise<HostResourceOutcome>,
  prepare: () => Promise<unknown> = () =>
    Promise.resolve({ ok: true, card: CARD }),
) {
  const resources = new ResourceCardService();
  resources.register({
    toolName: HOST_DELETE_GROUP_TOOL,
    prepare: prepare as never,
    write: () => Promise.resolve({ status: 'saved' }),
  });
  const proposeSpy = vi.fn(propose);
  const broker = {
    canPropose: () => offered,
    answersAtOnce: () => false,
    propose: proposeSpy,
  } as unknown as ResourceCardBroker;
  return { tool: new StubTool(broker, resources), propose: proposeSpy };
}

describe('ResourceCardTool', () => {
  it('refuses a call where no card sink is offered, putting up no card', async () => {
    const { tool, propose } = harness(false, () =>
      Promise.resolve({ status: 'saved' }),
    );

    const result = await tool.call(
      HOST_DELETE_GROUP_TOOL,
      { groupId: 'g-1' },
      context,
    );

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Nothing changed');
    expect(propose).not.toHaveBeenCalled();
  });

  it('refuses arguments its reader cannot read, putting up no card', async () => {
    const { tool, propose } = harness(true, () =>
      Promise.resolve({ status: 'saved' }),
    );

    const result = await tool.call(
      HOST_DELETE_GROUP_TOOL,
      { group: 'g-1' },
      context,
    );

    expect(result.isError).toBe(true);
    expect(propose).not.toHaveBeenCalled();
  });

  it('answers a pressed card whose target moved as an error the agent reads', async () => {
    const { tool } = harness(true, () =>
      Promise.resolve({ status: 'not-saved', reason: 'the group changed' }),
    );

    const result = await tool.call(
      HOST_DELETE_GROUP_TOOL,
      { groupId: 'g-1' },
      context,
    );

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('the group changed');
  });

  it('answers a failure inside geniro as such, marked internal', async () => {
    const { tool } = harness(
      true,
      () => Promise.resolve({ status: 'saved' }),
      () => Promise.reject(new Error('database is locked')),
    );

    const result = await tool.call(
      HOST_DELETE_GROUP_TOOL,
      { groupId: 'g-1' },
      context,
    );

    expect(result.failure).toBe('internal');
    expect(textOf(result)).not.toContain('database is locked');
  });
});
