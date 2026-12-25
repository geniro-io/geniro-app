import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DaemonClient, RunStatusEvent } from '../daemon-client';
import {
  ACTION_RETRY_MS,
  connectPresses,
  dropPress,
  forgetPresses,
  notePressTurn,
  type Press,
  type PressApis,
  pressPhases,
  sendPress,
} from './waiting-presses';

const refusal = (code: string): Error =>
  new Error(
    `daemon POST /press failed (409): ${JSON.stringify({ code, message: code })}`,
  );

function fakeClient() {
  const status = new Set<(event: RunStatusEvent) => void>();
  const reconnect = new Set<() => void>();
  const subscribe =
    <T>(listeners: Set<T>) =>
    (listener: T) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    };
  return {
    client: {
      onRunStatus: subscribe(status),
      onReconnect: subscribe(reconnect),
    } as unknown as DaemonClient,
    emitStatus: (event: RunStatusEvent) => {
      for (const listener of status) {
        listener(event);
      }
    },
    reconnect: () => {
      for (const listener of reconnect) {
        listener();
      }
    },
  };
}

const apis = (): PressApis => ({ chats: {}, teams: {} }) as PressApis;

const pressOf = (post: Press['post'], isTeam = false): Press => ({
  runId: 'r1',
  group: 'g',
  id: 'go',
  isTeam,
  post,
});

const phaseOf = (id = 'go') => pressPhases('r1', 'g').get().get(id);

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

let disconnect: () => void = () => {};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  disconnect();
  forgetPresses();
  vi.useRealTimers();
});

describe('waiting presses', () => {
  it('goes out when the daemon says the thread’s turn ended, and not before', async () => {
    const { client, emitStatus } = fakeClient();
    disconnect = connectPresses(apis(), client);
    const post = vi
      .fn<Press['post']>()
      .mockRejectedValueOnce(refusal('RUN_BUSY'))
      .mockResolvedValue(null);
    notePressTurn('r1', true);
    await sendPress(pressOf(post));
    expect(phaseOf()).toEqual({ kind: 'waiting' });

    emitStatus({ runId: 'r2', status: 'completed' });
    emitStatus({ runId: 'r1', status: null });
    await settle(ACTION_RETRY_MS * 3);
    expect(post).toHaveBeenCalledTimes(1);

    emitStatus({ runId: 'r1', status: 'completed' });
    await settle();
    expect(post).toHaveBeenCalledTimes(2);
    expect(phaseOf()).toEqual({ kind: 'done' });
  });

  it('asks again on a timer in a team, which announces no turn of the agent it waits for', async () => {
    const { client, emitStatus } = fakeClient();
    disconnect = connectPresses(apis(), client);
    const post = vi
      .fn<Press['post']>()
      .mockRejectedValueOnce(refusal('RUN_BUSY'))
      .mockResolvedValue(null);
    await sendPress(pressOf(post, true));
    emitStatus({ runId: 'r1', status: 'running' });

    const seen: (string | undefined)[] = [];
    pressPhases('r1', 'g').subscribe(() => seen.push(phaseOf()?.kind));
    await settle(ACTION_RETRY_MS);
    expect(post).toHaveBeenCalledTimes(2);
    // It reads as waiting all along, not as pressed anew at every try.
    expect(seen).toEqual(['done']);
  });

  it('is offered to the daemon connected now, after a reconnect and after a restart', async () => {
    const first = fakeClient();
    const before = apis();
    const offFirst = connectPresses(before, first.client);
    const post = vi.fn<Press['post']>().mockRejectedValue(refusal('RUN_BUSY'));
    notePressTurn('r1', true);
    await sendPress(pressOf(post));

    first.reconnect();
    await settle();
    expect(post).toHaveBeenCalledTimes(2);

    offFirst();
    const after = apis();
    disconnect = connectPresses(after, fakeClient().client);
    await settle();
    expect(post).toHaveBeenCalledTimes(3);
    expect(post.mock.calls.at(-1)![0]).toBe(after);
  });

  it('keeps the refusal of a press nobody watched, for the button to show', async () => {
    const post = vi
      .fn<Press['post']>()
      .mockRejectedValue(refusal('ACTION_GONE'));
    await sendPress(pressOf(post));

    expect(phaseOf()).toEqual({ kind: 'error', message: 'ACTION_GONE' });
    await settle(ACTION_RETRY_MS);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('forgets a waiting press with its button', async () => {
    const post = vi.fn<Press['post']>().mockRejectedValue(refusal('RUN_BUSY'));
    await sendPress(pressOf(post));

    dropPress('r1', 'g', 'go');
    await settle(ACTION_RETRY_MS);

    expect(post).toHaveBeenCalledTimes(1);
    expect(phaseOf()).toBeUndefined();
  });
});
