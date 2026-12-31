import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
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

it('closes here a suggested reply taken or hidden on the server', async () => {
  const links = new MachineLinks();
  const bus = new AgentEventBus();
  const closed: { id: string }[] = [];
  bus.allSuggestedRepliesClosed().subscribe((said) => closed.push(said));
  const sockets = new MachineSocketsService(
    links,
    {
      json: async () => ({ format: MACHINE_EXCHANGE_FORMAT, agents: [] }),
      credentials: () => ({}),
    } as unknown as MachineClient,
    new MachineRuns(),
    bus,
    { setHeard: vi.fn() } as unknown as MachineCopiesService,
    {} as MachineSync,
    {} as HomeDoor,
    { ownId: async () => 'home' } as unknown as ProfileIdentityService,
    { stop: () => undefined, look: vi.fn() } as unknown as MachineOwnChats,
    {} as AccountSignIns,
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

  hears.get('suggested_reply_closed')!({ id: 'sr_1' });

  expect(closed).toEqual([{ id: 'sr_1' }]);
  sockets.stop();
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
    {} as AccountSignIns,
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
    {} as AccountSignIns,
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

it('has the whole copy of a machine’s chats before it answers, and asks nothing of one that does not', async () => {
  const links = new MachineLinks();
  const runs = new MachineRuns();
  runs.add('first', 'dev');
  runs.add('second', 'dev');
  runs.add('elsewhere', 'other');
  const asked: string[] = [];
  let arrive: () => void = () => undefined;
  const sockets = new MachineSocketsService(
    links,
    {} as MachineClient,
    runs,
    {} as AgentEventBus,
    {
      catchUp: (runId: string) => {
        asked.push(runId);
        return new Promise<void>((resolve) => {
          arrive = resolve;
        });
      },
    } as unknown as MachineCopiesService,
    {} as MachineSync,
    {} as HomeDoor,
    {} as ProfileIdentityService,
    {} as MachineOwnChats,
    {} as AccountSignIns,
  );

  await sockets.catchUp('dev');
  expect(asked).toEqual([]);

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
  let isThere = false;
  const caughtUp = sockets.catchUp('dev').then(() => {
    isThere = true;
  });
  arrive();
  await vi.advanceTimersByTimeAsync(0);
  expect(isThere).toBe(false);
  arrive();
  await caughtUp;
  expect(asked).toEqual(['first', 'second']);
});

it('passes a sign-in change of a server to this Mac’s windows, and learns nothing from it', () => {
  const links = new MachineLinks();
  const signIns = new AccountSignIns();
  signIns.lapsedOn('claude', null);
  const heldBefore = signIns.signedOut();
  let told = 0;
  signIns.onChanged(() => {
    told += 1;
  });
  const sockets = new MachineSocketsService(
    links,
    {
      json: async () => ({ format: MACHINE_EXCHANGE_FORMAT, agents: [] }),
      credentials: () => ({}),
    } as unknown as MachineClient,
    new MachineRuns(),
    {} as AgentEventBus,
    {} as MachineCopiesService,
    {} as MachineSync,
    {} as HomeDoor,
    {} as ProfileIdentityService,
    { stop: () => undefined } as MachineOwnChats,
    signIns,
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

  hears.get('sign_ins_changed')!();

  expect(told).toBe(1);
  expect(signIns.signedOut()).toEqual(heldBefore);
  sockets.stop();
});

it('reads a server’s alerts anew when it says they changed, and lets them go when the line drops', () => {
  const links = new MachineLinks();
  const alerts = { look: vi.fn(), drop: vi.fn() };
  const sockets = new MachineSocketsService(
    links,
    {
      json: async () => ({ format: MACHINE_EXCHANGE_FORMAT, agents: [] }),
      credentials: () => ({}),
    } as unknown as MachineClient,
    new MachineRuns(),
    {} as AgentEventBus,
    { setHeard: vi.fn() } as unknown as MachineCopiesService,
    {} as MachineSync,
    {} as HomeDoor,
    {} as ProfileIdentityService,
    { stop: () => undefined } as MachineOwnChats,
    {} as AccountSignIns,
    alerts as never,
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

  hears.get('resource_alerts_changed')!();
  expect(alerts.look).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'dev' }),
  );

  hears.get('disconnect')!();
  expect(alerts.drop).toHaveBeenCalledWith('dev');
  sockets.stop();
});

it('copies the page of a question card at once, and other rows shortly', () => {
  const links = new MachineLinks();
  const runs = new MachineRuns();
  runs.add('there', 'dev');
  const copies = {
    catchUp: vi.fn(async () => undefined),
    catchUpSoon: vi.fn(),
    setHeard: vi.fn(),
  };
  const sockets = new MachineSocketsService(
    links,
    {
      json: async () => ({ format: MACHINE_EXCHANGE_FORMAT, agents: [] }),
      credentials: () => ({}),
    } as unknown as MachineClient,
    runs,
    new AgentEventBus(undefined, runs),
    copies as unknown as MachineCopiesService,
    {} as MachineSync,
    {} as HomeDoor,
    {} as ProfileIdentityService,
    { stop: () => undefined } as MachineOwnChats,
    {} as AccountSignIns,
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

  hears.get('item')!({ runId: 'there', kind: 'message' });
  expect(copies.catchUp).not.toHaveBeenCalled();
  expect(copies.catchUpSoon).toHaveBeenCalledWith('there');

  hears.get('item')!({ runId: 'there', kind: 'approval_request' });
  expect(copies.catchUp).toHaveBeenCalledTimes(1);

  hears.get('run_status')!({
    runId: 'there',
    status: null,
    awaiting: 'question',
  });
  expect(copies.catchUp).toHaveBeenCalledTimes(2);
  sockets.stop();
});
