import { describe, expect, it } from 'vitest';

import type {
  MonitorEvent,
  MonitorSnapshot,
  RunStatusEvent,
} from '../chat.types';
import { AgentEventBus } from './agent-events.bus';
import type { MonitorRegistry } from './monitor.registry';
import { MonitorAnnouncer } from './monitor-announcer.service';
import type { MonitorStopNotes } from './monitor-stop-notes.service';

const snapshot: MonitorSnapshot = {
  id: 'm1',
  description: 'CI',
  command: 'gh pr checks 42 --watch',
  startedAt: '2026-10-27T10:00:00.000Z',
  endsAt: '2026-10-27T10:10:00.000Z',
  timeoutMs: 600_000,
  events: 0,
  pid: 4242,
  owner: {
    runId: 'run-a',
    memberId: 'chat',
    caller: 'chat',
    conversationId: null,
    callId: null,
    target: 'chat',
  },
};

describe('MonitorAnnouncer', () => {
  it('announces a start and an end on the run, never a batch of output', () => {
    let listener: ((event: MonitorEvent) => unknown) | null = null;
    let running: MonitorSnapshot[] = [];
    const registry = {
      subscribe: (l: (event: MonitorEvent) => unknown) => {
        listener = l;
        return () => undefined;
      },
      stillRunning: (runId: string) =>
        running.filter((monitor) => monitor.owner.runId === runId),
    } as unknown as MonitorRegistry;
    const bus = new AgentEventBus();
    const seen: RunStatusEvent[] = [];
    bus.allStatuses().subscribe((event) => seen.push(event));
    let owed = 0;
    let changed: (runId: string) => void = () => undefined;
    const stops = {
      count: () => owed,
      onChanged: (l: (runId: string) => void) => {
        changed = l;
      },
    } as unknown as MonitorStopNotes;
    new MonitorAnnouncer(registry, bus, stops).onModuleInit();

    listener!({
      type: 'batch',
      monitor: snapshot,
      batch: { lines: ['ok'], omitted: 0 },
    });
    expect(seen).toEqual([]);

    running = [snapshot];
    listener!({ type: 'start', monitor: snapshot });
    running = [];
    listener!({
      type: 'end',
      monitor: snapshot,
      end: { kind: 'exit', code: 0 },
      batch: null,
      wake: true,
      stoppedBy: null,
    });
    expect(seen).toEqual([
      expect.objectContaining({
        runId: 'run-a',
        status: null,
        monitorsChangedAt: expect.any(Number),
        monitorsOpen: 1,
      }),
      expect.objectContaining({
        runId: 'run-a',
        status: null,
        monitorsChangedAt: expect.any(Number),
        monitorsOpen: 0,
      }),
    ]);

    // The user's Stop is one announce, with both counts: none in between
    // says nothing runs and nothing was stopped.
    seen.length = 0;
    listener!({
      type: 'end',
      monitor: snapshot,
      end: { kind: 'stopped', by: 'user' },
      batch: null,
      wake: false,
      stoppedBy: 'user',
    });
    expect(seen).toEqual([]);
    owed = 1;
    changed('run-a');
    expect(seen).toEqual([
      expect.objectContaining({
        runId: 'run-a',
        monitorsOpen: 0,
        monitorsStopped: 1,
      }),
    ]);
  });
});
