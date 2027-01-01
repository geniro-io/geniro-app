import { describe, expect, it, vi } from 'vitest';

import {
  type CommandCenterOps,
  HOST_TELL_THREADS_TOOL,
  TELL_THREADS_MAX_TARGETS,
  type TellThreadsAnswer,
} from '../../../agents/chat.types';
import { AnalysisBroker } from '../../../agents/services/analysis.broker';
import { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import { ProjectChatBroker } from '../../../agents/services/project-chat.broker';
import { TeamBuilderBroker } from '../../../agents/services/team-builder.broker';
import type { ThreadDeliveryService } from '../../../teams/services/thread-delivery.service';
import type { McpCallContext, McpListContext } from '../../mcp.types';
import { ListThreadsTool } from '../list-threads/list-threads.tool';
import { MessageThreadTool } from '../message-thread/message-thread.tool';
import {
  readTellThreadsArgs,
  tellThreadsResultText,
} from './tell-threads.reader';
import { TellThreadsTool } from './tell-threads.tool';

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

const SENT: TellThreadsAnswer = {
  sent: [
    {
      to: 't1',
      runId: 'thread-1',
      title: 'Billing cache',
      outcome: 'joined',
      code: null,
    },
  ],
  unresolved: [],
};

function ops(
  overrides: Partial<CommandCenterOps> = {},
): CommandCenterOpsBroker {
  const broker = new CommandCenterOpsBroker();
  broker.install({
    tell: () => Promise.resolve(SENT),
    note: () => Promise.reject(new Error('unused')),
    start: () => Promise.reject(new Error('unused')),
    archive: () => Promise.reject(new Error('unused')),
    restore: () => Promise.reject(new Error('unused')),
    read: () => Promise.reject(new Error('unused')),
    addTodo: () => Promise.reject(new Error('unused')),
    closeTodo: () => Promise.reject(new Error('unused')),
    answerQuestion: () => Promise.reject(new Error('unused')),
    resolveThread: () => Promise.reject(new Error('unused')),
    ...overrides,
  });
  return broker;
}

function tool(
  managers: CommandCenterBroker,
  commandOps: CommandCenterOpsBroker,
): TellThreadsTool {
  return new TellThreadsTool(managers, commandOps);
}

function textOf(result: { content: { text: string }[] }): string {
  return result.content[0]!.text;
}

function listedNamesFor(
  managers: CommandCenterBroker,
  commandOps: CommandCenterOpsBroker,
): string[] {
  const gates = {
    analysis: new AnalysisBroker(),
    teamBuilders: new TeamBuilderBroker(),
    projectChats: new ProjectChatBroker(),
    commandCenters: managers,
  };
  const threads = {} as ThreadDeliveryService;
  return [
    new TellThreadsTool(managers, commandOps),
    new ListThreadsTool(threads, gates),
    new MessageThreadTool(threads, gates),
  ]
    .flatMap((listed) => listed.list(LISTING))
    .map((listed) => listed.name);
}

describe('readTellThreadsArgs', () => {
  it('reads the threads and the message, and asks for a reply when expect_reply is left out', () => {
    expect(
      readTellThreadsArgs({ to: ['t1', 't2'], message: 'rebase on main' }),
    ).toEqual({
      ok: true,
      query: {
        to: ['t1', 't2'],
        message: 'rebase on main',
        expect_reply: true,
      },
    });
    expect(
      readTellThreadsArgs({ to: ['t1'], message: 'x', watch: false }),
    ).toEqual({
      ok: true,
      query: { to: ['t1'], message: 'x', expect_reply: true, watch: false },
    });
  });

  it('refuses no thread, too many threads, a missing message and an unknown key', () => {
    expect(readTellThreadsArgs({ to: [], message: 'x' }).ok).toBe(false);
    expect(
      readTellThreadsArgs({
        to: Array.from(
          { length: TELL_THREADS_MAX_TARGETS + 1 },
          (_, index) => `t${index + 1}`,
        ),
        message: 'x',
      }).ok,
    ).toBe(false);
    expect(readTellThreadsArgs({ to: ['t1'] }).ok).toBe(false);
    expect(
      readTellThreadsArgs({ to: ['t1'], message: 'x', wakes: true }).ok,
    ).toBe(false);
  });
});

describe('tellThreadsResultText', () => {
  it('says the threads are watched, or no longer watched, when the call set it', () => {
    expect(tellThreadsResultText({ ...SENT, watch: true })).toContain(
      '\nWatching t1: the next finish of each wakes you once, and that wake ends its watch.\n',
    );
    expect(tellThreadsResultText({ ...SENT, watch: false })).toContain(
      '\nNo longer watching t1: a finish only puts a Done card in your chat.\n',
    );
    expect(tellThreadsResultText(SENT)).not.toMatch(/watching/i);
  });

  it('tells the manager a sent message needs no polling, and says so for an unresolved one', () => {
    expect(tellThreadsResultText(SENT)).toBe(
      `${JSON.stringify(SENT)}\nEach thread above got the message. A reply reaches you as a message of your own; do not poll for it.`,
    );
    const unresolved: TellThreadsAnswer = {
      sent: [],
      unresolved: [
        {
          to: 'billing',
          code: 'AMBIGUOUS_TARGET',
          candidates: [
            { handle: 't1', title: 'Billing cache' },
            { handle: 't2', title: 'Billing invoices' },
          ],
        },
      ],
    };
    expect(tellThreadsResultText(unresolved)).toContain(
      'Nothing was sent. Ask the user which threads they meant',
    );
  });

  it('names the threads that did not get the message, and those it waits at, instead of saying every thread got it', () => {
    const mixed: TellThreadsAnswer = {
      sent: [
        {
          to: 't1',
          runId: 'thread-1',
          title: 'A',
          outcome: 'woken',
          code: null,
        },
        {
          to: 't2',
          runId: 'thread-2',
          title: 'B',
          outcome: 'refused',
          code: 'INBOX_FULL',
        },
        {
          to: 't3',
          runId: 'thread-3',
          title: 'C',
          outcome: 'waiting',
          code: 'running_turn',
        },
      ],
      unresolved: [],
    };

    const text = tellThreadsResultText(mixed);

    expect(text).toContain('Not delivered to t2 (INBOX_FULL)');
    expect(text).toContain('Waiting at t3 (running_turn)');
    expect(text).not.toContain('Each thread above got the message');
  });

  it('does not claim a thread got the message when its computer went silent, nor that what the user allowed is gone', () => {
    const text = tellThreadsResultText({
      sent: [
        { ...SENT.sent[0]!, outcome: 'unknown', code: 'MACHINE_ANSWER_LOST' },
      ],
      unresolved: [],
      permission: {
        status: 'given',
        until: '2027-01-01T09:19:00.000Z',
        leftOut: 0,
      },
    });
    expect(text).toContain('No word from t1');
    expect(text).toContain('not confirmed, and it ends nothing');
    expect(text).toContain('until 2027-01-01T09:19:00.000Z');
    expect(text).not.toContain('got the user');
    expect(text).not.toContain('Each thread above got the message');
  });

  it('says for whom an ended permission is not over yet, while its computer is silent', () => {
    const ended = (waiting: string[]) =>
      tellThreadsResultText({
        sent: [],
        unresolved: [],
        permission: { status: 'ended', waiting },
      });
    expect(ended([])).toContain('allowed these threads is over');
    expect(ended([])).not.toContain('Not over yet');
    expect(ended(['t1'])).toContain('Not over yet for t1');
    expect(ended(['t1'])).not.toContain('allowed these threads is over');
  });

  it('says a refused thread keeps its watch, and names only the delivered threads as watched', () => {
    const mixed: TellThreadsAnswer = {
      sent: [
        {
          to: 't1',
          runId: 'thread-1',
          title: 'A',
          outcome: 'woken',
          code: null,
        },
        {
          to: 't2',
          runId: 'thread-2',
          title: 'B',
          outcome: 'refused',
          code: 'REPEATED_MESSAGE',
        },
        {
          to: 't3',
          runId: 'thread-3',
          title: 'C',
          outcome: 'waiting',
          code: 'running_turn',
        },
      ],
      unresolved: [],
      watch: true,
    };

    const lines = tellThreadsResultText(mixed).split('\n');

    expect(
      lines.find((line) => line.startsWith('Not delivered to t2')),
    ).toContain('their watch is unchanged');
    expect(lines).toContain(
      'Watching t1, t3: the next finish of each wakes you once, and that wake ends its watch.',
    );
    expect(
      tellThreadsResultText({ ...mixed, watch: false }).split('\n'),
    ).toContain(
      'No longer watching t1, t3: a finish only puts a Done card in your chat.',
    );
  });

  it('says a send refused everywhere left every watch unchanged, and claims no watch', () => {
    const refused: TellThreadsAnswer = {
      sent: [
        {
          to: 't2',
          runId: 'thread-2',
          title: 'B',
          outcome: 'refused',
          code: 'REPEATED_MESSAGE',
        },
      ],
      unresolved: [],
    };

    const text = tellThreadsResultText(refused);

    expect(text).toContain(
      'Not delivered to t2 (REPEATED_MESSAGE): those threads did not get the message, and their watch is unchanged.',
    );
    expect(text).not.toMatch(/watching/i);
  });
});

describe('TellThreadsTool', () => {
  it('is listed only to a turn the command center has a sink for', () => {
    const managers = new CommandCenterBroker();

    expect(tool(managers, ops()).list(LISTING)).toEqual([]);

    managers.register('manager-1', 'agent', { managerRunId: 'manager-1' });

    expect(
      tool(managers, ops())
        .list(LISTING)
        .map((listed) => listed.name),
    ).toEqual([HOST_TELL_THREADS_TOOL]);
  });

  it('lists tell_threads on a manager turn, and neither list_threads nor message_thread', () => {
    const managers = new CommandCenterBroker();
    managers.register('manager-1', 'agent', { managerRunId: 'manager-1' });

    const names = listedNamesFor(managers, ops());

    expect(names).toContain(HOST_TELL_THREADS_TOOL);
    expect(names).not.toContain('list_threads');
    expect(names).not.toContain('message_thread');
  });

  it('lists list_threads and message_thread, and not tell_threads, on an ordinary chat turn', () => {
    const names = listedNamesFor(new CommandCenterBroker(), ops());

    expect(names).toContain('list_threads');
    expect(names).toContain('message_thread');
    expect(names).not.toContain(HOST_TELL_THREADS_TOOL);
  });

  it('hands the manager run and the arguments to the operations, and answers what they sent', async () => {
    const tell = vi.fn(() => Promise.resolve(SENT));
    const managers = new CommandCenterBroker();
    managers.register('manager-1', 'agent', { managerRunId: 'manager-1' });

    const result = await tool(managers, ops({ tell })).call(
      HOST_TELL_THREADS_TOOL,
      { to: ['t1'], message: 'rebase on main' },
      CONTEXT,
    );

    expect(tell).toHaveBeenCalledWith('manager-1', {
      to: ['t1'],
      message: 'rebase on main',
      expect_reply: true,
    });
    expect(result.isError).toBe(false);
    expect(textOf(result)).toBe(tellThreadsResultText(SENT));
  });

  it('answers a refusal of the operations as an error, with the reason', async () => {
    const result = await tool(
      new CommandCenterBroker(),
      ops({
        tell: () =>
          Promise.reject(
            new Error('only the command center manager may call this tool'),
          ),
      }),
    ).call(
      HOST_TELL_THREADS_TOOL,
      { to: ['t1'], message: 'x' },
      { ...CONTEXT, runId: 'run-2' },
    );

    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'The command center could not answer: only the command center manager may call this tool',
    );
  });

  it('answers in-protocol when no command center is installed to answer it', async () => {
    const result = await tool(
      new CommandCenterBroker(),
      new CommandCenterOpsBroker(),
    ).call(HOST_TELL_THREADS_TOOL, { to: ['t1'], message: 'x' }, CONTEXT);

    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('The command center is not available.');
  });

  it('refuses malformed arguments in-protocol, without reaching the operations', async () => {
    const tell = vi.fn(() => Promise.resolve(SENT));

    const result = await tool(new CommandCenterBroker(), ops({ tell })).call(
      HOST_TELL_THREADS_TOOL,
      { to: [], message: 'x' },
      CONTEXT,
    );

    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/^INVALID_ARGS: /);
    expect(tell).not.toHaveBeenCalled();
  });
});
