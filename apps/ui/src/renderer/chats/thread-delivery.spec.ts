import { describe, expect, it, vi } from 'vitest';

import type { DaemonApis } from '../daemon-api';
import type { RunStatusEvent } from '../daemon-client';
import { deliverToThread, THREAD_DELIVERY_ATTEMPTS } from './thread-delivery';

const MESSAGE = { text: 'Use Redis', clientMessageId: 'm-1' };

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
  announce: (event: Partial<RunStatusEvent>) => void;
  watchers: () => number;
  client: { onRunStatus: (l: (e: RunStatusEvent) => void) => () => void };
} {
  const listeners = new Set<(event: RunStatusEvent) => void>();
  const sendChatMessage = vi.fn();
  const sendTeamRunMessage = vi.fn();
  return {
    apis: {
      chats: { sendChatMessage },
      teams: { sendTeamRunMessage },
    } as unknown as Pick<DaemonApis, 'chats' | 'teams'>,
    sendChatMessage,
    sendTeamRunMessage,
    announce: (event) => {
      for (const listener of [...listeners]) {
        listener({ runId: 'thread-1', status: null, ...event });
      }
    },
    watchers: () => listeners.size,
    client: {
      onRunStatus: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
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
    expect(h.watchers()).toBe(1);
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
});
