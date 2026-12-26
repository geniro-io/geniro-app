// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type QueuedMessage,
  readStoredQueueState,
  writeStoredQueueState,
} from './queued-message-store';

const message = (over: Partial<QueuedMessage> = {}): QueuedMessage => ({
  id: 'q1',
  text: 'follow up',
  images: [],
  ...over,
});

const NONE = new Set<string>();

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('queued-message-store', () => {
  it('survives a reload, which a phone discarding its tab amounts to', () => {
    // The composer is cleared the moment a message is queued, so a queue held
    // in memory alone would lose it outright on any reload before the drain.
    writeStoredQueueState({
      queues: {
        'run-1': [
          message({ clientMessageId: 'original-send', resends: ['d-1'] }),
        ],
      },
      paused: NONE,
      sending: {},
    });

    const restored = readStoredQueueState();
    expect(restored.queues).toEqual({
      'run-1': [
        message({ clientMessageId: 'original-send', resends: ['d-1'] }),
      ],
    });
    expect([...restored.paused]).toEqual([]);
  });

  it('forgets a run whose queue has emptied', () => {
    writeStoredQueueState({
      queues: { 'run-1': [message()] },
      paused: NONE,
      sending: {},
    });
    writeStoredQueueState({
      queues: { 'run-1': [] },
      paused: NONE,
      sending: {},
    });

    expect(readStoredQueueState().queues).toEqual({});
  });

  it('keeps a PAUSED queue paused across the reload', () => {
    // Restored without its pause, a held queue drained by itself.
    writeStoredQueueState({
      queues: { 'run-1': [message()] },
      paused: new Set(['run-1']),
      sending: {},
    });

    expect([...readStoredQueueState().paused]).toEqual(['run-1']);
  });

  it('holds a run whose head was MID-SEND, rather than sending it twice', () => {
    // The reply was what the reload lost, so the message may already have
    // reached the agent; the user decides.
    writeStoredQueueState({
      queues: { 'run-1': [message()], 'run-2': [message({ id: 'q2' })] },
      paused: NONE,
      sending: { 'run-1': 'q1' },
    });

    expect([...readStoredQueueState().paused]).toEqual(['run-1']);
  });

  it('marks the head that was mid-send as one the daemon may have taken', () => {
    writeStoredQueueState({
      queues: { 'run-1': [message(), message({ id: 'q2' })] },
      paused: NONE,
      sending: { 'run-1': 'q1' },
    });

    expect(
      readStoredQueueState().queues['run-1']?.map(
        ({ answerLost }) => answerLost,
      ),
    ).toEqual([true, undefined]);
  });

  it('keeps the WORDS when the images overrun the quota', () => {
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (value.includes('BASE64')) {
        throw new DOMException('quota', 'QuotaExceededError');
      }
      real.call(this, key, value);
    });

    writeStoredQueueState({
      queues: {
        'run-1': [
          message({
            images: [
              { mediaType: 'image/png', data: 'BASE64' },
            ] as QueuedMessage['images'],
          }),
        ],
      },
      paused: NONE,
      sending: {},
    });

    const restored = readStoredQueueState();
    expect(restored.queues).toEqual({
      'run-1': [message({ lostImages: 1 })],
    });
    // Its queue waits for the user: it must not go out short of its picture.
    expect([...restored.paused]).toEqual(['run-1']);

    writeStoredQueueState({ ...restored, sending: {} });
    expect(readStoredQueueState()).toEqual(restored);

    // Resumed by the user, its queue comes back flowing.
    writeStoredQueueState({ ...restored, paused: NONE, sending: {} });
    expect([...readStoredQueueState().paused]).toEqual([]);
  });

  it('reads nothing rather than throwing on a corrupted entry', () => {
    localStorage.setItem('geniro.queuedMessages', '{not json');

    expect(readStoredQueueState().queues).toEqual({});
  });

  it('reads a queue stored with a field this build no longer writes, losing no message', () => {
    localStorage.setItem(
      'geniro.queuedMessages:command-center',
      JSON.stringify({
        queues: {
          'run-1': [
            { id: 'q1', text: 'first', images: [], origin: 'command-center' },
            { id: 'q2', text: 'second', images: [], origin: 'command-center' },
          ],
        },
        paused: ['run-1'],
      }),
    );

    const restored = readStoredQueueState('command-center');
    expect(restored.queues['run-1']?.map(({ text }) => text)).toEqual([
      'first',
      'second',
    ]);
    expect([...restored.paused]).toEqual(['run-1']);
  });

  it('keeps the press trace with the message across a reload', () => {
    const pressTrace = {
      pressedAt: '2026-12-12T10:00:00.000Z',
      decision: 'queue' as const,
      rule: 'agent-working' as const,
      drainKicked: false,
    };
    writeStoredQueueState({
      queues: { 'run-1': [message({ clientMessageId: 'cm-1', pressTrace })] },
      paused: NONE,
      sending: {},
    });

    expect(readStoredQueueState().queues['run-1']?.[0]?.pressTrace).toEqual(
      pressTrace,
    );
  });

  it('reads a message stored before press traces, and keeps a message whose trace it cannot read without that trace', () => {
    localStorage.setItem(
      'geniro.queuedMessages',
      JSON.stringify({
        queues: {
          'run-1': [
            { id: 'old', text: 'before traces', images: [] },
            { id: 'text', text: 'odd trace', images: [], pressTrace: 'soon' },
            {
              id: 'shape',
              text: 'unknown rule',
              images: [],
              pressTrace: {
                pressedAt: '2026-12-12T10:00:00.000Z',
                decision: 'queue',
                rule: 'later',
                drainKicked: false,
              },
            },
          ],
        },
      }),
    );

    expect(readStoredQueueState().queues).toEqual({
      'run-1': [
        { id: 'old', text: 'before traces', images: [] },
        { id: 'text', text: 'odd trace', images: [] },
        { id: 'shape', text: 'unknown rule', images: [] },
      ],
    });
  });
});
