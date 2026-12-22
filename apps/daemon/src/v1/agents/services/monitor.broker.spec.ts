import type { EntityManager } from '@mikro-orm/sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Item } from '../../runs/entity/item.entity';
import type { ItemDao } from '../dao/item.dao';
import { monitorRowEntry, monitorRowPayload } from '../utils/monitor-text';
import { MonitorBroker } from './monitor.broker';
import { MonitorRegistry } from './monitor.registry';
import { ProcessRegistry } from './process-registry';

const startRow = (
  id: string,
): Pick<Item, 'runId' | 'memberId' | 'seq' | 'payload'> => ({
  runId: 'run-1',
  memberId: 'agent',
  seq: Number(id.slice(1)),
  payload: JSON.stringify(
    monitorRowPayload(
      [
        monitorRowEntry(
          { id, description: 'CI', batch: { lines: [], omitted: 0 } },
          'start',
        ),
      ],
      null,
      false,
    ),
  ),
});

describe('MonitorBroker', () => {
  let registry = new MonitorRegistry(new ProcessRegistry());

  afterEach(async () => {
    registry.stopRun('run-1', 'teardown');
    await registry.settled('run-1', 5000);
  });

  function brokerOver(
    rows: Pick<Item, 'runId' | 'memberId' | 'seq' | 'payload'>[],
  ) {
    registry = new MonitorRegistry(new ProcessRegistry());
    const monitorRowsOfRuns = vi.fn(async () => rows);
    const broker = new MonitorBroker(
      registry,
      { monitorRowsOfRuns } as unknown as ItemDao,
      { fork: () => ({}) } as unknown as EntityManager,
    );
    broker.register('run-1', 'agent', {
      ownerOf: (caller) => ({
        owner: {
          runId: 'run-1',
          memberId: 'agent',
          caller,
          conversationId: null,
          callId: null,
          target: 'chat',
        },
        cwd: process.cwd(),
      }),
    });
    const start = (command: string) =>
      broker.start(
        'run-1',
        'agent',
        { command, description: 'nap', timeoutMs: 60_000 },
        'agent',
      );
    return { start, monitorRowsOfRuns };
  }

  it("reads a run's earlier monitor ids before its first monitor of the launch, so none is minted again", async () => {
    const { start, monitorRowsOfRuns } = brokerOver([
      startRow('m1'),
      startRow('m3'),
    ]);

    await expect(start('sleep 30')).resolves.toMatchObject({
      status: 'started',
      id: 'm4',
    });
    await expect(start('sleep 31')).resolves.toMatchObject({
      status: 'started',
      id: 'm5',
    });
    expect(monitorRowsOfRuns).toHaveBeenCalledTimes(1);
    expect(monitorRowsOfRuns).toHaveBeenCalledWith(['run-1'], {});
  });

});
