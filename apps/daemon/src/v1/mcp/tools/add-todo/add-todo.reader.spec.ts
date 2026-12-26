import { describe, expect, it, vi } from 'vitest';

import {
  type AddTodoAnswer,
  type CommandCenterOps,
  HOST_ADD_TODO_TOOL,
} from '../../../agents/chat.types';
import { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import type { McpCallContext, McpListContext } from '../../mcp.types';
import { addTodoResultText, readAddTodoArgs } from './add-todo.reader';
import { AddTodoTool } from './add-todo.tool';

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

describe('readAddTodoArgs', () => {
  it('reads the words trimmed, the action, the thread and the link, and a null as left out', () => {
    expect(
      readAddTodoArgs({
        text: '  Merge it ',
        action: 'merge',
        thread: 't1',
        pr_url: 'https://github.com/acme/web/pull/7',
      }),
    ).toEqual({
      ok: true,
      query: {
        text: 'Merge it',
        action: 'merge',
        thread: 't1',
        pr_url: 'https://github.com/acme/web/pull/7',
      },
    });
    expect(readAddTodoArgs({ text: 'x', action: null, thread: null })).toEqual({
      ok: true,
      query: { text: 'x' },
    });
  });

  it('refuses blank words, an unknown action, a non-web link and an unknown key', () => {
    for (const args of [
      { text: '  ' },
      { text: 'x', action: 'delete' },
      { text: 'x', pr_url: 'file:///etc/passwd' },
      { text: 'x', done: true },
    ]) {
      expect(readAddTodoArgs(args).ok, JSON.stringify(args)).toBe(false);
    }
  });
});

describe('addTodoResultText', () => {
  it('says nothing was added for a repeat, a ticked item and an unresolved thread', () => {
    const answers: AddTodoAnswer[] = [
      { status: 'exists', id: 'i-1', text: 'x' },
      {
        status: 'closed_by_user',
        id: 'i-1',
        text: 'x',
        doneAt: '2026-12-26T10:00:00.000Z',
      },
      { status: 'unresolved', code: 'THREAD_NOT_FOUND', candidates: [] },
    ];
    for (const answer of answers) {
      expect(addTodoResultText(answer), answer.status).toContain(
        'Nothing was added',
      );
    }
    expect(addTodoResultText(answers[1]!)).toContain('already ticked');
  });
});

describe('AddTodoTool', () => {
  it('is listed only to a turn the command center has a sink for', () => {
    expect(
      new AddTodoTool(new CommandCenterBroker(), ops()).list(LISTING),
    ).toEqual([]);
    expect(
      new AddTodoTool(managing(), ops())
        .list(LISTING)
        .map((listed) => listed.name),
    ).toEqual([HOST_ADD_TODO_TOOL]);
  });

  it('hands the manager run and the arguments to the operations, and answers the new id', async () => {
    const answer: AddTodoAnswer = { status: 'added', id: 'i-1', text: 'x' };
    const addTodo = vi.fn(() => Promise.resolve(answer));

    const result = await new AddTodoTool(managing(), ops({ addTodo })).call(
      HOST_ADD_TODO_TOOL,
      { text: 'x' },
      CONTEXT,
    );

    expect(addTodo).toHaveBeenCalledWith('manager-1', { text: 'x' });
    expect(result.isError).toBe(false);
    expect(textOf(result)).toContain('id i-1');
  });

  it('answers a refusal of the operations as an error, and never reaches them with bad arguments', async () => {
    const addTodo = vi.fn(() => Promise.reject(new Error('not the manager')));
    const tool = new AddTodoTool(managing(), ops({ addTodo }));

    const refused = await tool.call(HOST_ADD_TODO_TOOL, { text: 'x' }, CONTEXT);
    const malformed = await tool.call(HOST_ADD_TODO_TOOL, {}, CONTEXT);

    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain('not the manager');
    expect(textOf(malformed)).toMatch(/^INVALID_ARGS: /);
    expect(addTodo).toHaveBeenCalledTimes(1);
  });
});
