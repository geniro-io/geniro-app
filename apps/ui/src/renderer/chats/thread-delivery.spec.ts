import { describe, expect, it, vi } from 'vitest';

import type { DaemonApis } from '../daemon-api';
import type { RunStatusEvent } from '../daemon-client';
import { deliverToThread, THREAD_DELIVERY_ATTEMPTS } from './thread-delivery';

const MESSAGE = { text: 'Use Redis', clientMessageId: 'm-1' };
const THREAD_STOPPED = 'The thread was stopped before your message went out';

const busy = (): Error =>
  new Error(
    'daemon POST /v1/chats/thread-1/messages failed (409): ' +
      '{"statusCode":409,"code":"RUN_BUSY",' +
      '"message":"a turn is already in progress for this run",' +
      '"fullMessage":"[RUN_BUSY] a turn is already in progress for this run",' +
      '"fields":[]}',
  );

function harness(): {
  apis: Pick<DaemonApis, 'chats' | 'teams'>;
  sendChatMessage: ReturnType<typeof vi.fn>;
  sendTeamRunMessage: ReturnType<typeof vi.fn>;
  listChats: ReturnType<typeof vi.fn>;
  announce: (event: Partial<RunStatusEvent>) => void;
  reconnect: () => void;
  watchers: () => number;
  client: Parameters<typeof deliverToThread>[3];
} {
  const listeners = new Set<(event: RunStatusEvent) => void>();
  const reconnects = new Set<() => void>();
  const sendChatMessage = vi.fn();
  const sendTeamRunMessage = vi.fn();
  const listChats = vi
    .fn()
    .mockResolvedValue([{ id: 'thread-1', status: 'running' }]);
  return {
    apis: {
      chats: { sendChatMessage, listChats },
      teams: { sendTeamRunMessage, listTeamRuns: vi.fn(async () => []) },
    } as unknown as Pick<DaemonApis, 'chats' | 'teams'>,
    sendChatMessage,
    sendTeamRunMessage,
    listChats,
    reconnect: () => {
      for (const listener of [...reconnects]) {
        listener();
      }
    },
    announce: (event) => {
      for (const listener of [...listeners]) {
        listener({ runId: 'thread-1', status: null, ...event });
      }
    },
    watchers: () => listeners.size + reconnects.size,
    client: {
      onRunStatus: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onReconnect: (listener) => {
        reconnects.add(listener);
        return () => reconnects.delete(listener);
      },
    },
  };
}

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

describe('deliverToThread', () => {
  it('sends a chat thread its message through the chat route', async () => {
    const h = harness();
    h.sendChatMessage.mockResolvedValueOnce({});

    await deliverToThread(
      { runId: 'thread-1', isTeam: false },
      MESSAGE,
      h.apis,
      h.client,
    );

    expect(h.sendChatMessage).toHaveBeenCalledExactlyOnceWith({
      runId: 'thread-1',
      sendMessageDto: MESSAGE,
    });
    expect(h.sendTeamRunMessage).not.toHaveBeenCalled();
    expect(h.watchers()).toBe(0);
  });

  it('sends a team thread its message through the team route', async () => {
    const h = harness();
    h.sendTeamRunMessage.mockResolvedValueOnce({});

    await deliverToThread(
      { runId: 'thread-1', isTeam: true },
      MESSAGE,
      h.apis,
      h.client,
    );

    expect(h.sendTeamRunMessage).toHaveBeenCalledExactlyOnceWith({
      runId: 'thread-1',
      sendMessageDto: MESSAGE,
    });
    expect(h.sendChatMessage).not.toHaveBeenCalled();
  });

  it('offers a message a busy thread refused again once that thread settles, and resolves when it lands', async () => {
    const h = harness();
    h.sendChatMessage.mockRejectedValueOnce(busy()).mockResolvedValueOnce({});
    let settled = false;

    const delivery = deliverToThread(
      { runId: 'thread-1', isTeam: false },
      MESSAGE,
      h.apis,
      h.client,
    ).then(() => {
      settled = true;
    });
    await flush();
    expect(h.sendChatMessage).toHaveBeenCalledTimes(1);
    expect(h.watchers()).toBe(2);
    expect(settled).toBe(false);

    h.announce({ status: 'completed' });
    await delivery;

    expect(h.sendChatMessage).toHaveBeenCalledTimes(2);
    expect(h.sendChatMessage).toHaveBeenLastCalledWith({
      runId: 'thread-1',
      sendMessageDto: MESSAGE,
    });
    expect(h.watchers()).toBe(0);
  });

  it('keeps a message that waits for the thread’s open card until that card’s turn is over', async () => {
    const h = harness();
    h.sendChatMessage
      .mockRejectedValueOnce(
        new Error(
          'daemon POST /v1/chats/thread-1/messages failed (409): ' +
            '{"statusCode":409,"code":"RUN_AWAITS_ANSWER","message":"a card is waiting for your answer"}',
        ),
      )
      .mockResolvedValueOnce({});

    const delivery = deliverToThread(
      { runId: 'thread-1', isTeam: false },
      { ...MESSAGE, waitForAnswer: true },
      h.apis,
      h.client,
    );
    await flush();
    expect(h.sendChatMessage).toHaveBeenCalledTimes(1);

    h.announce({ status: 'completed' });
    await delivery;

    expect(h.sendChatMessage).toHaveBeenCalledTimes(2);
  });

  it('does not offer it again for a status that is not settled, nor for the settling of another run', async () => {
    const h = harness();
    h.sendChatMessage.mockRejectedValueOnce(busy()).mockResolvedValueOnce({});

    const delivery = deliverToThread(
      { runId: 'thread-1', isTeam: false },
      MESSAGE,
      h.apis,
      h.client,
    );
    await flush();

    h.announce({ status: 'running' });
    h.announce({ runId: 'other-run', status: 'completed' });
    await flush();
    expect(h.sendChatMessage).toHaveBeenCalledTimes(1);

    h.announce({ status: 'completed' });
    await delivery;
    expect(h.sendChatMessage).toHaveBeenCalledTimes(2);
  });

  it('rejects at once with any other refusal, waiting for nothing', async () => {
    const h = harness();
    const refusal = new Error(
      'daemon POST /v1/chats/thread-1/messages failed (404): gone',
    );
    h.sendChatMessage.mockRejectedValueOnce(refusal);

    await expect(
      deliverToThread(
        { runId: 'thread-1', isTeam: false },
        MESSAGE,
        h.apis,
        h.client,
      ),
    ).rejects.toBe(refusal);
    expect(h.sendChatMessage).toHaveBeenCalledTimes(1);
    expect(h.watchers()).toBe(0);
  });

  it('gives up with the refusal after its last attempt', async () => {
    const h = harness();
    const refusal = busy();
    h.sendChatMessage.mockRejectedValue(refusal);

    const delivery = deliverToThread(
      { runId: 'thread-1', isTeam: false },
      MESSAGE,
      h.apis,
      h.client,
    );
    const outcome = delivery.then(
      () => null,
      (err: unknown) => err,
    );
    await flush();
    for (let settle = 1; settle < THREAD_DELIVERY_ATTEMPTS; settle++) {
      h.announce({ status: 'completed' });
      await flush();
    }

    expect(await outcome).toBe(refusal);
    expect(h.sendChatMessage).toHaveBeenCalledTimes(THREAD_DELIVERY_ATTEMPTS);
    expect(h.watchers()).toBe(0);
  });
  it('refuses, rather than hangs, when the thread is stopped while it waits', async () => {
    const h = harness();
    h.sendChatMessage.mockRejectedValueOnce(busy()).mockResolvedValue({});
    const delivery = deliverToThread(
      { runId: 'thread-1', isTeam: false },
      MESSAGE,
      h.apis,
      h.client,
    );
    const outcome = expect(delivery).rejects.toThrow(THREAD_STOPPED);
    await flush();

    h.announce({ status: 'cancelled' });

    await outcome;
    expect(h.sendChatMessage).toHaveBeenCalledTimes(1);
    expect(h.watchers()).toBe(0);
  });

  it.each([
    { status: 'completed' as const, sends: 2 },
    { status: 'cancelled' as const, sends: 1 },
  ])(
    'does not miss a $status settle that came while the refusal was on its way',
    async ({ status, sends }) => {
      const h = harness();
      let refuse: (e: Error) => void = () => undefined;
      const first = new Promise((_resolve, reject) => {
        refuse = reject;
      });
      h.sendChatMessage.mockReturnValueOnce(first).mockResolvedValue({});
      let outcome = 'pending';
      void deliverToThread(
        { runId: 'thread-1', isTeam: false },
        MESSAGE,
        h.apis,
        h.client,
      ).then(
        () => {
          outcome = 'sent';
        },
        () => {
          outcome = 'refused';
        },
      );

      h.announce({ status });
      refuse(busy());
      await flush();

      expect({ outcome, sends: h.sendChatMessage.mock.calls.length }).toEqual({
        outcome: sends === 2 ? 'sent' : 'refused',
        sends,
      });
    },
  );

  it.each([
    { read: 'completed', outcome: 'sent', sends: 2 },
    { read: 'cancelled', outcome: 'refused', sends: 1 },
    { read: 'running', outcome: 'pending', sends: 1 },
    { read: null, outcome: 'refused', sends: 1 },
  ])(
    'reads the thread again after a reconnect and finds it $read',
    async ({ read, outcome: expected, sends }) => {
      const h = harness();
      h.sendChatMessage.mockRejectedValueOnce(busy()).mockResolvedValue({});
      h.listChats.mockResolvedValue(
        read === null ? [] : [{ id: 'thread-1', status: read }],
      );
      let outcome = 'pending';
      void deliverToThread(
        { runId: 'thread-1', isTeam: false },
        MESSAGE,
        h.apis,
        h.client,
      ).then(
        () => {
          outcome = 'sent';
        },
        () => {
          outcome = 'refused';
        },
      );
      await flush();

      h.reconnect();
      await flush();
      await flush();

      expect({ outcome, sends: h.sendChatMessage.mock.calls.length }).toEqual({
        outcome: expected,
        sends,
      });
    },
  );

  it('reads a busy thread again on its own, should the settle never arrive', async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      h.sendChatMessage.mockRejectedValueOnce(busy()).mockResolvedValue({});
      h.listChats.mockResolvedValue([{ id: 'thread-1', status: 'completed' }]);
      const delivery = deliverToThread(
        { runId: 'thread-1', isTeam: false },
        MESSAGE,
        h.apis,
        h.client,
      );

      await vi.advanceTimersByTimeAsync(5_000);

      await delivery;
      expect(h.sendChatMessage).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
