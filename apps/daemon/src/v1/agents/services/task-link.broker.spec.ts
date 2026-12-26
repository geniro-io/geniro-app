import { describe, expect, it, vi } from 'vitest';

import type {
  CommandCenterOps,
  RosterThreadResolution,
  TaskAttachAnswer,
  TaskDetachAnswer,
  TaskLinkHandler,
} from '../chat.types';
import { CommandCenterBroker } from './command-center.broker';
import { CommandCenterOpsBroker } from './command-center-ops.broker';
import { TaskLinkBroker } from './task-link.broker';

const ATTACHED: TaskAttachAnswer = {
  key: 'GEN-12',
  title: 'Ship it',
  from: 'Done',
  to: 'In progress',
  branch: null,
  folder: null,
  otherCardWorktree: null,
  delivery: 'answer',
  brief: 'Brief.',
};

const DETACHED: TaskDetachAnswer = {
  key: 'GEN-12',
  title: 'Ship it',
  status: 'In progress',
};

const NOT_MANAGER_ATTACH =
  'Only the command center may name another thread. Leave `thread` out to link your own thread.';
const NOT_MANAGER_DETACH =
  'Only the command center may name another thread. Leave `thread` out to unlink your own thread.';

function linkHandler(): {
  attach: ReturnType<typeof vi.fn<TaskLinkHandler['attach']>>;
  detach: ReturnType<typeof vi.fn<TaskLinkHandler['detach']>>;
  handler: TaskLinkHandler;
} {
  const attach = vi.fn<TaskLinkHandler['attach']>(() =>
    Promise.resolve(ATTACHED),
  );
  const detach = vi.fn<TaskLinkHandler['detach']>(() =>
    Promise.resolve(DETACHED),
  );
  return { attach, detach, handler: { attach, detach } };
}

function opsWith(
  overrides: Partial<CommandCenterOps> = {},
): CommandCenterOpsBroker {
  const broker = new CommandCenterOpsBroker();
  broker.install({
    tell: () => Promise.reject(new Error('unused')),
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

function managedBy(runId: string): CommandCenterBroker {
  const managers = new CommandCenterBroker();
  managers.register(runId, 'agent', { managerRunId: runId });
  return managers;
}

const CHAT = { runId: 'chat-1', memberId: 'agent' };
const MANAGER = { runId: 'manager-1', memberId: 'agent' };

describe('TaskLinkBroker', () => {
  it('refuses both calls, naming the board, while no link service is installed', async () => {
    const broker = new TaskLinkBroker(
      new CommandCenterBroker(),
      new CommandCenterOpsBroker(),
    );

    expect(broker.installed()).toBe(false);
    expect(await broker.attach(CHAT, 'GEN-12')).toEqual({
      refused: 'The task board is not available.',
    });
    expect(await broker.detach(CHAT, undefined)).toEqual({
      refused: 'The task board is not available.',
    });
  });

  it('reports the link service as installed until its disposer removes it', () => {
    const broker = new TaskLinkBroker(
      new CommandCenterBroker(),
      new CommandCenterOpsBroker(),
    );

    const dispose = broker.install(linkHandler().handler);
    expect(broker.installed()).toBe(true);

    dispose();
    expect(broker.installed()).toBe(false);
  });

  it('leaves a newer install in place when an older install is disposed late', async () => {
    const broker = new TaskLinkBroker(
      new CommandCenterBroker(),
      new CommandCenterOpsBroker(),
    );
    const older = linkHandler();
    const newer = linkHandler();

    const disposeOlder = broker.install(older.handler);
    broker.install(newer.handler);
    disposeOlder();

    expect(broker.installed()).toBe(true);
    await broker.attach(CHAT, 'GEN-12');
    expect(newer.attach).toHaveBeenCalledTimes(1);
    expect(older.attach).not.toHaveBeenCalled();
  });

  it("links the caller's own thread when no thread is named, and detaches with no card when none is given", async () => {
    const broker = new TaskLinkBroker(
      new CommandCenterBroker(),
      new CommandCenterOpsBroker(),
    );
    const link = linkHandler();
    broker.install(link.handler);

    expect(await broker.attach(CHAT, 'GEN-12')).toEqual(ATTACHED);
    expect(link.attach).toHaveBeenCalledWith({
      task: 'GEN-12',
      targetRunId: 'chat-1',
      callerRunId: 'chat-1',
    });

    await broker.detach(CHAT, undefined);
    expect(link.detach.mock.calls[0]?.[0]).toEqual({ targetRunId: 'chat-1' });
    expect(link.detach.mock.calls[0]?.[0]).not.toHaveProperty('task');

    await broker.detach(CHAT, 'GEN-12');
    expect(link.detach).toHaveBeenLastCalledWith({
      task: 'GEN-12',
      targetRunId: 'chat-1',
    });
  });

  it("passes the link service's own refusal through unchanged", async () => {
    const broker = new TaskLinkBroker(
      new CommandCenterBroker(),
      new CommandCenterOpsBroker(),
    );
    broker.install({
      attach: () =>
        Promise.resolve({ refused: 'GEN-12 is held by a live thread.' }),
      detach: () =>
        Promise.resolve({ refused: 'GEN-12 was started from the board.' }),
    });

    expect(await broker.attach(CHAT, 'GEN-12')).toEqual({
      refused: 'GEN-12 is held by a live thread.',
    });
    expect(await broker.detach(CHAT, 'GEN-12')).toEqual({
      refused: 'GEN-12 was started from the board.',
    });
  });

  it('refuses a thread named by a run the command center does not manage, and asks the roster of no one', async () => {
    const ops = opsWith();
    const broker = new TaskLinkBroker(new CommandCenterBroker(), ops);
    const link = linkHandler();
    broker.install(link.handler);
    const resolve = vi.spyOn(ops, 'resolveThread');

    expect(await broker.attach({ ...CHAT, thread: 't1' }, 'GEN-12')).toEqual({
      refused: NOT_MANAGER_ATTACH,
    });
    expect(await broker.detach({ ...CHAT, thread: 't1' }, undefined)).toEqual({
      refused: NOT_MANAGER_DETACH,
    });
    expect(resolve).not.toHaveBeenCalled();
    expect(link.attach).not.toHaveBeenCalled();
    expect(link.detach).not.toHaveBeenCalled();
  });

  it("links the thread the command center's manager names, once the roster resolves it", async () => {
    const resolved: RosterThreadResolution = {
      status: 'resolved',
      runId: 'thread-1',
      handle: 't1',
      title: 'Billing cache',
    };
    const resolveThread = vi.fn<CommandCenterOps['resolveThread']>(() =>
      Promise.resolve(resolved),
    );
    const broker = new TaskLinkBroker(
      managedBy('manager-1'),
      opsWith({ resolveThread }),
    );
    const link = linkHandler();
    broker.install(link.handler);

    expect(await broker.attach({ ...MANAGER, thread: 't1' }, 'GEN-12')).toEqual(
      ATTACHED,
    );
    expect(resolveThread).toHaveBeenCalledWith('manager-1', 't1');
    expect(link.attach).toHaveBeenCalledWith({
      task: 'GEN-12',
      targetRunId: 'thread-1',
      callerRunId: 'manager-1',
    });

    await broker.detach({ ...MANAGER, thread: 't1' }, 'GEN-12');
    expect(link.detach).toHaveBeenCalledWith({
      task: 'GEN-12',
      targetRunId: 'thread-1',
    });
  });

  it('refuses an ambiguous thread name, naming the code and each candidate', async () => {
    const broker = new TaskLinkBroker(
      managedBy('manager-1'),
      opsWith({
        resolveThread: () =>
          Promise.resolve({
            status: 'unresolved',
            code: 'AMBIGUOUS_TARGET',
            candidates: [
              { handle: 't1', title: 'Billing cache' },
              { handle: 't2', title: 'Billing invoices' },
            ],
          }),
      }),
    );
    const link = linkHandler();
    broker.install(link.handler);

    expect(
      await broker.attach({ ...MANAGER, thread: 'billing' }, 'GEN-12'),
    ).toEqual({
      refused:
        'AMBIGUOUS_TARGET: "billing" fits more than one roster thread. Candidates: t1 "Billing cache", t2 "Billing invoices". Ask the user which thread they meant.',
    });
    expect(link.attach).not.toHaveBeenCalled();
  });

  it('refuses a name no roster thread has, and a thread that is off the roster, with no candidates to name', async () => {
    const broker = new TaskLinkBroker(
      managedBy('manager-1'),
      opsWith({
        resolveThread: (_manager, name) =>
          Promise.resolve({
            status: 'unresolved',
            code: name === 'off-roster' ? 'NOT_MANAGED' : 'THREAD_NOT_FOUND',
            candidates: [],
          }),
      }),
    );
    const link = linkHandler();
    broker.install(link.handler);

    expect(
      await broker.attach({ ...MANAGER, thread: 'nowhere' }, 'GEN-12'),
    ).toEqual({
      refused:
        'THREAD_NOT_FOUND: no roster thread is called "nowhere". Ask the user which thread they meant.',
    });
    expect(
      await broker.attach({ ...MANAGER, thread: 'off-roster' }, 'GEN-12'),
    ).toEqual({
      refused:
        'NOT_MANAGED: "off-roster" is not on your roster. Ask the user which thread they meant.',
    });
    expect(link.attach).not.toHaveBeenCalled();
  });

  it('answers a roster that fails as an internal error, not as a refusal', async () => {
    const broker = new TaskLinkBroker(
      managedBy('manager-1'),
      opsWith({
        resolveThread: () => Promise.reject(new Error('roster is locked')),
      }),
    );
    const link = linkHandler();
    broker.install(link.handler);

    expect(await broker.attach({ ...MANAGER, thread: 't1' }, 'GEN-12')).toEqual(
      {
        error: 'The command center could not answer: roster is locked',
        failure: 'internal',
      },
    );
    expect(link.attach).not.toHaveBeenCalled();
  });

  it('answers a command center that is not installed as an internal error', async () => {
    const broker = new TaskLinkBroker(
      managedBy('manager-1'),
      new CommandCenterOpsBroker(),
    );
    broker.install(linkHandler().handler);

    expect(await broker.attach({ ...MANAGER, thread: 't1' }, 'GEN-12')).toEqual(
      {
        error: 'The command center is not available.',
        failure: 'internal',
      },
    );
  });

  it('answers a link service that throws as an internal error naming its reason, for attach and for detach', async () => {
    const broker = new TaskLinkBroker(
      new CommandCenterBroker(),
      new CommandCenterOpsBroker(),
    );
    broker.install({
      attach: () => Promise.reject(new Error('database is locked')),
      detach: () => Promise.reject(new Error('database is locked')),
    });

    expect(await broker.attach(CHAT, 'GEN-12')).toEqual({
      error: 'The board could not answer: database is locked',
      failure: 'internal',
    });
    expect(await broker.detach(CHAT, 'GEN-12')).toEqual({
      error: 'The board could not answer: database is locked',
      failure: 'internal',
    });
  });
});
