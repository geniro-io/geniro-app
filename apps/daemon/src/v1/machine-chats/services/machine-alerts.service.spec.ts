import { describe, expect, it, vi } from 'vitest';

import type { ResourceAlert } from '../../agents/chat.types';
import { ResourceAlertEventBus } from '../../agents/services/resource-alert-events.bus';
import { ResourceWatchService } from '../../agents/services/resource-watch.service';
import type { MachineClient } from '../../machines/services/machine-client.service';
import type { MachineLinks } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { MachineAlertsService } from './machine-alerts.service';

const ALERT: ResourceAlert = {
  id: 'ra-server-1',
  kind: 'thread-memory',
  raisedAt: '2026-12-31T10:00:00.000Z',
  runId: 'ours',
  title: 'Build the index',
  agentKind: 'claude',
  memberId: null,
  command: null,
  threadRssBytes: 9_000_000_000,
  growthBytesPerMinute: null,
  freeDiskBytes: null,
  minFreeDiskBytes: null,
  stoppable: true,
};
const link = { id: 'dev', name: 'Dev server', port: 1, session: 's' };

function build(theirs: ResourceAlert[]) {
  const asked: { method: string; path: string; guest: boolean }[] = [];
  const client = {
    json: vi.fn(async (_link: unknown, request: (typeof asked)[number]) => {
      asked.push(request);
      return request.method === 'GET'
        ? { alerts: theirs }
        : { stoppedPids: [42] };
    }),
  } as unknown as MachineClient;
  const runs = new MachineRuns();
  runs.add('ours', 'dev');
  const bus = new ResourceAlertEventBus();
  const watch = new ResourceWatchService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    bus,
    {} as never,
  );
  const alerts = new MachineAlertsService(
    { require: () => link, open: () => link } as unknown as MachineLinks,
    client,
    runs,
    watch,
    bus,
  );
  alerts.onModuleInit();
  return { alerts, watch, asked, look: () => alerts.look(link as never) };
}

describe('the alerts of a server', () => {
  it('stand beside this Mac’s own with the server’s name, a thread’s only for a chat this Mac has', async () => {
    const { watch, look } = build([
      ALERT,
      { ...ALERT, id: 'ra-server-2', runId: 'another-macs' },
      {
        ...ALERT,
        id: 'ra-server-3',
        kind: 'memory-pressure',
        runId: 'another-macs',
      },
    ]);

    await look();

    expect(watch.list().alerts).toMatchObject([
      { id: 'ra-server-1', machine: 'Dev server', runId: 'ours' },
      {
        id: 'ra-server-3',
        machine: 'Dev server',
        runId: null,
        title: null,
        stoppable: false,
      },
    ]);
  });

  it('are stopped on the server, as whoever pressed', async () => {
    const { watch, asked, look } = build([ALERT]);
    await look();

    await expect(watch.stop('ra-server-1', true)).resolves.toEqual({
      stoppedPids: [42],
    });

    expect(asked).toContainEqual(
      expect.objectContaining({
        method: 'POST',
        path: '/v1/resource-alerts/ra-server-1/stop',
        guest: true,
      }),
    );
  });

  it('are not listed once the server goes quiet, and not at all with the alerts off here', async () => {
    const { alerts, watch, look } = build([ALERT]);
    await look();
    watch.setConfig({
      enabled: false,
      threadMemoryBytes: 0,
      minFreeDiskBytes: 0,
    } as never);
    expect(watch.list().alerts).toEqual([]);

    watch.setConfig({ enabled: true } as never);
    alerts.drop('dev');
    expect(watch.list().alerts).toEqual([]);
  });
});
