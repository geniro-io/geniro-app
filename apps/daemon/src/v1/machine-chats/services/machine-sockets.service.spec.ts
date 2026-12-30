import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { AgentEventBus } from '../../agents/services/agent-events.bus';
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

vi.mock('socket.io-client', () => ({
  io: () => ({ on: vi.fn(), disconnect: vi.fn() }),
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
