import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MachineRuns } from '../../machines/services/machine-runs.registry';
import type { RunWire } from '../chat.types';
import { AgentEventBus } from './agent-events.bus';

/**
 * Who hears of a chat that runs on another machine. Everybody else would name,
 * count, follow or continue it a second time; the machine did already.
 */
const HEARD_BY: Readonly<Record<string, string[]>> = {
  'command-center/services/command-center-events.service.ts': [
    'all',
    'allChanged',
    'allStatuses',
  ],
  'external-api/services/external-events.service.ts': [
    'all',
    'allChanged',
    'allStatuses',
  ],
  'lessons/services/lesson-segment.service.ts': ['allChanged'],
  'notifications/gateways/notifications.gateway.ts': [
    'all',
    'allActivityTimes',
    'allChanged',
    'allDeltas',
    'allReviewCommentChanges',
    'allRowsMissed',
    'allStatuses',
    'allThreadMessageChanges',
  ],
  'schedules/services/schedule-runs.service.ts': ['allChanged'],
  'schedules/services/schedule-settle.service.ts': ['allStatuses'],
  'shares/services/share.service.ts': ['allChanged'],
  'tasks/services/epics.service.ts': ['allStatuses'],
  'tasks/services/task-settle.service.ts': ['allChanged', 'allStatuses'],
};

describe('a chat of another machine on the event bus', () => {
  it('is told to the windows, the board, the cards, the schedules, the lessons, the shared pages and a program that follows it, and to no one else', () => {
    const source = join(import.meta.dirname, '../..');
    const hearing: Record<string, string[]> = {};
    for (const path of readdirSync(source, {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (!path.endsWith('.ts') || path.endsWith('.spec.ts')) {
        continue;
      }
      const streams = [
        ...readFileSync(join(source, path), 'utf8').matchAll(
          /\.(all\w*)\(\{ copies: true \}\)/g,
        ),
      ].map(([, stream]) => stream!);
      if (streams.length > 0) {
        hearing[path] = streams.toSorted();
      }
    }
    expect(hearing).toEqual(HEARD_BY);
  });

  it('reaches only a subscriber that asked for copies, on every stream that names a chat', () => {
    const machines = new MachineRuns();
    machines.add('there', 'dev-server');
    const bus = new AgentEventBus(undefined, machines);
    const heard = { default: [] as string[], copies: [] as string[] };
    const listen = (into: string[], copies: boolean): void => {
      const hearing = { copies };
      bus.all(hearing).subscribe(({ runId }) => into.push(`item ${runId}`));
      bus
        .allStatuses(hearing)
        .subscribe(({ runId }) => into.push(`status ${runId}`));
      bus
        .allDeltas(hearing)
        .subscribe(({ runId }) => into.push(`delta ${runId}`));
      bus
        .allThreadMessageChanges(hearing)
        .subscribe(({ runId }) => into.push(`waiting ${runId}`));
      bus
        .allRowsMissed(hearing)
        .subscribe(({ runId }) => into.push(`missed ${runId}`));
      bus
        .allReviewCommentChanges(hearing)
        .subscribe(({ runId }) => into.push(`review ${runId}`));
      bus
        .allChanged(hearing)
        .subscribe((runs) =>
          into.push(...runs.map(({ id }) => `changed ${id}`)),
        );
    };
    listen(heard.default, false);
    listen(heard.copies, true);

    for (const runId of ['here', 'there']) {
      bus.publish({ runId, item: {} as never });
      bus.publishRunStatus({ runId, status: 'running' });
      bus.publishDelta({ runId } as never);
      bus.publishThreadMessagesChanged(runId);
      bus.publishRowsMissed({ runId, afterSeq: 4 });
      bus.publishReviewCommentsChanged(runId);
    }
    bus.publishRunsChanged([{ id: 'here' }, { id: 'there' }] as RunWire[]);

    const kinds = [
      'item',
      'status',
      'delta',
      'waiting',
      'missed',
      'review',
      'changed',
    ];
    expect(heard.default.toSorted()).toEqual(
      kinds.map((kind) => `${kind} here`).toSorted(),
    );
    expect(heard.copies.toSorted()).toEqual(
      kinds.flatMap((kind) => [`${kind} here`, `${kind} there`]).toSorted(),
    );
  });
});
