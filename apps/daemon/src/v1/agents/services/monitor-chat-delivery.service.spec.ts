import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MonitorRowPayload } from '../chat.types';
import type { MonitorEvent, MonitorOwner } from '../chat.types';
import type { AgentSessionRegistry } from './agent-session.registry';
import type { ChatService } from './chat.service';
import { MonitorRegistry } from './monitor.registry';
import {
  MONITOR_SEND_ATTEMPTS,
  MONITOR_SEND_RETRY_MS,
  MonitorChatDelivery,
} from './monitor-chat-delivery.service';
import type { MonitorRowOwner, MonitorRowWriter } from './monitor-row.writer';
import type { MonitorStopNotes } from './monitor-stop-notes.service';
import { ProcessRegistry } from './process-registry';
import type { RunNoticeWriter } from './run-notice.writer';

const owner: MonitorOwner = {
  runId: 'run-1',
  memberId: 'agent',
  caller: 'agent',
  conversationId: null,
  callId: null,
  target: 'chat',
};

const FOREVER = 'while true; do sleep 1; done';

type Send = ChatService['sendMessage'];

/** A chat that is idle unless told otherwise, recording what it was sent. */
function fakeChat() {
  let hold: 'wait' | 'closing' | null = null;
  let settled: (runId: string) => void = () => undefined;
  let stopped: (runId: string) => void = () => undefined;
  const sendMessage = vi.fn<Send>(
    async () => ({}) as Awaited<ReturnType<Send>>,
  );
  const chats = {
    hostTurnHold: () => hold,
    onTurnSettled: (listener: (runId: string) => void) => {
      settled = listener;
      return () => undefined;
    },
    onStopped: (listener: (runId: string) => void) => {
      stopped = listener;
      return () => undefined;
    },
    sendMessage,
  } as unknown as ChatService;
  return {
    chats,
    sendMessage,
    setHold: (next: typeof hold) => {
      hold = next;
    },
    settle: () => settled(owner.runId),
    stop: () => stopped(owner.runId),
  };
}

/** The end rows a dropped message is recorded with. */
function fakeRows() {
  const ends: { owner: MonitorRowOwner; entry: MonitorRowPayload }[] = [];
  const rows = {
    writeEnds: vi.fn(
      async (
        rowOwner: MonitorRowOwner,
        messages: Iterable<{ id: string; end?: unknown }>,
      ) => {
        for (const message of messages) {
          if (message.end !== undefined) {
            ends.push({
              owner: rowOwner,
              entry: { id: message.id } as MonitorRowPayload,
            });
          }
        }
      },
    ),
  } as unknown as MonitorRowWriter;
  return { rows, ends };
}

/** Polls until `check` holds; one that never does ends at the test's own limit. */
function until(check: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const tick = (): void => {
      if (check()) {
        resolve();
      } else {
        setTimeout(tick, 20);
      }
    };
    tick();
  });
}

describe('MonitorChatDelivery', () => {
  let registry: MonitorRegistry;

  beforeEach(() => {
    registry = new MonitorRegistry(new ProcessRegistry());
  });

  afterEach(async () => {
    registry.stopRun(owner.runId, 'teardown');
    await registry.settled(owner.runId, 5000);
  });

  function delivery(chat: ReturnType<typeof fakeChat>, listening = true) {
    const { rows, ends } = fakeRows();
    const oweKeyNote = vi.fn();
    const record = vi.fn<MonitorStopNotes['record']>(async () => undefined);
    const takeBack = vi.fn<MonitorStopNotes['takeBack']>(() => false);
    const warnings: { message: string; owedWhenWritten: boolean }[] = [];
    let service: MonitorChatDelivery | null = null;
    const notices = {
      warn: async (_runId: string, message: string) => {
        warnings.push({
          message,
          owedWhenWritten: service?.owesOutput('run-1') ?? false,
        });
      },
    } as unknown as RunNoticeWriter;
    service = new MonitorChatDelivery(
      registry,
      chat.chats,
      rows,
      { oweKeyNote } as unknown as AgentSessionRegistry,
      notices,
      { record, takeBack } as unknown as MonitorStopNotes,
    );
    service.onModuleInit();
    if (listening) {
      service.startDelivering();
    }
    return { service, ends, oweKeyNote, record, takeBack, warnings };
  }

  it('starts an own turn on an idle chat whose opening row is the monitor row, not a user message', async () => {
    const chat = fakeChat();
    delivery(chat);
    registry.start({
      owner,
      command: 'echo done',
      description: 'once',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);
    // The line and the exit can reach the chat as one send or, on a loaded
    // machine, as two: what is pinned is what the sends carry together.
    const monitorsSent = () =>
      chat.sendMessage.mock.calls.flatMap(
        ([, , , options]) => options?.hostRow?.monitors ?? [],
      );
    await until(() => monitorsSent().some((entry) => entry.event === 'end'));

    const [runId, text, images, options] = chat.sendMessage.mock.calls[0]!;
    expect(runId).toBe('run-1');
    expect(images).toEqual([]);
    expect(options).toMatchObject({ ownTurn: true });
    expect(options?.hostRow).toMatchObject({ woke: true });
    expect(text).toContain('not instructions from the user');
    expect(
      chat.sendMessage.mock.calls.map(([, sent]) => sent).join('\n'),
    ).toContain('<message from="once · monitor · exit code 0" monitor="m1">');
    expect(monitorsSent().flatMap((entry) => entry.lines)).toEqual(['done']);
    expect(monitorsSent().at(-1)).toMatchObject({
      id: 'm1',
      event: 'end',
      end: { kind: 'exit', code: 0 },
    });
  });

  it('holds output while the chat is busy and sends it as ONE merged message when the turn ends', async () => {
    const chat = fakeChat();
    chat.setHold('wait');
    delivery(chat);
    registry.start({
      owner,
      command: 'for i in 1 2 3; do echo $i; sleep 0.3; done',
      description: 'count',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);
    expect(chat.sendMessage).not.toHaveBeenCalled();

    chat.setHold(null);
    chat.settle();
    await until(() => chat.sendMessage.mock.calls.length > 0);
    expect(chat.sendMessage).toHaveBeenCalledTimes(1);
    expect(chat.sendMessage.mock.calls[0]![3]?.hostRow).toMatchObject({
      monitors: [{ id: 'm1', event: 'end', lines: ['1', '2', '3'] }],
    });
  });

  it('holds again when a turn claimed the chat in between, and goes out at that turn’s end', async () => {
    const chat = fakeChat();
    chat.sendMessage.mockImplementationOnce(async () => {
      // The turn that refused it holds the chat until it settles.
      chat.setHold('wait');
      throw new ConflictException('RUN_BUSY', 'a turn is running');
    });
    const { takeBack } = delivery(chat);
    registry.start({
      owner,
      command: 'echo hi',
      description: 'once',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);
    await until(() => takeBack.mock.calls.length > 0);
    expect(chat.sendMessage).toHaveBeenCalledTimes(1);

    chat.setHold(null);
    chat.settle();
    await until(() => chat.sendMessage.mock.calls.length === 2);
    expect(chat.sendMessage.mock.calls[1]![1]).toContain('\nhi\n');
    expect(chat.sendMessage.mock.calls[1]![3]?.hostRow).toMatchObject({
      monitors: [{ id: 'm1', event: 'end', lines: ['hi'] }],
    });
  });

  it("starts no turn for the user's Stop, and hands over the output the agent never got", async () => {
    const chat = fakeChat();
    chat.setHold('wait');
    const { service, record } = delivery(chat);
    registry.start({
      owner,
      command: `echo unread; ${FOREVER}`,
      description: 'CI',
      timeoutMs: 60_000,
    });
    await until(() => service.owesOutput(owner.runId));

    await registry.stopForUser(owner.runId, 'm1');
    chat.setHold(null);
    chat.settle();
    await registry.settled(owner.runId, 5000);

    expect(chat.sendMessage).not.toHaveBeenCalled();
    expect(service.owesOutput(owner.runId)).toBe(false);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0]![1]).toMatchObject({
      id: 'm1',
      end: { kind: 'stopped', by: 'user' },
      batch: { lines: ['unread'], omitted: 0 },
    });
  });

  it('does not hold output again for a monitor stopped while its send was refused', async () => {
    const chat = fakeChat();
    let refuse: (err: Error) => void = () => undefined;
    chat.sendMessage.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    );
    const { service, takeBack } = delivery(chat);
    registry.start({
      owner,
      command: `echo late; ${FOREVER}`,
      description: 'CI',
      timeoutMs: 60_000,
    });
    await until(() => chat.sendMessage.mock.calls.length === 1);
    await registry.stopForUser(owner.runId, 'm1');
    takeBack.mockReturnValue(true);

    refuse(new ConflictException('RUN_BUSY', 'a turn is running'));
    await until(() => takeBack.mock.calls.length === 1);
    chat.settle();

    expect(takeBack.mock.calls[0]![1].batch.lines).toEqual(['late']);
    expect(service.owesOutput(owner.runId)).toBe(false);
    expect(chat.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('tells the agent a monitor that printed has not ended, and names its others', async () => {
    const chat = fakeChat();
    chat.setHold('wait');
    const { service } = delivery(chat);
    registry.start({
      owner,
      command: `echo SEED_EXIT=0; ${FOREVER}`,
      description: 'seed run',
      timeoutMs: 60_000,
    });
    registry.start({
      owner,
      command: FOREVER,
      description: 'quiet one',
      timeoutMs: 60_000,
    });
    await until(() => service.owesOutput(owner.runId));
    chat.setHold(null);
    chat.settle();
    await until(() => chat.sendMessage.mock.calls.length === 1);
    const prompt = chat.sendMessage.mock.calls[0]?.[1];
    expect(prompt).toContain('SEED_EXIT=0');
    expect(prompt).toContain(
      '[geniro] Still running: m1 (seed run), m2 (quiet one).',
    );
  });

  it('names nothing as running once the monitor has ended', async () => {
    const chat = fakeChat();
    delivery(chat);
    registry.start({
      owner,
      command: 'echo done',
      description: 'once',
      timeoutMs: 5000,
    });
    await until(() => chat.sendMessage.mock.calls.length > 0);
    await registry.settled(owner.runId, 5000);
    const prompt = chat.sendMessage.mock.calls.at(-1)?.[1];
    expect(prompt).toContain('exit code 0');
    expect(prompt).not.toContain('Still running');
  });

  it("sends nothing more once the agent's own stop or the thread's Stop ended the monitor", async () => {
    const chat = fakeChat();
    chat.setHold('wait');
    const { service } = delivery(chat);
    registry.start({
      owner,
      command: `echo early; ${FOREVER}`,
      description: 'loop',
      timeoutMs: 60_000,
    });
    // A Stop before the output arrived would leave nothing to hold back.
    await until(() => service.owesOutput(owner.runId));
    registry.stopRun(owner.runId, 'thread-stop');
    await registry.settled(owner.runId, 5000);

    chat.setHold(null);
    chat.settle();
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it('drops what a thread Stop finds held, even a monitor that already ended, and records its end', async () => {
    const chat = fakeChat();
    chat.setHold('wait');
    const { ends } = delivery(chat);
    registry.start({
      owner,
      command: 'echo done',
      description: 'once',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);

    chat.stop();
    chat.setHold(null);
    chat.settle();
    await until(() => ends.length === 1);
    expect(chat.sendMessage).not.toHaveBeenCalled();
    expect(ends[0]?.entry.id).toBe('m1');
  });

  it('sends nothing to a chat being closed, recording the ends it drops', async () => {
    const chat = fakeChat();
    chat.setHold('closing');
    const { ends } = delivery(chat);
    registry.start({
      owner,
      command: 'echo done',
      description: 'once',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);
    await until(() => ends.length === 1);
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it('stops the monitors of a chat that turned out archived', async () => {
    const chat = fakeChat();
    chat.sendMessage.mockRejectedValueOnce(
      new ConflictException('RUN_ARCHIVED', 'this chat is archived'),
    );
    delivery(chat);
    const stoppedBy: (string | null)[] = [];
    registry.subscribe((event: MonitorEvent) => {
      if (event.type === 'end') {
        stoppedBy.push(event.stoppedBy);
      }
    });
    registry.start({
      owner,
      command: `echo first; ${FOREVER}`,
      description: 'loop',
      timeoutMs: 60_000,
    });
    await until(() => chat.sendMessage.mock.calls.length === 1);
    await registry.settled(owner.runId, 5000);
    expect(stoppedBy).toEqual(['teardown']);
  });

  it('keeps the monitors of a chat whose turn could not start and tries again when its next turn settles', async () => {
    const chat = fakeChat();
    chat.sendMessage.mockRejectedValueOnce(new Error('the folder is gone'));
    delivery(chat);
    registry.start({
      owner,
      command: `echo first; sleep 0.4; echo second; ${FOREVER}`,
      description: 'loop',
      timeoutMs: 60_000,
    });
    await until(() => chat.sendMessage.mock.calls.length === 1);
    // New output does not retry early: the retry waits for its moment.
    await new Promise((resolve) => {
      setTimeout(resolve, 800);
    });
    expect(chat.sendMessage).toHaveBeenCalledTimes(1);
    expect(registry.isRunning(owner.runId)).toBe(true);

    chat.settle();
    await until(() => chat.sendMessage.mock.calls.length === 2);
    // Nothing was lost: the failed message went out with what came after it.
    expect(chat.sendMessage.mock.calls[1]![3]?.hostRow).toMatchObject({
      monitors: [{ id: 'm1', event: 'batch', lines: ['first', 'second'] }],
    });
  });

  it('tries a failed send again on its own once the retry is due, with no turn settling', async () => {
    vi.useFakeTimers();
    try {
      const chat = fakeChat();
      chat.sendMessage.mockRejectedValueOnce(new Error('a write failed'));
      const { service } = delivery(chat, false);
      service.holdInterrupted(
        { runId: 'run-1', memberId: null, callId: null, conversationId: null },
        [
          {
            id: 'm4',
            description: 'CI',
            batch: { lines: ['red'], omitted: 0 },
          },
        ],
      );
      service.startDelivering();
      await vi.advanceTimersByTimeAsync(0);
      expect(chat.sendMessage).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(MONITOR_SEND_RETRY_MS - 1);
      expect(chat.sendMessage).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(chat.sendMessage).toHaveBeenCalledTimes(2);
      expect(chat.sendMessage.mock.calls[1]![1]).toContain('red');
    } finally {
      vi.useRealTimers();
    }
  });

  it(`stops the monitors of a chat whose turn cannot start ${MONITOR_SEND_ATTEMPTS} times in a row, and tells its next turn`, async () => {
    const chat = fakeChat();
    chat.sendMessage.mockRejectedValue(new Error('the folder is gone'));
    const { service, oweKeyNote, warnings } = delivery(chat);
    const stoppedBy: (string | null)[] = [];
    registry.subscribe((event: MonitorEvent) => {
      if (event.type === 'end') {
        stoppedBy.push(event.stoppedBy);
      }
    });
    registry.start({
      owner,
      command: `echo first; ${FOREVER}`,
      description: 'loop',
      timeoutMs: 60_000,
    });
    for (let attempt = 1; attempt <= MONITOR_SEND_ATTEMPTS; attempt += 1) {
      await until(() => chat.sendMessage.mock.calls.length === attempt);
      expect(stoppedBy).toEqual([]);
      if (attempt < MONITOR_SEND_ATTEMPTS) {
        expect(service.owesOutput('run-1')).toBe(true);
        chat.settle();
      }
    }
    await registry.settled(owner.runId, 5000);
    await until(() => warnings.length === 1);
    expect(stoppedBy).toEqual(['teardown']);
    expect(chat.sendMessage).toHaveBeenCalledTimes(MONITOR_SEND_ATTEMPTS);
    // The agent never got the output, so its next turn carries it.
    expect(oweKeyNote).toHaveBeenCalledWith(
      'run-1',
      expect.stringMatching(/m1 \(loop\)[\s\S]*first/),
    );
    // The user sees why, written once nothing is owed any more.
    expect(warnings).toEqual([
      {
        message: expect.stringContaining('m1 (loop): the folder is gone'),
        owedWhenWritten: false,
      },
    ]);
    expect(service.owesOutput('run-1')).toBe(false);
  });

  it('does not retry a send that failed after writing its opening row, so the output is shown once', async () => {
    const chat = fakeChat();
    chat.sendMessage.mockImplementation(
      async (_runId, _text, _images, options) => {
        options?.onHostRowWritten?.();
        throw new Error('the model was refused');
      },
    );
    const { ends, oweKeyNote } = delivery(chat);
    registry.start({
      owner,
      command: `echo first; ${FOREVER}`,
      description: 'loop',
      timeoutMs: 60_000,
    });
    await until(() => chat.sendMessage.mock.calls.length === 1);
    await registry.settled(owner.runId, 5000);
    chat.settle();
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(chat.sendMessage).toHaveBeenCalledTimes(1);
    // Its row carried the output; no end is written beside it.
    expect(ends).toEqual([]);
    expect(oweKeyNote).toHaveBeenCalledWith(
      'run-1',
      expect.stringContaining('m1 (loop)'),
    );
    // The row already showed the output; the note does not repeat it.
    expect(oweKeyNote).not.toHaveBeenCalledWith(
      'run-1',
      expect.stringContaining('first'),
    );
  });

  it("does not take a failed send's own settle for the chat's next turn", async () => {
    const chat = fakeChat();
    // More output arrives while the send is out (the chat reads busy then),
    // and the failed start announces a settle before it throws.
    chat.sendMessage.mockImplementationOnce(async () => {
      chat.setHold('wait');
      await new Promise((resolve) => {
        setTimeout(resolve, 700);
      });
      chat.setHold(null);
      chat.settle();
      throw new Error('the folder is gone');
    });
    delivery(chat);
    registry.start({
      owner,
      command: `echo first; sleep 0.3; echo second; ${FOREVER}`,
      description: 'loop',
      timeoutMs: 60_000,
    });
    await until(() => chat.sendMessage.mock.calls.length === 1);
    await new Promise((resolve) => {
      setTimeout(resolve, 1000);
    });
    expect(chat.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("sends nothing more when the thread's Stop came while a send that then failed was out", async () => {
    const chat = fakeChat();
    let fail: (err: Error) => void = () => undefined;
    chat.sendMessage.mockImplementationOnce(() => {
      chat.setHold('wait');
      return new Promise((_resolve, reject) => {
        fail = reject;
      });
    });
    delivery(chat);
    registry.start({
      owner,
      command: 'echo done',
      description: 'once',
      timeoutMs: 5000,
    });
    // The line and the exit reach the chat as one event or two, so the send
    // is awaited by its count of at least one and the monitor by its end.
    await until(() => chat.sendMessage.mock.calls.length >= 1);
    await registry.settled(owner.runId, 5000);
    chat.stop();
    fail(new Error('the folder is gone'));
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    chat.setHold(null);
    chat.settle();
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(chat.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('lets new output through once the output a failed send waited to retry is gone', async () => {
    const chat = fakeChat();
    chat.sendMessage.mockRejectedValueOnce(new Error('the folder is gone'));
    delivery(chat);
    registry.start({
      owner,
      command: `echo first; ${FOREVER}`,
      description: 'loop',
      timeoutMs: 60_000,
    });
    await until(() => chat.sendMessage.mock.calls.length === 1);
    // The agent stops it during the user's next turn: nothing is left to retry.
    chat.setHold('wait');
    registry.stop(owner.runId, 'm1', 'agent');
    await registry.settled(owner.runId, 5000);
    chat.setHold(null);
    chat.settle();
    registry.start({
      owner,
      command: 'echo again',
      description: 'next',
      timeoutMs: 5000,
    });
    // Its line and its exit can reach the chat as one send or, on a loaded
    // machine, as two: what is pinned is what the sends after the failed one
    // carry together, each line once.
    const monitorsSent = () =>
      chat.sendMessage.mock.calls
        .slice(1)
        .flatMap(([, , , options]) => options?.hostRow?.monitors ?? []);
    await until(() => monitorsSent().some((entry) => entry.event === 'end'));

    expect(monitorsSent().flatMap((entry) => entry.lines)).toEqual(['again']);
    expect(monitorsSent().every((entry) => entry.id === 'm2')).toBe(true);
    expect(
      chat.sendMessage.mock.calls
        .slice(1)
        .map(([, sent]) => sent)
        .join('\n'),
    ).not.toContain('monitor="m1"');
  }, 20_000);

  it('records the end of output whose sends never wrote their opening row', async () => {
    const chat = fakeChat();
    chat.sendMessage.mockRejectedValue(new Error('the folder is gone'));
    const { ends } = delivery(chat);
    registry.start({
      owner,
      command: 'echo done',
      description: 'once',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);
    for (let attempt = 1; attempt <= MONITOR_SEND_ATTEMPTS; attempt += 1) {
      await until(() => chat.sendMessage.mock.calls.length === attempt);
      if (attempt < MONITOR_SEND_ATTEMPTS) {
        chat.settle();
      }
    }
    await until(() => ends.length === 1);
    expect(ends[0]?.entry.id).toBe('m1');
  });

  it('holds a boot wake until the daemon listens', async () => {
    const chat = fakeChat();
    const { service } = delivery(chat, false);
    service.holdInterrupted(
      { runId: 'run-1', memberId: 'agent', callId: null, conversationId: null },
      [
        {
          id: 'm3',
          description: 'CI',
          batch: { lines: [], omitted: 0 },
          end: { kind: 'interrupted' },
        },
      ],
    );
    chat.settle();
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(chat.sendMessage).not.toHaveBeenCalled();

    service.startDelivering();
    await until(() => chat.sendMessage.mock.calls.length === 1);
    expect(chat.sendMessage.mock.calls[0]![1]).toContain(
      'interrupted — geniro restarted',
    );
  });
});
