import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type Machine,
  MACHINE_PROTOCOL,
  type MachineIdentity,
} from '../../shared/machines';
import {
  CHECK_EVERY_MS,
  type MachinesDeps,
  MachinesService,
  SILENCE_MS,
} from './machines.service';
import { SshError } from './ssh';

const BOX: Machine = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Box',
  address: 'me@box',
  geniroId: 'geniro-box',
};

function world(machines: Machine[] = [BOX]) {
  const state = {
    enabled: true,
    machines,
    /** The Geniro behind the address, or null while nothing answers. */
    there: {
      geniroId: 'geniro-box',
      protocol: MACHINE_PROTOCOL,
      version: '1.0.0',
    } as MachineIdentity | null,
    /** What the tunnel's end says, when it is not what the SSH command said. */
    behindTunnel: null as MachineIdentity | null,
    paired: new Set<string>(),
    opened: [] as string[],
    closed: [] as string[],
    commands: [] as string[],
    tunnels: 0,
    dropTunnel: () => undefined as void,
  };
  const answer = (): MachineIdentity => {
    if (state.there === null) {
      throw new SshError('Nothing answers at me@box.');
    }
    return state.there;
  };
  const deps: MachinesDeps = {
    enabled: () => state.enabled,
    machines: () => state.machines,
    save: (list) => {
      state.machines = list;
    },
    ssh: {
      run: async (_address, command) => {
        state.commands.push(command);
        const identity = answer();
        return JSON.stringify(
          command.startsWith('geniro pair')
            ? { ...identity, port: 47617, sessionToken: 'token' }
            : {
                identity,
                port: 47617,
                arch: 'arm64',
                proxyHosts: [],
                problem: null,
              },
        );
      },
      tunnel: async (_address, _local, _remote, onClosed) => {
        answer();
        state.tunnels += 1;
        let open = true;
        state.dropTunnel = () => {
          open = false;
          onClosed();
        };
        return {
          isOpen: () => open,
          close: () => {
            open = false;
          },
        };
      },
    },
    freePort: async () => 48_300,
    identity: async () => state.behindTunnel ?? answer(),
    session: {
      holds: async (id) => state.paired.has(id),
      keep: async (id) => {
        state.paired.add(id);
      },
      forget: async (id) => {
        state.paired.delete(id);
      },
    },
    windows: {
      open: async ({ id }) => {
        state.opened.push(id);
      },
      close: (id) => {
        state.closed.push(id);
      },
    },
    deviceLabel: "Geniro on Ann's Mac",
    appVersion: '2.0.0',
    changed: () => undefined,
    log: () => undefined,
  };
  return { state, service: new MachinesService(deps) };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('MachinesService', () => {
  it('opens a machine without a code typed, and pairs with it once', async () => {
    const { state, service } = world();

    await service.open(BOX.id);
    await service.open(BOX.id);

    expect(state.opened).toEqual([BOX.id, BOX.id]);
    expect(state.commands.filter((c) => c.startsWith('geniro pair'))).toEqual([
      `geniro pair --json --device 'Geniro on Ann'\\''s Mac'`,
    ]);
    expect(service.list()[0]).toMatchObject({ status: 'ready', problem: null });
  });

  it.each(['there', 'behindTunnel'] as const)(
    'sends nothing to another Geniro found at the address (%s)',
    async (place) => {
      const { state, service } = world();
      state[place] = {
        geniroId: 'someone-else',
        protocol: MACHINE_PROTOCOL,
        version: '1.0.0',
      };

      await expect(service.open(BOX.id)).rejects.toThrow('Another Geniro');

      expect(state.opened).toEqual([]);
      expect(state.paired.size).toBe(0);
      expect(state.commands).toEqual(['geniro status --json']);
      expect(service.list()[0]?.status).toBe('other-geniro');
    },
  );

  it('closes the window once another Geniro answers behind it', async () => {
    const { state, service } = world();
    service.sync();
    await service.open(BOX.id);

    state.behindTunnel = {
      geniroId: 'someone-else',
      protocol: MACHINE_PROTOCOL,
      version: '1.0.0',
    };
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS + 5_000);

    expect(state.closed).toContain(BOX.id);
    expect(service.list()[0]?.status).toBe('other-geniro');
    service.stop();
  });

  it('opens another version that speaks the same protocol, and asks to update an older one', async () => {
    const { state, service } = world();
    state.there = {
      geniroId: 'geniro-box',
      protocol: MACHINE_PROTOCOL,
      version: '0.9.0',
    };
    await service.open(BOX.id);
    expect(state.opened).toEqual([BOX.id]);

    state.there = { ...state.there, protocol: MACHINE_PROTOCOL - 1 };
    state.dropTunnel();
    await expect(service.open(BOX.id)).rejects.toThrow('too old');
    expect(service.list()[0]).toMatchObject({
      status: 'needs-update',
      version: '0.9.0',
      fix: expect.stringContaining('geniro-server-2.0.0-linux-arm64.tar.gz'),
    });
  });

  it('says No answer after half a minute of silence, and Ready again by itself', async () => {
    const { state, service } = world();
    service.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.list()[0]?.status).toBe('ready');

    state.there = null;
    state.dropTunnel();
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(service.list()[0]?.status).toBe('ready');
    await vi.advanceTimersByTimeAsync(SILENCE_MS);
    expect(service.list()[0]).toMatchObject({
      status: 'no-answer',
      problem: 'Nothing answers at me@box.',
    });

    state.there = {
      geniroId: 'geniro-box',
      protocol: MACHINE_PROTOCOL,
      version: '1.0.0',
    };
    await vi.advanceTimersByTimeAsync(65_000);
    expect(service.list()[0]?.status).toBe('ready');
    service.stop();
  });

  it('adds what answers over SSH, and refuses a second row for one machine', async () => {
    const { state, service } = world([]);

    await expect(
      service.add({ name: 'Box', address: 'me@box' }),
    ).resolves.toMatchObject({ ok: true });
    expect(state.machines).toMatchObject([
      { name: 'Box', address: 'me@box', geniroId: 'geniro-box' },
    ]);

    await expect(
      service.add({ name: 'Again', address: 'other-name' }),
    ).resolves.toMatchObject({ ok: false });
    await expect(
      service.add({ name: 'Bad', address: '-oProxyCommand=x' }),
    ).resolves.toMatchObject({ ok: false });
    state.there = null;
    await expect(
      service.add({ name: 'Gone', address: 'gone' }),
    ).resolves.toEqual({
      ok: false,
      problem: 'Nothing answers at me@box.',
      fix: null,
    });
    expect(state.machines).toHaveLength(1);
  });

  it('removes a machine from this Mac alone: nothing is asked of the machine', async () => {
    const { state, service } = world();
    await service.open(BOX.id);
    const said = state.commands.length;

    await service.remove(BOX.id);

    expect(state.machines).toEqual([]);
    expect(state.paired.size).toBe(0);
    expect(state.closed).toContain(BOX.id);
    expect(state.commands).toHaveLength(said);
  });

  it('reaches nothing while remote work is off, and cuts everything when it is turned off', async () => {
    const { state, service } = world();
    state.enabled = false;
    service.sync();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.commands).toEqual([]);
    expect(service.list()).toEqual([]);
    await expect(service.open(BOX.id)).rejects.toThrow('off');

    state.enabled = true;
    service.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(state.tunnels).toBe(1);
    state.enabled = false;
    service.sync();
    const said = state.commands.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.commands).toHaveLength(said);
    expect(state.closed).toContain(BOX.id);
    expect(state.machines).toHaveLength(1);
  });
});
