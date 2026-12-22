import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ItemWire, RunItemEvent, RunStatusEvent } from '../chat.types';
import { ACTIVITY_AT_EVERY_MS, AgentEventBus } from './agent-events.bus';
import { RunContextRegistry } from './run-context.registry';

function wireItem(runId: string, seq: number): ItemWire {
  return {
    id: `i-${seq}`,
    runId,
    memberId: null,
    seq,
    kind: 'message',
    role: 'assistant',
    payload: { text: 'hi' },
    createdAt: new Date(0).toISOString(),
  };
}

describe('AgentEventBus', () => {
  it('delivers published events to a subscriber of all()', () => {
    const bus = new AgentEventBus();
    const received: RunItemEvent[] = [];
    const sub = bus.all().subscribe((e) => received.push(e));

    bus.publish({ runId: 'r1', item: wireItem('r1', 0) });
    bus.publish({ runId: 'r2', item: wireItem('r2', 0) });

    expect(received.map((e) => e.runId)).toEqual(['r1', 'r2']);
    sub.unsubscribe();
  });

  it('stamps whether that reading is geniro’s stand-in beside it', () => {
    const contexts = new RunContextRegistry();
    contexts.remember('r1', { tokens: 900, window: 200_000, estimated: true });
    const bus = new AgentEventBus(contexts);
    const seen: RunStatusEvent[] = [];
    const sub = bus.allStatuses().subscribe((e) => seen.push(e));

    bus.publishRunStatus({ runId: 'r1', status: null, activity: 'working' });

    expect(seen[0]).toMatchObject({
      contextTokens: 900,
      contextEstimated: true,
    });
    sub.unsubscribe();
  });

  it('stamps the run’s context reading onto every status event', () => {
    // The seam the whole fix rests on. There are five announce sites in the
    // chat service, three in the title service and one shared settle helper —
    // a reading carried by "whichever of those remembered" is one that goes
    // stale at the next site somebody writes, which is how the ring came to be
    // an hour behind on a thread that worked while the user was elsewhere.
    const contexts = new RunContextRegistry();
    contexts.remember('r1', { tokens: 42_000, window: 200_000 });
    const bus = new AgentEventBus(contexts);
    const seen: RunStatusEvent[] = [];
    const sub = bus.allStatuses().subscribe((e) => seen.push(e));

    // An ACTIVITY announce — the commonest one, and the one that says nothing
    // about context at all. It carries the reading anyway.
    bus.publishRunStatus({
      runId: 'r1',
      status: null,
      activity: 'running Bash',
    });
    // …and a settle, which is the moment after which the figure cannot move.
    bus.publishRunStatus({ runId: 'r1', status: 'completed' });

    expect(seen).toHaveLength(2);
    for (const event of seen) {
      expect(event.contextTokens).toBe(42_000);
      expect(event.contextWindowTokens).toBe(200_000);
    }
    sub.unsubscribe();
  });

  it('says nothing about a run it has no reading for', () => {
    // Absence must stay absence: the client holds the row its list fetch gave
    // it, and an announce that invented a figure would overwrite a real one
    // with nothing after a daemon restart, when the registry is empty.
    const bus = new AgentEventBus(new RunContextRegistry());
    const seen: RunStatusEvent[] = [];
    const sub = bus.allStatuses().subscribe((e) => seen.push(e));

    bus.publishRunStatus({ runId: 'r1', status: 'completed' });

    expect(seen[0]).not.toHaveProperty('contextTokens');
    sub.unsubscribe();
  });

  it('lets a producer that states the pair itself keep the last word', () => {
    const contexts = new RunContextRegistry();
    contexts.remember('r1', { tokens: 42_000, window: 200_000 });
    const bus = new AgentEventBus(contexts);
    const seen: RunStatusEvent[] = [];
    const sub = bus.allStatuses().subscribe((e) => seen.push(e));

    bus.publishRunStatus({
      runId: 'r1',
      status: null,
      contextTokens: null,
      contextWindowTokens: 200_000,
    });

    expect(seen[0]?.contextTokens).toBeNull();
    sub.unsubscribe();
  });

  it('keeps the last activity phrase a run announced, and an announce without one leaves it', () => {
    const bus = new AgentEventBus();

    bus.publishRunStatus({
      runId: 'r1',
      status: 'running',
      activity: 'waiting on 2 sub-agents',
    });
    expect(bus.activityOf('r1')).toBe('waiting on 2 sub-agents');

    bus.publishRunStatus({ runId: 'r1', status: 'running', holdingFor: 2 });
    expect(bus.activityOf('r1')).toBe('waiting on 2 sub-agents');
  });

  it.each(['completed', 'failed', 'cancelled'] as const)(
    'forgets the phrase once the run is %s, whatever the announce carried',
    (status) => {
      const bus = new AgentEventBus();
      bus.publishRunStatus({
        runId: 'r1',
        status: 'running',
        activity: 'running Bash',
      });

      bus.publishRunStatus({ runId: 'r1', status, activity: 'running Bash' });

      expect(bus.activityOf('r1')).toBeNull();
    },
  );

  it('forgets the phrase on an announce that names none or an empty one', () => {
    const bus = new AgentEventBus();
    bus.publishRunStatus({
      runId: 'r1',
      status: null,
      activity: 'running Bash',
    });
    bus.publishRunStatus({ runId: 'r1', status: null, activity: null });
    expect(bus.activityOf('r1')).toBeNull();

    bus.publishRunStatus({
      runId: 'r1',
      status: null,
      activity: 'running Bash',
    });
    bus.publishRunStatus({ runId: 'r1', status: null, activity: '' });
    expect(bus.activityOf('r1')).toBeNull();
  });

  it('names no phrase for a run it never announced one for', () => {
    expect(new AgentEventBus().activityOf('r-unknown')).toBeNull();
  });

  describe('a written row’s time', () => {
    const t = (second: number): string =>
      new Date(Date.UTC(2026, 11, 12, 10, 0, second)).toISOString();

    let bus: AgentEventBus;
    let times: RunStatusEvent[];
    let statuses: RunStatusEvent[];

    beforeEach(() => {
      vi.useFakeTimers();
      bus = new AgentEventBus();
      times = [];
      statuses = [];
      bus.allActivityTimes().subscribe((e) => times.push(e));
      bus.allStatuses().subscribe((e) => statuses.push(e));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('announces the first row at once, on its own stream and not to the status subscribers', () => {
      bus.announceRowWritten('r1', t(1), null);

      expect(times).toEqual([{ runId: 'r1', status: null, activityAt: t(1) }]);
      expect(statuses).toEqual([]);
    });

    it('announces a read position on the same stream, not to the status subscribers', () => {
      bus.announceRead('r1', 7);

      expect(times).toEqual([
        { runId: 'r1', status: null, lastReadRootSeq: 7 },
      ]);
      expect(statuses).toEqual([]);
    });

    it('announces a row that bumps the thread at once, inside an open window too', () => {
      bus.announceRowWritten('r1', t(1), null);
      bus.announceRowWritten('r1', t(2), null, true);
      bus.announceRowWritten('r1', t(3), 'done', true);

      expect(times.at(-1)).toEqual({
        runId: 'r1',
        status: null,
        activityAt: t(2),
        bumpedAt: t(2),
      });
      expect(statuses).toEqual([
        {
          runId: 'r1',
          status: null,
          preview: 'done',
          activityAt: t(3),
          bumpedAt: t(3),
        },
      ]);
    });

    it('sends the rest of a window as one announce of its newest time, then opens a new window', async () => {
      bus.announceRowWritten('r1', t(1), null);
      bus.announceRowWritten('r1', t(3), null);
      bus.announceRowWritten('r1', t(2), null);
      bus.announceRowWritten('r2', t(2), null);

      expect(times.map((e) => [e.runId, e.activityAt])).toEqual([
        ['r1', t(1)],
        ['r2', t(2)],
      ]);

      await vi.advanceTimersByTimeAsync(ACTIVITY_AT_EVERY_MS);
      expect(times.map((e) => [e.runId, e.activityAt])).toEqual([
        ['r1', t(1)],
        ['r2', t(2)],
        ['r1', t(3)],
      ]);

      await vi.advanceTimersByTimeAsync(ACTIVITY_AT_EVERY_MS);
      bus.announceRowWritten('r1', t(9), null);
      expect(times.at(-1)).toEqual({
        runId: 'r1',
        status: null,
        activityAt: t(9),
      });
      expect(times).toHaveLength(4);
    });

    it('carries a preview row’s time on its preview announce, which an older pending time does not follow', async () => {
      bus.announceRowWritten('r1', t(1), null);
      bus.announceRowWritten('r1', t(2), null);
      bus.announceRowWritten('r1', t(3), 'done');

      expect(statuses).toEqual([
        { runId: 'r1', status: null, preview: 'done', activityAt: t(3) },
      ]);
      await vi.advanceTimersByTimeAsync(ACTIVITY_AT_EVERY_MS);
      expect(times.map((e) => e.activityAt)).toEqual([t(1)]);
    });
  });

  it('stops delivering after unsubscribe', () => {
    const bus = new AgentEventBus();
    const received: RunItemEvent[] = [];
    const sub = bus.all().subscribe((e) => received.push(e));

    bus.publish({ runId: 'r1', item: wireItem('r1', 0) });
    sub.unsubscribe();
    bus.publish({ runId: 'r1', item: wireItem('r1', 1) });

    expect(received).toHaveLength(1);
  });
});
