import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MACHINE_PROTOCOL } from '../../../shared/machines';
import { AnswerLostError, MachineError, NoAnswerError } from '../machine-way';
import { writeJoinLine } from './join-line';
import { type OwnServerDeps, OwnServerProvider } from './own-server.provider';
import { KeyRefusedError, OtherHostError, type SshDoor } from './ssh-way';
import { UnfinishedJoins } from './unfinished-joins';

const NOW = Date.parse('2026-12-29T10:00:00Z');
const SIGN_INS = {
  left: [],
  unconfirmed: [],
  unreturned: [],
  othersRemain: false,
  problem: null,
};
const HOST_KEY = 'H'.repeat(43);
const lineTo = (host: string, port = 22) =>
  writeJoinLine({
    user: 'geniro',
    host,
    port,
    hostKey: HOST_KEY,
    secret: 'S'.repeat(43),
    expiresAt: new Date(NOW + 60_000),
  });

/** A server that answers at `at`, with a line of its own still open, and this Mac's Keychain. */
function world({ at = 'geniro@203.0.113.7' }: { at?: string } = {}) {
  const state = {
    open: true,
    /** Keys in the Keychain, and those the server lets in. */
    kept: new Set<string>(),
    letIn: new Set<string>(),
    otherHosts: new Set<string>(),
    asked: [] as { address: string; by: string; command: string }[],
    /** The next answer to a key handed in is lost: after the server took it, or before. */
    loses: null as 'answer' | 'key' | null,
    keychainRefuses: false,
    /** How many asks after that one find the server silent. */
    silentFor: 0,
    /** A word of the command that fails. */
    fails: null as string | null,
    status: {} as Record<string, unknown>,
    /** What the server answers a removal with. */
    removed: JSON.stringify({ was: true, signIns: SIGN_INS }),
    known: [] as { host: string; port: number }[],
    now: NOW,
    made: 0,
  };
  const run = (door: SshDoor, command: string, input: string): string => {
    const { address, access } = door;
    state.asked.push({ address, by: access.by, command });
    if (state.loses === null && state.silentFor > 0) {
      state.silentFor -= 1;
      throw new NoAnswerError(`Nothing answers at ${address}.`);
    }
    if (state.otherHosts.has(address)) {
      throw new OtherHostError('another key');
    }
    if (address !== at) {
      throw new NoAnswerError(`Nothing answers at ${address}.`);
    }
    if (
      (access.by === 'line' && !state.open) ||
      (access.by === 'geniro-key' && !state.letIn.has(access.keyId))
    ) {
      throw new KeyRefusedError('Permission denied');
    }
    if (state.fails !== null && command.includes(state.fails)) {
      throw new MachineError(`${state.fails} failed`);
    }
    if (command === 'geniro accept') {
      const { publicKey } = JSON.parse(input) as { publicKey: string };
      const { loses } = state;
      state.loses = null;
      if (loses !== 'key') {
        state.open = false;
        state.letIn.add(publicKey.split(' ')[1]!);
      }
      if (loses !== null) {
        throw new AnswerLostError('the connection broke');
      }
      return '{"accepted":true}';
    }
    if (command.startsWith('geniro devices remove ')) {
      state.letIn.delete(command.split(' ')[3]!);
      return state.removed;
    }
    return JSON.stringify({
      identity: {
        geniroId: 'geniro-box',
        protocol: MACHINE_PROTOCOL,
        version: '1.0.0',
      },
      port: 47_617,
      hostName: 'dev-server.local',
      proxyHosts: [],
      problem: null,
      ...state.status,
    });
  };
  const deps: OwnServerDeps = {
    way: (door) => ({
      accessId: null,
      asks: (problem, command) => new MachineError(problem, command),
      terminal: () => Promise.reject(new Error('nobody opens a terminal here')),
      run: async (command, { signal, input = '' }) => {
        signal.throwIfAborted();
        return run(door, command, input);
      },
      tunnel: () => Promise.reject(new Error('no tunnel here')),
    }),
    keyring: {
      create: async () => {
        state.made += 1;
        const id = String(state.made).padStart(16, '0');
        state.kept.add(id);
        return { id, publicKey: `ssh-ed25519 ${id}` };
      },
      hold: async () => ({ socket: '/agent', end: () => undefined }),
      delete: async (id) => {
        if (state.keychainRefuses) {
          throw new Error('the Keychain said no');
        }
        state.kept.delete(id);
      },
    },
    knownAddresses: async () => state.known,
    resolvedAddress: async (address) => ({
      host: address.split('@').at(-1)!,
      port: 22,
    }),
    deviceLabel: 'Geniro on Ann',
    unfinished: new UnfinishedJoins(
      join(mkdtempSync(join(tmpdir(), 'geniro-joins-')), 'joins.json'),
    ),
    now: () => state.now,
    pause: async () => undefined,
  };
  const provider = new OwnServerProvider(deps);
  const work = { signal: new AbortController().signal };
  return {
    state,
    provider,
    unfinished: deps.unfinished,
    /** The app was closed and started. */
    restarted: () => new OwnServerProvider(deps),
    work,
    add: (line: string, address: string | null = null) =>
      provider.add({ line, address }, work),
  };
}

type State = ReturnType<typeof world>['state'];

describe('OwnServerProvider', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('hands in a key of its own by the line, and finds the server by its own name', async () => {
    const { state, add } = world();
    await expect(add(lineTo('203.0.113.7'))).resolves.toEqual({
      kind: 'own-server',
      name: 'dev-server',
      address: 'geniro@203.0.113.7',
      access: {
        by: 'geniro-key',
        keyId: '0000000000000001',
        hostKey: HOST_KEY,
      },
      geniroId: 'geniro-box',
    });
    expect(state.asked.map(({ by, command }) => [by, command])).toEqual([
      ['line', 'geniro accept'],
      ['geniro-key', 'geniro status --json'],
    ]);
    expect([...state.kept]).toEqual([...state.letIn]);
  });

  it('refuses a used line, an expired one and another server each in its own words, and keeps no key', async () => {
    const { state, add } = world();
    state.open = false;
    await expect(add(lineTo('203.0.113.7'))).rejects.toMatchObject({
      message: 'This line is not valid any more. Make a new one.',
      fix: 'geniro connect',
    });
    state.now = NOW + 16 * 60_000;
    await expect(add(lineTo('203.0.113.7'))).rejects.toMatchObject({
      message: expect.stringContaining('expired'),
      fix: 'geniro connect',
    });
    state.otherHosts.add('geniro@203.0.113.7');
    await expect(add(lineTo('203.0.113.7'))).rejects.toThrow(
      'Another computer answers at 203.0.113.7, so nothing was sent.',
    );
    expect(state.kept.size).toBe(0);
    expect(state.letIn.size).toBe(0);
  });

  it('goes by the address this Mac met the server at, and asks for one when none leads there', async () => {
    const { state, add } = world({ at: 'geniro@box.example.net:2222' });
    await expect(add(lineTo('10.0.0.4'))).rejects.toThrow('How do you reach');
    expect(state.kept.size).toBe(0);

    state.known = [{ host: 'box.example.net', port: 2222 }];
    await expect(add(lineTo('10.0.0.4'))).resolves.toMatchObject({
      address: 'geniro@box.example.net:2222',
    });
  });

  it('takes the same line by the address the user names', async () => {
    const { add } = world({ at: 'geniro@box.example.net' });
    await expect(add(lineTo('10.0.0.4'))).rejects.toThrow('10.0.0.4');
    await expect(
      add(lineTo('10.0.0.4'), 'ann@box.example.net'),
    ).resolves.toMatchObject({ address: 'geniro@box.example.net' });
  });

  it.each(['accept', 'status'])(
    'leaves nothing on either side when %s fails, and takes the next line',
    async (step) => {
      const { state, add } = world();
      state.fails = step;
      await expect(add(lineTo('203.0.113.7'))).rejects.toThrow('failed');
      expect(state.kept.size).toBe(0);
      expect(state.letIn.size).toBe(0);

      state.fails = null;
      state.open = true;
      await expect(add(lineTo('203.0.113.7'))).resolves.toBeTruthy();
    },
  );

  it('adds a server that took the key though its answer was lost, at once or by the same line pasted again', async () => {
    const { state, add } = world();
    state.loses = 'answer';
    await expect(add(lineTo('203.0.113.7'))).resolves.toMatchObject({
      geniroId: 'geniro-box',
    });
    expect([...state.kept]).toEqual([...state.letIn]);

    const later = world();
    later.state.loses = 'answer';
    later.state.silentFor = 3;
    await expect(later.add(lineTo('203.0.113.7'))).rejects.toThrow(
      'Paste the same line again',
    );
    expect(later.state.kept.size).toBe(1);
    await expect(later.add(lineTo('203.0.113.7'))).resolves.toBeTruthy();
    expect([...later.state.kept]).toEqual([...later.state.letIn]);
    expect(later.state.made).toBe(1);
  });

  it('goes on with the same key after a restart, by the same line', async () => {
    const { state, add, restarted, work } = world();
    state.loses = 'answer';
    state.silentFor = 3;
    const line = lineTo('203.0.113.7');
    await expect(add(line)).rejects.toThrow('Paste the same line again');

    const provider = restarted();
    provider.resume([]);
    const found = await provider.add({ line, address: null }, work);
    expect([...state.kept]).toEqual([...state.letIn]);
    expect(state.made).toBe(1);

    provider.kept(found);
    state.now += 60 * 60_000;
    restarted().resume([{ id: 'm-1', ...found }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.letIn.size).toBe(1);
  });

  it('takes a key back on both sides that no machine came of, once the server answers', async () => {
    const { state, add, restarted, unfinished } = world();
    state.loses = 'answer';
    state.silentFor = 3;
    await expect(add(lineTo('203.0.113.7'))).rejects.toThrow();
    state.now += 60 * 60_000;

    state.silentFor = 1;
    restarted().resume([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.kept.size).toBe(1);

    restarted().resume([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.kept.size).toBe(0);
    expect(state.letIn.size).toBe(0);
    expect(unfinished.all()).toEqual([]);
  });

  it('keeps no key where the connection broke before the server took it, and the line still works', async () => {
    const { state, add } = world();
    state.loses = 'key';
    await expect(add(lineTo('203.0.113.7'))).rejects.toThrow('Try again');
    expect(state.kept.size).toBe(0);
    await expect(add(lineTo('203.0.113.7'))).resolves.toBeTruthy();
    expect(state.letIn.size).toBe(1);
  });

  it.each([
    ['no protocol', { identity: { geniroId: 'geniro-box', version: '1' } }],
    ['a port that is not one', { port: '22 -o ProxyCommand=x' }],
  ])('refuses an answer with %s, in words', async (_what, status) => {
    const { state, add } = world({ at: 'you@box' });
    state.status = status;
    await expect(add('you@box')).rejects.toThrow('does not understand');
  });

  it('takes an SSH address by the user’s own keys, and makes none', async () => {
    const { state, add } = world({ at: 'you@box' });
    await expect(add(' you@box ')).resolves.toMatchObject({
      address: 'you@box',
      access: { by: 'user-ssh' },
    });
    expect(state.made).toBe(0);
    await expect(add('-oProxyCommand=x')).rejects.toThrow('neither a line');
    await expect(add(lineTo('203.0.113.7').slice(0, 60))).rejects.toThrow(
      'A part of the line is missing',
    );
  });

  it('takes its key back on both sides, twice as well as once', async () => {
    const { state, provider, work, add } = world();
    const machine = { id: 'm-1', ...(await add(lineTo('203.0.113.7'))) };
    provider.kept(machine);
    const nothing = { command: null, keyKept: false, signIns: SIGN_INS };
    await expect(provider.remove(machine, work)).resolves.toEqual(nothing);
    // Shut out already, so the server is not heard about the sign-ins.
    await expect(provider.remove(machine, work)).resolves.toEqual({
      ...nothing,
      signIns: null,
    });
    expect(state.kept.size).toBe(0);
    expect(state.letIn.size).toBe(0);
  });

  it.each([
    ['is silent', (state: State) => (state.silentFor = 1)],
    ['refuses the command', (state: State) => (state.fails = 'devices')],
  ])(
    'names the command that shuts this Mac out where the server %s',
    async (_what, breaks) => {
      const { state, provider, work, add } = world();
      const machine = { id: 'm-1', ...(await add(lineTo('203.0.113.7'))) };
      provider.kept(machine);
      breaks(state);
      await expect(provider.remove(machine, work)).resolves.toEqual({
        command: 'geniro devices remove 0000000000000001',
        keyKept: false,
        signIns: null,
      });
      expect(state.kept.size).toBe(0);
      expect(state.letIn.size).toBe(1);
    },
  );

  it('ends the session of a Mac that comes by the user’s own SSH', async () => {
    const { state, provider, work, add } = world({ at: 'you@box' });
    const machine = { id: 'm-1', ...(await add('you@box')) };
    await provider.remove(machine, work);
    expect(state.asked.at(-1)).toMatchObject({
      by: 'user-ssh',
      command: 'geniro devices remove m-1 --json',
    });
    state.removed = 'Shut out: Geniro on Ann';
    await expect(provider.remove(machine, work)).resolves.toEqual({
      command: null,
      keyKept: false,
      signIns: null,
    });
    state.fails = 'devices';
    await expect(provider.remove(machine, work)).resolves.toEqual({
      command: 'geniro devices remove m-1',
      keyKept: false,
      signIns: null,
    });
  });

  it('says when the Keychain keeps the key', async () => {
    const { state, provider, work, add } = world();
    const machine = { id: 'm-1', ...(await add(lineTo('203.0.113.7'))) };
    provider.kept(machine);
    state.keychainRefuses = true;
    await expect(provider.remove(machine, work)).resolves.toEqual({
      command: null,
      keyKept: true,
      signIns: SIGN_INS,
    });
  });

  it('gives a name one clean line, whatever the server calls itself', async () => {
    const { state, add } = world({ at: 'you@box' });
    state.status = { hostName: '\u202Eevil\n<b>name</b>' };
    await expect(add('you@box')).resolves.toMatchObject({
      name: 'evilbnameb',
    });
    state.status = { hostName: '\n' };
    await expect(add('you@box')).resolves.toMatchObject({ name: 'box' });
  });
});
