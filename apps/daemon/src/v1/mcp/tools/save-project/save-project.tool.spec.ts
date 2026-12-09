import { describe, expect, it, vi } from 'vitest';

import {
  HOST_SAVE_PROJECT_TOOL,
  type HostResourceCard,
  type HostResourceOutcome,
} from '../../../agents/chat.types';
import type { ResourceCardBroker } from '../../../agents/services/resource-card.broker';
import {
  type ResourceCardAdapter,
  ResourceCardService,
} from '../../../agents/services/resource-card.service';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { SaveProjectTool } from './save-project.tool';

const textOf = (result: McpToolResult): string =>
  (result.content[0] as { text: string }).text;

const context = {
  runId: 'run-1',
  memberId: 'member-1',
  conversationId: null,
  whileCancellable: <T>(call: (signal: AbortSignal) => Promise<T>) =>
    call(new AbortController().signal),
} as unknown as McpCallContext;

/** The adapter's prepare and write are stand-ins: only the tool's own behaviour is under test here. */
function harness(outcome: HostResourceOutcome) {
  const card: HostResourceCard = {
    toolName: HOST_SAVE_PROJECT_TOOL,
    plan: { mode: 'create' },
    input: {
      resource: 'project',
      action: 'create',
      name: 'Atlas',
      summary: 'Create project Atlas',
      primary: 'Create project',
    },
  };
  const adapter = {
    toolName: HOST_SAVE_PROJECT_TOOL,
    prepare: vi.fn(async () => ({ ok: true as const, card })),
    write: vi.fn(async () => outcome),
  } as unknown as ResourceCardAdapter;
  const resources = new ResourceCardService();
  resources.register(adapter);
  const propose = vi.fn(async (): Promise<HostResourceOutcome> => outcome);
  const broker = {
    canPropose: () => true,
    answersAtOnce: () => false,
    propose,
  } as unknown as ResourceCardBroker;
  return { tool: new SaveProjectTool(broker, resources), propose, adapter };
}

describe('SaveProjectTool', () => {
  it('refuses a write its checks would fail, with no card', async () => {
    const { tool, propose, adapter } = harness({ status: 'declined' });
    vi.mocked(adapter.prepare).mockResolvedValueOnce({
      ok: false,
      code: 'FOLDER_ALREADY_A_PROJECT',
      message: 'Board already uses that folder',
    });

    const result = await tool.call(
      'save_project',
      { name: 'Atlas', folder: '/work/atlas' },
      context,
    );

    expect(textOf(result)).toBe(
      'FOLDER_ALREADY_A_PROJECT: Board already uses that folder',
    );
    expect(result.isError).toBe(true);
    expect(propose).not.toHaveBeenCalled();
  });

  it('reports the project as created when the user presses Create project', async () => {
    const { tool, propose } = harness({
      status: 'saved',
      id: 'p1',
      note: 'Board key ATL.',
    });

    const result = await tool.call(
      'save_project',
      { name: 'Atlas', folder: '/work/atlas' },
      context,
    );

    expect(propose).toHaveBeenCalledOnce();
    expect(textOf(result)).toContain('Done: the user pressed Create project');
    expect(textOf(result)).toContain('id: p1');
  });

  it('puts the card of a script call up with that call’s origin, and none outside a script', async () => {
    const { tool, propose } = harness({ status: 'declined' });

    await tool.call(
      'save_project',
      { name: 'Atlas', folder: '/work/atlas' },
      {
        ...context,
        scriptCallId: 'x1#2',
      },
    );
    await tool.call(
      'save_project',
      { name: 'Atlas', folder: '/work/atlas' },
      context,
    );

    const calls = propose.mock.calls as unknown[][];
    expect(calls[0]?.[4]).toEqual({ scriptCallId: 'x1#2' });
    expect(calls[1]?.[4]).toBeUndefined();
  });

  it('reports nothing changed when the user declines', async () => {
    const { tool } = harness({ status: 'declined' });

    const result = await tool.call(
      'save_project',
      { name: 'Atlas', folder: '/work/atlas' },
      context,
    );

    expect(textOf(result)).toContain('Nothing changed: the user declined');
  });

  it('reports not saved when the project moved while the card waited', async () => {
    const { tool } = harness({
      status: 'not-saved',
      reason: 'the project changed after this card was shown',
    });

    const result = await tool.call(
      'save_project',
      { projectId: 'p1', name: 'Atlas', folder: '/work/atlas' },
      context,
    );

    expect(textOf(result)).toContain(
      'Not saved: the project changed after this card was shown',
    );
  });
});
