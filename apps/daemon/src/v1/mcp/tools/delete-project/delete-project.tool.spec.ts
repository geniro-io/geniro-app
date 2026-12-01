import { describe, expect, it, vi } from 'vitest';

import {
  HOST_DELETE_PROJECT_TOOL,
  type HostResourceCard,
  type HostResourceOutcome,
} from '../../../agents/chat.types';
import type { ResourceCardBroker } from '../../../agents/services/resource-card.broker';
import {
  type ResourceCardAdapter,
  ResourceCardService,
} from '../../../agents/services/resource-card.service';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { DeleteProjectTool } from './delete-project.tool';

const textOf = (result: McpToolResult): string =>
  (result.content[0] as { text: string }).text;

const context = {
  runId: 'run-1',
  memberId: 'member-1',
  conversationId: null,
  whileCancellable: <T>(call: (signal: AbortSignal) => Promise<T>) =>
    call(new AbortController().signal),
} as unknown as McpCallContext;

const consequences = [
  { kind: 'deleted' as const, label: 'Board cards', detail: '2 cards' },
];

function harness(outcome: HostResourceOutcome) {
  const card: HostResourceCard = {
    toolName: HOST_DELETE_PROJECT_TOOL,
    plan: { projectId: 'p1', name: 'Atlas' },
    input: {
      resource: 'project',
      action: 'delete',
      name: 'Atlas',
      summary: 'Delete project Atlas',
      primary: 'Delete project',
      consequences,
    },
  };
  const adapter = {
    toolName: HOST_DELETE_PROJECT_TOOL,
    prepare: vi.fn(async () => ({ ok: true as const, card })),
    write: vi.fn(async () => outcome),
  } as unknown as ResourceCardAdapter;
  const resources = new ResourceCardService();
  resources.register(adapter);
  const propose = vi.fn(
    async (
      _runId: string,
      _memberId: string,
      _card: HostResourceCard,
    ): Promise<HostResourceOutcome> => outcome,
  );
  const broker = {
    canPropose: () => true,
    answersAtOnce: () => false,
    propose,
  } as unknown as ResourceCardBroker;
  return { tool: new DeleteProjectTool(broker, resources), propose };
}

describe('DeleteProjectTool', () => {
  it('raises a card that names what goes with the project, and reports the press', async () => {
    const { tool, propose } = harness({
      status: 'saved',
      id: 'p1',
      note: 'Deleted project Atlas, with 2 board cards.',
    });

    const result = await tool.call(
      'delete_project',
      { projectId: 'p1' },
      context,
    );

    expect(propose).toHaveBeenCalledOnce();
    expect(propose.mock.calls[0]?.[2].input.consequences).toEqual(consequences);
    expect(textOf(result)).toContain('Done: the user pressed Delete project');
  });

  it('reports nothing changed when the user keeps the project', async () => {
    const { tool } = harness({ status: 'declined' });

    const result = await tool.call(
      'delete_project',
      { projectId: 'p1' },
      context,
    );

    expect(textOf(result)).toContain('Nothing changed: the user declined');
  });
});
