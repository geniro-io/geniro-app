import { describe, expect, it, vi } from 'vitest';

import {
  type CloseTodoAnswer,
  type CommandCenterOps,
  HOST_CLOSE_TODO_TOOL,
} from '../../../agents/chat.types';
import { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import type { McpCallContext, McpListContext } from '../../mcp.types';
import { closeTodoResultText, readCloseTodoArgs } from './close-todo.reader';
import { CloseTodoTool } from './close-todo.tool';

const LISTING: McpListContext = {
  runId: 'manager-1',
  memberId: 'agent',
  conversationId: null,
};

const CONTEXT = {
  ...LISTING,
  caller: 'agent',
  requestId: 1,
} as McpCallContext;

function managing(): CommandCenterBroker {
  const managers = new CommandCenterBroker();
  managers.register('manager-1', 'agent', { managerRunId: 'manager-1' });
  return managers;
}

function ops(
  overrides: Partial<CommandCenterOps> = {},
): CommandCenterOpsBroker {
  const broker = new CommandCenterOpsBroker();
  const unused = () => Promise.reject(new Error('unused'));
  broker.install({
    tell: unused,
    note: unused,
    start: unused,
    archive: unused,
    restore: unused,
    read: unused,
    addTodo: unused,
    closeTodo: unused,
    answerQuestion: unused,
    resolveThread: unused,
    ...overrides,
  });
  return broker;
}

function textOf(result: { content: { text: string }[] }): string {
  return result.content[0]!.text;
}

describe('readCloseTodoArgs', () => {
  it('reads the id, and refuses none or an unknown key', () => {
    expect(readCloseTodoArgs({ id: 'i-1' })).toEqual({
      ok: true,
      query: { id: 'i-1' },
    });
    expect(readCloseTodoArgs({}).ok).toBe(false);
    expect(readCloseTodoArgs({ id: 'i-1', force: true }).ok).toBe(false);
  });
});

describe('CloseTodoTool', () => {
  it('is listed only to a turn the command center has a sink for', () => {
    expect(
      new CloseTodoTool(new CommandCenterBroker(), ops()).list(LISTING),
    ).toEqual([]);
    expect(
      new CloseTodoTool(managing(), ops())
        .list(LISTING)
        .map((listed) => listed.name),
    ).toEqual([HOST_CLOSE_TODO_TOOL]);
  });

  it("answers the user's own item as an error that says only they tick it off", async () => {
    const answer: CloseTodoAnswer = { status: 'not_yours', id: 'i-1' };
    const closeTodo = vi.fn(() => Promise.resolve(answer));

    const result = await new CloseTodoTool(managing(), ops({ closeTodo })).call(
      HOST_CLOSE_TODO_TOOL,
      { id: 'i-1' },
      CONTEXT,
    );

    expect(closeTodo).toHaveBeenCalledWith('manager-1', { id: 'i-1' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(closeTodoResultText(answer));
    expect(textOf(result)).toContain('only they can tick it off');
  });

  it('answers a tick as done, not as an error', async () => {
    const closeTodo = vi.fn(() =>
      Promise.resolve<CloseTodoAnswer>({
        status: 'closed',
        id: 'i-1',
        text: 'x',
      }),
    );

    const result = await new CloseTodoTool(managing(), ops({ closeTodo })).call(
      HOST_CLOSE_TODO_TOOL,
      { id: 'i-1' },
      CONTEXT,
    );

    expect(result.isError).toBe(false);
  });
});
