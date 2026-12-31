import { once } from 'node:events';
import { Socket } from 'node:net';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type AddMachineInput,
  type Machine,
  MACHINE_PROTOCOL,
  type MachineIdentity,
  type UnendedSignIn,
} from '../../shared/machines';
import { CHECK_EVERY_MS, SILENCE_MS } from './machine-connection';
import type {
  AccessLeft,
  MachineProvider,
  NewMachine,
} from './machine-provider';
import type { MachineRelayDeps } from './machine-relay';
import {
  AddressNeededError,
  MachineError,
  type MachineWay,
  NoAnswerError,
  type Tunnel,
} from './machine-way';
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
  kind: 'own-server',
  access: { by: 'user-ssh' },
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
    /** What the daemon says of the machines. */
    places: null as { location: string; state: string }[] | null,
    opened: [] as string[],
    closed: [] as string[],
    commands: [] as string[],
    /** What the machine says when it is asked to update. */
    update: { state: 'off' } as { state: string; problem?: string },
    updatesAsked: [] as string[],
    /** Ports of the machine's own that were asked for. */
    dialled: [] as number[],
    tunnels: 0,
    openTunnels: 0,
    openRelays: 0,
    dropTunnel: () => undefined as void,
    relay: null as MachineRelayDeps | null,
    /** Fields a machine may answer `geniro status --json` with instead. */
    status: {} as Record<string, unknown>,
    /** What the provider finds behind the next line it is given, or throws. */
    found: (): NewMachine => {
      throw new Error('nothing was given');
    },
    /** Accesses taken back, and through which other one. */
    takenBack: [] as { access: Machine['access']; through: string | null }[],
    /** Sign-ins whose end at the vendor was not confirmed, as they are stored. */
    unended: [] as UnendedSignIn[],
    /** Accesses that stand in the list now, as the provider was told. */
    kept: [] as Machine['access'][],
    /** What taking an access back leaves behind. */
    leaves: {
      command: null,
      keyKept: false,
      signIns: {
        left: [],
        unconfirmed: [],
        unreturned: [],
        othersRemain: false,
        problem: null,
      },
    } as AccessLeft,
    /** Looks for what chats there wrote, and what stood when each was taken. */
    lookedLast: [] as { id: string; isListed: boolean; isReached: boolean }[],
    whileLooking: async () => undefined as void,
    /** What the page of a machine kept cannot be erased. */
    isStorageStuck: false,
    /** The step that fails. */
    fails: null as Step | null,
    /** The step held until `release`. */
    held: null as Step | null,
    reached: () => undefined as void,
    released: Promise.resolve(),
  };
  const at = async (step: Step): Promise<void> => {
    if (state.fails === step) {
      throw new MachineError(`${step} failed`);
    }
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
  const wayTo = (access: Machine['access']): MachineWay => ({
    accessId: access.by === 'geniro-key' ? access.keyId : null,
    asks: (problem, command) => new MachineError(problem, `there: ${command}`),
    run: async (command) => {
      if (command.startsWith('geniro update')) {
        answer();
        state.updatesAsked.push(command);
        return JSON.stringify({ problem: null, ...state.update });
      }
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
              hostName: 'box',
              proxyHosts: [],
              problem: null,
              ...state.status,
            },
      );
    },
    terminal: async (command) => ({ file: 'ssh', args: [command] }),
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
        dial: (port) => {
          state.dialled.push(port);
          return new Socket();
        },
        close: end,
      };
    },
  });
  const provider = (): MachineProvider<AddMachineInput> => ({
    kind: 'own-server',
    add: async () => state.found(),
    wayTo: ({ access }) => wayTo(access),
    remove: async ({ access }, { through }) => {
      state.takenBack.push({ access, through: through?.accessId ?? null });
      return state.leaves;
    },
    kept: ({ access }) => void state.kept.push(access),
    resume: () => undefined,
  });
  const deps: MachinesDeps = {
    unended: () => state.unended,
    saveUnended: (list) => {
      state.unended = list;
    },
    machines: () => state.machines,
    save: (list) => {
      state.machines = list;
    },
    providers: { 'own-server': provider() },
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
      signOut: async (id) => {
        state.paired.delete(id);
      },
      forget: async (id) => {
        if (state.isStorageStuck) {
          throw new Error('the storage is in use');
        }
        state.paired.delete(id);
      },
    },
    lastLook: async (id) => {
      state.lookedLast.push({
        id,
        isListed: state.machines.some((machine) => machine.id === id),
        isReached: state.openTunnels > 0,
      });
      await state.whileLooking();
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
    places: async () => state.places,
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
      `geniro pair --json --device 'Geniro on Ann'\\''s Mac' --access ${BOX.id}`,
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
      fix: 'there: curl -fsSL https://raw.githubusercontent.com/geniro-io/geniro-app/v2.0.0/scripts/install.sh | GENIRO_VERSION=v2.0.0 bash',
    });
  });

  it('says Needs update where the daemon cannot share chats, and closes nothing for it', async () => {
    const { state, service } = world();
    const says = async (place: string): Promise<void> => {
      state.places = [{ location: `machine:${BOX.id}`, state: place }];
      await vi.advanceTimersByTimeAsync(5_000);
    };
    service.start();
    await vi.advanceTimersByTimeAsync(0);

    await says('needs-update');

    expect(service.list()[0]).toMatchObject({
      status: 'needs-update',
      problem: expect.stringContaining('too old'),
      fix: 'there: curl -fsSL https://raw.githubusercontent.com/geniro-io/geniro-app/v2.0.0/scripts/install.sh | GENIRO_VERSION=v2.0.0 bash',
    });
    expect(service.links()).toMatchObject([{ state: 'ready' }]);
    expect(state.openTunnels).toBe(1);
    expect(state.closed).toEqual([]);
    await service.open(BOX.id);
    expect(state.opened).toEqual([BOX.id]);

    await says('ready');
    expect(service.list()[0]).toMatchObject({
      status: 'ready',
      problem: null,
      fix: null,
    });
    service.stop();
  });

  it('tells the user to update this app, not the server, where the server is the newer one', async () => {
    const { state, service } = world();
    state.there = { ...state.there!, version: '3.0.0' };
    state.places = [{ location: `machine:${BOX.id}`, state: 'needs-update' }];
    service.start();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(service.list()[0]).toMatchObject({
      status: 'app-needs-update',
      fix: null,
    });
    service.stop();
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

  const LINE: AddMachineInput = { line: 'geniro://…', address: null };
  const KEYED: NewMachine = {
    kind: 'own-server',
    name: 'box',
    address: 'geniro@203.0.113.7',
    access: {
      by: 'geniro-key',
      keyId: 'b'.repeat(16),
      hostKey: 'H'.repeat(43),
    },
    geniroId: 'geniro-box',
  };

  it('adds what was found, and refuses a second row for one machine', async () => {
    const { state, service } = world([]);
    state.found = () => ({ ...KEYED, access: { by: 'user-ssh' } });

    await expect(service.add(LINE)).resolves.toMatchObject({ ok: true });
    expect(state.kept).toEqual([state.machines.at(-1)!.access]);
    expect(state.machines).toMatchObject([
      { name: 'box', address: 'geniro@203.0.113.7', geniroId: 'geniro-box' },
    ]);
    await expect(service.add(LINE)).resolves.toMatchObject({
      ok: false,
      problem: 'This machine is already in the list as box.',
    });
    expect(state.machines).toHaveLength(1);
  });

  it.each(['tunnel', 'identity', 'pair'] as const)(
    'adds nothing, and gives its access back, when the way fails at %s',
    async (step) => {
      const { state, service } = world([]);
      state.found = () => KEYED;
      state.fails = step;
      await expect(service.add(LINE)).resolves.toMatchObject({
        ok: false,
        problem: `${step} failed`,
      });
      expect(state.machines).toEqual([]);
      expect(state.takenBack).toEqual([
        { access: KEYED.access, through: null },
      ]);
      expect(state.openTunnels).toBe(0);
    },
  );

  it('keeps the old way in, its window and its session when a new line of the machine leads nowhere', async () => {
    const old = { ...KEYED.access, keyId: 'a'.repeat(16) } as Machine['access'];
    const { state, service } = world([{ ...BOX, access: old }]);
    await service.open(BOX.id);
    state.found = () => KEYED;
    state.fails = 'tunnel';

    await expect(service.add(LINE)).resolves.toMatchObject({ ok: false });
    expect(state.machines).toEqual([{ ...BOX, access: old }]);
    expect(state.takenBack).toEqual([{ access: KEYED.access, through: null }]);
    expect(service.links()).toMatchObject([{ state: 'ready' }]);
    expect(state.closed).toEqual([]);
  });

  it('says why nothing was added, and when only the address is missing', async () => {
    const { state, service } = world([]);
    state.found = () => {
      throw new MachineError('It was used already.', 'geniro connect');
    };
    await expect(service.add(LINE)).resolves.toEqual({
      ok: false,
      problem: 'It was used already.',
      fix: 'geniro connect',
      needsAddress: false,
    });
    state.found = () => {
      throw new AddressNeededError('How do you reach it?');
    };
    await expect(service.add(LINE)).resolves.toMatchObject({
      ok: false,
      needsAddress: true,
    });
    expect(state.machines).toEqual([]);
  });

  it('takes a new line of a machine in the list for its new way in: the row, its name and its chats stay', async () => {
    const old = { ...KEYED.access, keyId: 'a'.repeat(16) } as Machine['access'];
    const { state, service } = world([
      { ...BOX, name: 'My own name', access: old },
    ]);
    await service.open(BOX.id);
    state.found = () => KEYED;
    // What the machine does with the session of a key it was told to forget.
    state.signedOut = true;

    await expect(service.add(LINE)).resolves.toMatchObject({
      ok: true,
      machine: { id: BOX.id, name: 'My own name' },
    });
    expect(state.machines).toEqual([
      {
        ...BOX,
        name: 'My own name',
        address: KEYED.address,
        access: KEYED.access,
      },
    ]);
    expect(state.takenBack).toEqual([{ access: old, through: 'b'.repeat(16) }]);
    await vi.waitFor(() =>
      expect(service.links()).toMatchObject([
        { state: 'ready', session: expect.any(String) },
      ]),
    );
    expect(
      state.commands.filter((said) => said.startsWith('geniro pair')),
    ).toEqual([
      expect.stringContaining(`--access ${'a'.repeat(16)}`),
      expect.stringContaining(`--access ${'b'.repeat(16)}`),
    ]);
  });

  it('opens a terminal in a folder there, with a shell or the program named, whatever the words hold', async () => {
    const { service } = world();
    const wordsOf = async (asked: Parameters<typeof service.terminal>[1]) =>
      (await service.terminal(BOX.id, asked)).args[0];
    await expect(wordsOf({ cwd: null })).resolves.toBe('exec "$SHELL" -l');
    await expect(wordsOf({ cwd: "/srv/it's a; shop" })).resolves.toBe(
      `cd '/srv/it'\\''s a; shop' && exec "$SHELL" -l`,
    );
    await expect(
      wordsOf({ cwd: '/srv', command: ['geniro', 'continue', '$(id)'] }),
    ).resolves.toBe("cd /srv && exec geniro continue '$(id)'");
    await expect(
      service.terminal('22222222-2222-4222-8222-222222222222', { cwd: null }),
    ).rejects.toThrow('not in the list any more');
  });

  it('renames a machine for the list and for the chats that run there', async () => {
    const { state, service } = world();
    const told = state.linked;
    expect(service.rename(BOX.id, 'Workshop')).toMatchObject({
      name: 'Workshop',
    });
    expect(state.machines).toEqual([{ ...BOX, name: 'Workshop' }]);
    expect(service.links()).toMatchObject([{ name: 'Workshop' }]);
    expect(state.linked).toBeGreaterThan(told);
  });

  it('removes a machine with its session, and takes back its way in', async () => {
    const { state, service } = world();
    await service.open(BOX.id);
    const said = state.commands.length;

    await service.remove(BOX.id);

    expect(state.machines).toEqual([]);
    expect(state.paired.size).toBe(0);
    expect(state.closed).toContain(BOX.id);
    expect(state.commands).toHaveLength(said);
    expect(state.takenBack).toEqual([{ access: BOX.access, through: null }]);
  });

  it('gets what chats there wrote while the server still lets this Mac in', async () => {
    const { state, service } = world();
    await service.open(BOX.id);
    await service.remove(BOX.id);
    expect(state.lookedLast).toEqual([
      { id: BOX.id, isListed: true, isReached: true },
    ]);
  });

  it('takes back the way in that stands when it goes, though another came while it looked for the last work', async () => {
    const { state, service } = world();
    state.whileLooking = async () => {
      state.machines = state.machines.map((machine) => ({
        ...machine,
        access: KEYED.access,
      }));
    };
    await service.remove(BOX.id);
    expect(state.machines).toEqual([]);
    expect(state.takenBack).toEqual([{ access: KEYED.access, through: null }]);
  });

  it('takes back the way in though the data of the page could not be erased here', async () => {
    const { state, service } = world();
    state.isStorageStuck = true;
    await service.remove(BOX.id);
    expect(state.takenBack).toEqual([{ access: BOX.access, through: null }]);
  });

  it('says that the server still trusts this Mac, and the key it kept, instead of a success', async () => {
    const { state, service } = world([{ ...BOX, access: KEYED.access }]);
    state.leaves = {
      command: 'geniro devices remove b',
      keyKept: true,
      signIns: null,
    };
    await expect(service.remove(BOX.id)).resolves.toMatchObject({
      accessCommand: 'geniro devices remove b',
      keyKept: 'b'.repeat(16),
    });
    expect(state.machines).toEqual([]);
  });

  it('passes on what the server did with the sign-ins, and erases nothing by itself', async () => {
    const { state, service } = world();
    await service.open(BOX.id);
    const said = state.commands.length;
    state.leaves.signIns = {
      left: ['GitHub'],
      unconfirmed: [],
      unreturned: ['2 notes'],
      othersRemain: false,
      problem: null,
    };
    await expect(service.remove(BOX.id)).resolves.toMatchObject({
      signInsLeft: false,
      signInsStay: false,
      signInsProblem: null,
      notErased: ['GitHub'],
      unreturned: ['2 notes'],
    });
    expect(state.commands).toHaveLength(said);
    expect(state.takenBack).toHaveLength(1);
  });

  it('says the sign-ins stay where the server lets another Mac in, and may be there where it did not say', async () => {
    const kept = world();
    kept.state.leaves.signIns!.othersRemain = true;
    await expect(kept.service.remove(BOX.id)).resolves.toMatchObject({
      signInsLeft: false,
      signInsStay: true,
    });

    const unheard = world();
    unheard.state.leaves = {
      command: 'geniro devices remove b',
      keyKept: false,
      signIns: null,
    };
    await expect(unheard.service.remove(BOX.id)).resolves.toMatchObject({
      signInsLeft: true,
      signInsStay: false,
    });
    expect(unheard.state.machines).toEqual([]);
  });

  it('records under the server’s name a sign-in the vendor did not confirm as ended, until Done', async () => {
    const { state, service } = world();
    state.leaves.signIns!.unconfirmed = ['codex'];
    await service.remove(BOX.id);
    expect(state.unended).toEqual([
      {
        id: expect.any(String),
        signIn: 'codex',
        machine: BOX.name,
        at: new Date().toISOString(),
      },
    ]);
    service.dismissUnended(state.unended[0]!.id);
    expect(state.unended).toEqual([]);
  });

  it('records nothing where every sign-in ended', async () => {
    const { state, service } = world();
    await service.remove(BOX.id);
    expect(state.unended).toEqual([]);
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

  it('has the machine follow the version of this app, and says so until it answers with it', async () => {
    const { state, service } = world();
    state.update = { state: 'running' };
    service.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(state.updatesAsked).toEqual(['geniro update 2.0.0 --json']);
    expect(service.list()[0]).toMatchObject({
      status: 'updating',
      version: '1.0.0',
      problem: null,
    });
    const before = state.there!;
    state.there = null;
    state.dropTunnel();
    await vi.advanceTimersByTimeAsync(3 * CHECK_EVERY_MS);
    expect(service.list()[0]?.status).toBe('updating');

    state.there = { ...before, version: '2.0.0' };
    await vi.advanceTimersByTimeAsync(5 * CHECK_EVERY_MS);
    const asked = state.updatesAsked.length;
    expect(service.list()[0]).toMatchObject({
      status: 'ready',
      version: '2.0.0',
    });
    await vi.advanceTimersByTimeAsync(10 * CHECK_EVERY_MS);
    expect(state.updatesAsked).toHaveLength(asked);
    service.stop();
  });

  it('says once why a machine was not updated, with the command that does it, and goes on with it', async () => {
    const { state, service } = world();
    state.update = { state: 'failed', problem: 'It did not start.' };
    service.start();
    await vi.advanceTimersByTimeAsync(10 * CHECK_EVERY_MS);

    expect(state.updatesAsked).toHaveLength(1);
    expect(service.list()[0]).toMatchObject({
      status: 'ready',
      problem: 'Geniro there was not updated to 2.0.0: It did not start.',
      fix: expect.stringContaining('GENIRO_VERSION=v2.0.0') as unknown,
    });
    expect(service.links()).toMatchObject([{ state: 'ready' }]);
    service.stop();
  });

  it('lets the agents of a machine end first, and does not wait where it cannot work with it', async () => {
    const { state, service } = world();
    state.update = { state: 'busy' };
    service.start();
    await vi.advanceTimersByTimeAsync(4 * CHECK_EVERY_MS);
    expect(state.updatesAsked).toEqual(['geniro update 2.0.0 --json']);
    expect(service.list()[0]?.status).toBe('ready');
    service.stop();

    const other = world();
    other.state.there = { ...other.state.there!, protocol: 0 };
    other.state.update = { state: 'running' };
    other.service.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(other.state.updatesAsked).toEqual([
      'geniro update 2.0.0 --json --at-once',
    ]);
    expect(other.service.list()[0]?.status).toBe('updating');
    other.service.stop();
  });

  it('reaches a port of the machine while its own Geniro answers there, and ends with the reason otherwise', async () => {
    const { state, service } = world();
    service.start();
    await service.open(BOX.id);
    const refused = async (id: string): Promise<string> => {
      const [error] = await once(service.dial(id, 3000), 'error');
      return (error as Error).message;
    };

    service.dial(BOX.id, 3000).destroy();
    expect(state.dialled).toEqual([3000]);
    state.dropTunnel();
    expect(await refused(BOX.id)).toBe(`${BOX.name} does not answer.`);
    expect(await refused('gone')).toContain('not in the list');
    expect(state.dialled).toEqual([3000]);
    service.stop();
  });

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
});
