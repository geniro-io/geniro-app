import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import type { MachineSync } from '../../machine-sync/services/machine-sync.service';
import { MACHINE_EXCHANGE_FORMAT } from '../../machines/machines.types';
import type { MachineClient } from '../../machines/services/machine-client.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import type { HomeDoor } from './home-door.service';
import type { MachineCopiesService } from './machine-copies.service';
import type { MachineOwnChats } from './machine-own-chats.service';
import {
  MachineSocketsService,
  MEET_AGAIN_MS,
} from './machine-sockets.service';

const hears = new Map<string, (said?: unknown) => void>();

vi.mock('socket.io-client', () => ({
  io: () => ({
    on: (event: string, listener: () => void) => hears.set(event, listener),
    emit: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('finds a server ready again after an update nobody announced', async () => {
  const links = new MachineLinks();
  let format = MACHINE_EXCHANGE_FORMAT + 1;
  const sockets = new MachineSocketsService(
    links,
    {
      json: async () => ({ format, agents: ['claude'] }),
      credentials: () => ({}),
    } as unknown as MachineClient,
    new MachineRuns(),
    {} as AgentEventBus,
    {} as MachineCopiesService,
    {} as MachineSync,
    {} as HomeDoor,
    {} as ProfileIdentityService,
    { stop: () => undefined } as MachineOwnChats,
  );
  links.onChanged(() => sockets.sync());
  links.set({
    machines: [
      {
        id: 'dev',
        name: 'Dev server',
        geniroId: 'g',
        state: 'ready',
        silentSince: null,
        port: 48_200,
        session: 'a-session-token-of-its-own',
      },
    ],
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(links.places().machines).toMatchObject([
    { state: 'needs-update', agents: [] },
  ]);

  format = MACHINE_EXCHANGE_FORMAT;
  await vi.advanceTimersByTimeAsync(MEET_AGAIN_MS);
  expect(links.places().machines).toMatchObject([
    { state: 'ready', agents: ['claude'] },
  ]);
  sockets.stop();
});

it('takes back the words an agent was writing when the machine went quiet, once', async () => {
  const links = new MachineLinks();
  const runs = new MachineRuns();
  runs.add('there', 'dev');
  const bus = new AgentEventBus(undefined, runs);
  const said: unknown[] = [];
  bus
    .allDeltas({ copies: true })
    .subscribe(({ ownerKey, text, spentCostUsd }) =>
      said.push([ownerKey, text, spentCostUsd]),
    );
  const sockets = new MachineSocketsService(
    links,
    {
      json: async () => ({ format: MACHINE_EXCHANGE_FORMAT, agents: [] }),
      credentials: () => ({}),
    } as unknown as MachineClient,
    runs,
    bus,
    { setHeard: vi.fn() } as unknown as MachineCopiesService,
    {} as MachineSync,
    {} as HomeDoor,
    {} as ProfileIdentityService,
    { stop: () => undefined } as MachineOwnChats,
  );
  links.onChanged(() => sockets.sync());
  links.set({
    machines: [
      {
        id: 'dev',
        name: 'Dev server',
        geniroId: 'g',
        state: 'ready',
        silentSince: null,
        port: 48_200,
        session: 'a-session-token-of-its-own',
      },
    ],
  });
  const delta = { runId: 'there', memberId: null, spentCostUsd: 0.4 };
  hears.get('agent_delta')!({ ...delta, ownerKey: 'lead', text: 'Half a w' });
  hears.get('agent_delta')!({ ...delta, ownerKey: 'lead', text: 'Half a wo' });
  hears.get('agent_delta')!({ ...delta, ownerKey: 'helper', text: 'So' });
  said.length = 0;

  hears.get('disconnect')!();
  hears.get('disconnect')!();

  expect(said).toEqual([
    ['lead', '', 0],
    ['helper', '', 0],
  ]);
  sockets.stop();
});
