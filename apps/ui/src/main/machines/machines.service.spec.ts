import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type Machine,
  MACHINE_PROTOCOL,
  type MachineIdentity,
} from '../../shared/machines';
import { CHECK_EVERY_MS, SILENCE_MS } from './machine-connection';
import type { MachineRelayDeps } from './machine-relay';
import { NoAnswerError, type Tunnel } from './machine-way';
import { type MachinesDeps, MachinesService } from './machines.service';

/** What a machine's opening waits for, in order. */
const STEPS = [
  'status',
  'tunnel',
  'identity',
  'relay',
  'held',
  'pair',
  'keep',
  'window',
] as const;
type Step = (typeof STEPS)[number];

const BOX: Machine = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Box',
  address: 'me@box',
  geniroId: 'geniro-box',
};

function world(machines: Machine[] = [BOX]) {
  const state = {
    machines,
    /** The Geniro behind the address, or null while nothing answers. */
    there: {
      geniroId: 'geniro-box',
      protocol: MACHINE_PROTOCOL,
      version: '1.0.0',
    } as MachineIdentity | null,
    /** What the tunnel's end says, when it is not what the SSH command said. */
    behindTunnel: null as MachineIdentity | null,
    /** The session kept for each machine. */
    paired: new Map<string, string>(),
    /** The machine was told to forget this Mac's session. */
    signedOut: false,
    linked: 0,
    opened: [] as string[],
    closed: [] as string[],
    commands: [] as string[],
    tunnels: 0,
    openTunnels: 0,
    openRelays: 0,
    dropTunnel: () => undefined as void,
    relay: null as MachineRelayDeps | null,
    /** Fields a machine may answer `geniro status --json` with instead. */
    status: {} as Record<string, unknown>,
    /** The step held until `release`. */
    held: null as Step | null,
    reached: () => undefined as void,
    released: Promise.resolve(),
  };
  const at = async (step: Step): Promise<void> => {
    if (state.held === step) {
      state.reached();
      await state.released;
    }
  };
  const answer = (): MachineIdentity => {
    if (state.there === null) {
      throw new NoAnswerError('Nothing answers at me@box.');
    }
    return state.there;
  };
  const deps: MachinesDeps = {
    machines: () => state.machines,
    save: (list) => {
      state.machines = list;
    },
    way: () => ({
      run: async (command) => {
        state.commands.push(command);
        await at(command.startsWith('geniro pair') ? 'pair' : 'status');
        const identity = answer();
        return JSON.stringify(
          command.startsWith('geniro pair')
            ? {
                ...identity,
                port: 47617,
                sessionToken: 'a-session-token-of-its-own',
              }
            : {
                identity,
                port: 47617,
                arch: 'arm64',
                proxyHosts: [],
                problem: null,
                ...state.status,
              },
        );
      },
      tunnel: async (_remote, onClosed) => {
        answer();
        await at('tunnel');
        state.tunnels += 1;
        state.openTunnels += 1;
        let open = true;
        const end = (): void => {
          state.openTunnels -= open ? 1 : 0;
          open = false;
        };
        state.dropTunnel = () => {
          end();
          onClosed();
        };
        return {
          isOpen: () => open,
          connect: () => {
            throw new Error('nothing connects here');
          },
          close: end,
        };
      },
    }),
    relay: async (_id, relayDeps) => {
      await at('relay');
      state.relay = relayDeps;
      state.openRelays += 1;
      return {
        port: 48_300,
        close: () => {
          state.openRelays -= 1;
        },
      };
    },
    identity: async () => {
      await at('identity');
      return state.behindTunnel ?? answer();
    },
    session: {
      held: async (id) => {
        await at('held');
        const token = state.paired.get(id);
        return token === undefined
          ? null
          : { token, accepted: !state.signedOut };
      },
      keep: async (id, _port, token) => {
        await at('keep');
        state.signedOut = false;
        state.paired.set(id, token);
      },
      forget: async (id) => {
        state.paired.delete(id);
      },
    },
    windows: {
      open: async ({ id }, _port, signal) => {
        await at('window');
        signal.throwIfAborted();
        state.opened.push(id);
      },
      close: (id) => {
        state.closed.push(id);
      },
    },
    deviceLabel: "Geniro on Ann's Mac",
    appVersion: '2.0.0',
    changed: () => undefined,
    linked: () => {
      state.linked += 1;
    },
    log: () => undefined,
  };
  return { state, service: new MachinesService(deps) };
}

/** Starts an opening and stops it at `step`; `release` lets it go on. */
async function openedUpTo(step: Step) {
  const { state, service } = world();
  let release = (): void => undefined;
  state.held = step;
  state.released = new Promise((resolve) => {
    release = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    state.reached = resolve;
  });
  const opening = service.open(BOX.id);
  opening.catch(() => undefined);
  await reached;
  return { state, service, opening, release };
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

  it('lets chats start there with its window never opened, and says when they cannot', async () => {
    const { state, service } = world();
    service.start();
    expect(service.links()).toMatchObject([
      { id: BOX.id, state: 'connecting', port: null, session: null },
    ]);

    await vi.advanceTimersByTimeAsync(0);
    const open = {
      id: BOX.id,
      name: 'Box',
      geniroId: 'geniro-box',
      state: 'ready',
      silentSince: null,
      port: 48_300,
      session: 'a-session-token-of-its-own',
    };
    expect(service.links()).toEqual([open]);
    expect(state.opened).toEqual([]);

    state.there = null;
    state.dropTunnel();
    const told = state.linked;
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS + SILENCE_MS);
    expect(service.links()).toMatchObject([
      {
        state: 'no-answer',
        silentSince: expect.any(String),
        port: null,
        session: null,
      },
    ]);
    expect(state.linked).toBeGreaterThan(told);
    service.stop();
  });

  it('asks for no other session by itself once the machine refused the one it gave', async () => {
    const { state, service } = world();
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    const paired = () =>
      state.commands.filter((c) => c.startsWith('geniro pair')).length;

    state.signedOut = true;
    await vi.advanceTimersByTimeAsync(3 * CHECK_EVERY_MS);
    expect(paired()).toBe(1);
    expect(service.links()).toMatchObject([
      { state: 'no-answer', session: null },
    ]);
    expect(service.list()[0]?.problem).toContain('signed out there');

    await service.open(BOX.id);
    expect(paired()).toBe(2);
    expect(service.links()).toMatchObject([{ state: 'ready' }]);
    expect(service.list()[0]?.problem).toBeNull();
    service.stop();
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

  it('asks for a git name and email while the machine has none, opens it all the same, and stops once it has them', async () => {
    const { state, service } = world();
    const box = {
      geniroId: 'geniro-box',
      protocol: MACHINE_PROTOCOL,
      version: '1.0.0',
    };
    service.start();
    state.there = { ...box, needsGitIdentity: true };
    state.behindTunnel = state.there;

    await service.open(BOX.id);

    expect(state.opened).toEqual([BOX.id]);
    expect(service.list()[0]).toMatchObject({
      status: 'ready',
      problem: expect.stringContaining('Set your git name and email'),
      fix: expect.stringContaining('git config --global user.email'),
    });

    state.there = { ...box, needsGitIdentity: false };
    state.behindTunnel = state.there;
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS + 5_000);

    expect(service.list()[0]).toMatchObject({ problem: null, fix: null });
    service.stop();
  });

  it('closes the window once another Geniro answers behind it', async () => {
    const { state, service } = world();
    service.start();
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
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.list()[0]?.status).toBe('ready');
    const lastAnswer = new Date().toISOString();

    state.there = null;
    state.dropTunnel();
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(service.list()[0]?.status).toBe('ready');
    await vi.advanceTimersByTimeAsync(SILENCE_MS);
    expect(service.list()[0]).toMatchObject({
      status: 'no-answer',
      problem: null,
      silentSince: lastAnswer,
    });

    state.there = {
      geniroId: 'geniro-box',
      protocol: MACHINE_PROTOCOL,
      version: '1.0.0',
    };
    await vi.advanceTimersByTimeAsync(65_000);
    expect(service.list()[0]).toMatchObject({
      status: 'ready',
      silentSince: null,
    });
    service.stop();
  });

  it('names no moment of a last answer for a machine that has not answered since the app started', async () => {
    const { state, service } = world();
    state.there = null;
    service.start();
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS + SILENCE_MS);
    expect(service.list()[0]).toMatchObject({
      status: 'no-answer',
      silentSince: null,
    });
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

  it.each(STEPS)(
    'keeps no session of a machine removed while its opening waits for %s',
    async (step) => {
      const { state, service, opening, release } = await openedUpTo(step);

      const removed = service.remove(BOX.id);
      release();
      await removed;

      await expect(opening).rejects.toThrow('not in the list any more');
      expect(state.opened).toEqual([]);
      expect(state.paired.size).toBe(0);
      expect(state).toMatchObject({ openTunnels: 0, openRelays: 0 });
    },
  );

  it('gives the window no way to the machine from the loss of the tunnel until the same Geniro answers again', async () => {
    const { state, service } = world();
    service.start();
    await service.open(BOX.id);
    const way = (): Tunnel | null | undefined => state.relay?.tunnel();
    expect(way()).not.toBeNull();

    state.dropTunnel();
    expect(way()).toBeNull();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(way()).not.toBeNull();

    const other = {
      geniroId: 'someone-else',
      protocol: MACHINE_PROTOCOL,
      version: '1.0.0',
    };
    expect(state.relay?.admits(other)).toBe(false);
    expect(way()).toBeNull();
    expect(state.closed).toContain(BOX.id);
    service.stop();
  });

  it('offers no command built of what a machine says', async () => {
    const { state, service } = world();
    state.there = {
      geniroId: 'geniro-box',
      protocol: MACHINE_PROTOCOL - 1,
      version: '0.9.0',
    };
    state.status = { arch: "x64.tar.gz x; touch /tmp/owned; '" };

    await expect(service.open(BOX.id)).rejects.toThrow('too old');
    expect(service.list()[0]).toMatchObject({
      status: 'needs-update',
      fix: null,
    });
  });

  it.each([
    ['no protocol', { identity: { geniroId: 'geniro-box', version: '1' } }],
    [
      'a protocol in words',
      { identity: { geniroId: 'geniro-box', protocol: '1', version: '1' } },
    ],
    ['a port that is not one', { port: '22 -o ProxyCommand=x' }],
  ])(
    'refuses an answer with %s, in words and with no command',
    async (_what, status) => {
      const { state, service } = world([]);
      state.status = status;

      await expect(
        service.add({ name: 'Box', address: 'me@box' }),
      ).resolves.toEqual({
        ok: false,
        problem: expect.stringContaining('does not understand'),
        fix: null,
      });
      expect(state.machines).toEqual([]);
    },
  );
});
