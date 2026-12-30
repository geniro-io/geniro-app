import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { type AddressInfo, connect, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MachineError } from '../../main/machines/machine-way';
import { readJoinLine } from '../../main/machines/own-server/join-line';
import { ed25519Line } from '../../main/machines/own-server/ssh-entry';
import type { SshDoor } from '../../main/machines/own-server/ssh-way';
import type { SignedInOwner } from '../../main/remote/remote-access';
import { AuthorizedKeys } from './authorized-keys';
import { Joining } from './joining';
import { keyIdOf } from './key-id';

const HOST_KEY = 'H'.repeat(43);
const CAME_IN = '198.51.100.9 50000 10.0.0.4 2222';
const MACS_KEY = ed25519Line('M'.repeat(43));

let home: string;
let file: string;
let geniro: Server;
let joining: Joining;
let lines: string[][];
let refuses: 'nothing' | 'keys' | 'tunnels' | 'utc';
let tried: string[];
let signedOut: string[];
let erased: number;
let eraseFails: boolean;
let sharedErased: (string | null)[];
let erasing: Promise<void> | null;
let sharedBeing: Promise<void> | null;
let owners: SignedInOwner[];

const allowed = () => {
  try {
    return readFileSync(file, 'utf8').trimEnd().split('\n').filter(Boolean);
  } catch {
    return [];
  }
};

/** An sshd that lets in by what the file says at that moment, as the real one does. */
const way = ({ address }: SshDoor) => {
  tried.push(address);
  lines.push(allowed());
  const line = allowed().at(-1) ?? '';
  const refuse = (): never => {
    throw new MachineError('Permission denied (publickey).');
  };
  return {
    accessId: null,
    asks: (problem: string) => new MachineError(problem),
    terminal: () => Promise.reject(new Error('nobody opens a terminal here')),
    run: async (_command: string, { input = '' }: { input?: string }) => {
      const [, lineId] = /command="\/geniro accept ([\w-]+)"/.exec(line) ?? [];
      if (
        refuses === 'keys' ||
        lineId === undefined ||
        (refuses === 'utc' && /expiry-time="\d+Z"/.test(line))
      ) {
        return refuse();
      }
      return JSON.stringify(joining.accept(lineId, input));
    },
    tunnel: async (port: number) => {
      if (!line.includes(`permitopen="127.0.0.1:${port}"`)) {
        return refuse();
      }
      const to = refuses === 'tunnels' ? 1 : port;
      return {
        isOpen: () => true,
        connect: () => connect(to, '127.0.0.1'),
        dial: () => {
          throw new Error('no other port is asked for here');
        },
        close: () => undefined,
      };
    },
  };
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date('2026-12-29T10:00:00Z'));
  home = mkdtempSync(join(tmpdir(), 'geniro-joining-'));
  file = join(home, 'authorized_keys');
  lines = [];
  tried = [];
  signedOut = [];
  erased = 0;
  eraseFails = false;
  sharedErased = [];
  erasing = null;
  sharedBeing = null;
  owners = [];
  refuses = 'nothing';
  const identity = JSON.stringify({
    geniroId: 'g-1',
    protocol: 1,
    version: '1.0.0',
  });
  geniro = createServer((socket) => {
    socket.on('error', () => undefined);
    socket.once('data', () =>
      socket.end(
        `HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: ${identity.length}\r\n\r\n${identity}`,
      ),
    );
  });
  await new Promise<void>((resolve) => {
    geniro.listen(0, '127.0.0.1', resolve);
  });
  joining = new Joining({
    keys: new AuthorizedKeys(file),
    sshd: { hostKeyAt: async () => HOST_KEY, way },
    port: (geniro.address() as AddressInfo).port,
    acceptCommand: (lineId) => `/geniro accept ${lineId}`,
    requireReady: () => undefined,
    signOut: (id) => {
      signedOut.push(id);
      owners = owners.filter(({ accessId }) => accessId !== id);
    },
    nobodyLeft: async () => {
      if (eraseFails) {
        throw new Error('Geniro is starting.');
      }
      erased += 1;
      await erasing;
      return { left: ['GitHub'], unconfirmed: ['Codex'] };
    },
    eraseShared: async (id) => {
      if (eraseFails) {
        throw new Error('Geniro is starting.');
      }
      sharedErased.push(id);
      await sharedBeing;
      return { left: [], unreturned: ['2 notes'] };
    },
    signedIn: () => owners,
  });
});
afterEach(async () => {
  joining.stop();
  vi.useRealTimers();
  await new Promise<void>((resolve) => {
    geniro.close(() => resolve());
  });
  rmSync(home, { recursive: true, force: true });
});

/** What the key of the line that stands open now runs its command with. */
const openLine = (): string =>
  /accept ([\w-]+)"/.exec(allowed().join('\n'))?.[1] ?? 'none';
const handIn = (label = 'Geniro on Ann', lineId = openLine()) =>
  joining.accept(lineId, JSON.stringify({ publicKey: MACS_KEY, label }));

describe('a line of this server', () => {
  it('names the way the owner came in, is tried before it is given out, and lets one Mac in', async () => {
    const { line, expiresAt } = await joining.connect(CAME_IN, '');
    expect(readJoinLine(line)).toMatchObject({
      host: '10.0.0.4',
      port: 2222,
      hostKey: HOST_KEY,
      expiresAt: new Date('2026-12-29T10:15:00Z'),
    });
    expect(expiresAt).toBe('2026-12-29T10:15:00.000Z');
    expect(tried).toHaveLength(2);
    expect(allowed()).toEqual([expect.stringContaining('geniro-once')]);

    expect(handIn()).toEqual({ accepted: true });
    expect(joining.macs()).toEqual([
      { keyId: keyIdOf(MACS_KEY), label: 'Geniro on Ann', lastSeenAt: null },
    ]);
    expect(allowed()).toHaveLength(1);
    expect(() => handIn('Someone else')).toThrow('not valid');
    expect(joining.macs()).toHaveLength(1);
  });

  it('works for fifteen minutes, by this server’s own clock too, and gives way to the next one', async () => {
    await joining.connect(CAME_IN, '');
    vi.setSystemTime(new Date('2026-12-29T10:15:00Z'));
    expect(() => handIn()).toThrow('not valid');
    await joining.connect(CAME_IN, '');
    await joining.connect(CAME_IN, '');
    expect(allowed()).toHaveLength(1);
    vi.advanceTimersByTime(15 * 60_000);
    expect(allowed()).toEqual([]);
  });

  it('lets nobody in who came by the line before, and stays good for its own Mac', async () => {
    await joining.connect(CAME_IN, '');
    const leaked = openLine();
    await joining.connect(CAME_IN, '');
    expect(() => handIn('Someone else', leaked)).toThrow('not valid');
    expect(joining.macs()).toEqual([]);
    expect(handIn()).toEqual({ accepted: true });
  });

  it('is made one at a time, so that nobody is given one that is dead already', async () => {
    const first = joining.connect(CAME_IN, '');
    await expect(joining.connect(CAME_IN, '')).rejects.toThrow('being made');
    await first;
    expect(handIn()).toEqual({ accepted: true });
  });

  it('ends for sshd, for the Mac and for this service at one moment', async () => {
    vi.setSystemTime(new Date('2026-12-29T10:00:00.700Z'));
    const { line } = await joining.connect(CAME_IN, '');
    expect(readJoinLine(line)!.expiresAt).toEqual(
      new Date('2026-12-29T10:15:00Z'),
    );
    expect(allowed()[0]).toContain('expiry-time="20261229101500Z"');
    vi.setSystemTime(new Date('2026-12-29T10:15:00Z'));
    expect(() => handIn()).toThrow('not valid');
  });

  it('names the address it is told to, and tries the way in at its own', async () => {
    const { line } = await joining.connect(CAME_IN, '[2001:db8::7]:2022');
    expect(readJoinLine(line)).toMatchObject({
      host: '2001:db8::7',
      port: 2022,
    });
    expect(tried[0]).toMatch(/@10\.0\.0\.4:2222$/);
    await expect(joining.connect(CAME_IN, 'ann@box')).rejects.toThrow(
      'not an address',
    );
  });

  it.each(['keys', 'tunnels'] as const)(
    'is not given out where the SSH server refuses %s, and leaves nothing there',
    async (what) => {
      refuses = what;
      await expect(joining.connect(CAME_IN, '')).rejects.toThrow(
        'so no line was made',
      );
      expect(allowed()).toEqual([]);
      expect(() => handIn()).toThrow();
    },
  );

  it('is told in the server’s own time to an sshd that does not read UTC', async () => {
    refuses = 'utc';
    await joining.connect(CAME_IN, '');
    expect(allowed()[0]).toMatch(/expiry-time="\d{14}"/);
  });

  it('is closed by a start of the service', async () => {
    await joining.connect(CAME_IN, '');
    joining.start();
    expect(allowed()).toEqual([]);
  });

  it('takes nothing but an ed25519 key and a name', async () => {
    await joining.connect(CAME_IN, '');
    for (const given of [
      { publicKey: `${MACS_KEY}\nssh-rsa AAAA`, label: 'x' },
      { publicKey: `command="x" ${MACS_KEY}`, label: 'x' },
      { publicKey: MACS_KEY },
    ]) {
      expect(() => joining.accept(openLine(), JSON.stringify(given))).toThrow();
    }
    expect(joining.macs()).toEqual([]);
    expect(handIn('two\nlines')).toEqual({ accepted: true });
    expect(joining.macs()[0]?.label).toBe('two lines');
  });

  it('shuts a Mac out with its sessions, and the last one with the sign-ins it gave', async () => {
    await joining.connect(CAME_IN, '');
    handIn();
    await joining.connect(CAME_IN, '');
    const other = ed25519Line('N'.repeat(43));
    joining.accept(
      openLine(),
      JSON.stringify({ publicKey: other, label: 'Work Mac' }),
    );
    const keyId = keyIdOf(MACS_KEY);
    await expect(joining.remove(keyId)).resolves.toMatchObject({ was: true });
    expect(signedOut).toEqual([keyId]);
    expect(erased).toBe(0);
    expect(sharedErased).toEqual([keyId]);
    await joining.remove(keyIdOf(other));
    expect(erased).toBe(1);
    expect(sharedErased).toEqual([keyId, null]);
    expect(allowed()).toEqual([]);
  });

  it('says what became of the sign-ins, and tries again for a Mac that is out already', async () => {
    await joining.connect(CAME_IN, '');
    handIn();
    const keyId = keyIdOf(MACS_KEY);
    eraseFails = true;
    await expect(joining.remove(keyId)).resolves.toEqual({
      was: true,
      signIns: {
        left: ['its memory, skills and MCP keys'],
        unconfirmed: [],
        unreturned: [],
        othersRemain: false,
        problem: 'Geniro is starting.',
      },
    });
    expect(allowed()).toEqual([]);
    eraseFails = false;
    await expect(joining.remove(keyId)).resolves.toEqual({
      was: false,
      signIns: {
        left: ['GitHub'],
        unconfirmed: ['Codex'],
        unreturned: ['2 notes'],
        othersRemain: false,
        problem: null,
      },
    });
    expect(allowed()).toEqual([]);
  });

  const lettingIn = async (key: string, label: string): Promise<string> => {
    await joining.connect(CAME_IN, '');
    joining.accept(openLine(), JSON.stringify({ publicKey: key, label }));
    return keyIdOf(key);
  };
  const OTHER_KEY = ed25519Line('N'.repeat(43));
  const OWN_SSH = '3f0f6c1e-8a0f-4c37-9a61-0d5f6c2b7a11';

  it.each(['a key of its own', 'the user’s own SSH'])(
    'keeps the sign-ins while another Mac is let in by %s',
    async (how) => {
      const gone = await lettingIn(MACS_KEY, 'Geniro on Ann');
      if (how === 'a key of its own') {
        await lettingIn(OTHER_KEY, 'Work Mac');
      } else {
        owners = [
          {
            accessId: OWN_SSH,
            label: 'Work Mac',
            lastSeenAt: '2026-12-29T09:00:00.000Z',
          },
        ];
      }
      await expect(joining.remove(gone)).resolves.toMatchObject({
        was: true,
        signIns: { othersRemain: true },
      });
      expect(erased).toBe(0);
      expect(joining.macs()).toHaveLength(1);
    },
  );

  it('erases nothing for a Mac it does not know while one is let in, however often asked', async () => {
    const standing = await lettingIn(MACS_KEY, 'Geniro on Ann');
    for (const unknown of ['0000000000000000', '0000000000000000']) {
      await expect(joining.remove(unknown)).resolves.toMatchObject({
        was: false,
        signIns: { left: [], unconfirmed: [], othersRemain: true },
      });
    }
    expect(erased).toBe(0);
    expect(joining.macs().map(({ keyId }) => keyId)).toEqual([standing]);
  });

  it('does not erase at a repeat what a Mac that joined meanwhile now works with', async () => {
    const gone = await lettingIn(MACS_KEY, 'Geniro on Ann');
    eraseFails = true;
    await joining.remove(gone);
    eraseFails = false;
    await lettingIn(OTHER_KEY, 'Work Mac');
    await expect(joining.remove(gone)).resolves.toMatchObject({
      signIns: { othersRemain: true, problem: null },
    });
    expect(erased).toBe(0);
  });

  it('leaves the sign-ins to a Mac let in while what the last one shared is erased', async () => {
    const gone = await lettingIn(MACS_KEY, 'Geniro on Ann');
    let release = (): void => undefined;
    sharedBeing = new Promise<void>((resolve) => {
      release = resolve;
    });
    const removed = joining.remove(gone);
    await vi.waitFor(() => expect(sharedErased).toEqual([null]));
    await lettingIn(OTHER_KEY, 'Work Mac');
    release();
    await expect(removed).resolves.toMatchObject({
      signIns: { othersRemain: true, unreturned: ['2 notes'] },
    });
    expect(erased).toBe(0);
  });

  it('judges who is left only when its turn comes, behind an erase under way', async () => {
    const gone = await lettingIn(MACS_KEY, 'Geniro on Ann');
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    erasing = held;
    const first = joining.remove(gone);
    const again = joining.remove(gone);
    await vi.waitFor(() => expect(erased).toBe(1));
    await lettingIn(OTHER_KEY, 'Work Mac');
    release();
    await first;
    await expect(again).resolves.toMatchObject({
      signIns: { othersRemain: true },
    });
    expect(erased).toBe(1);
  });

  it('ties a session to the key its connection came in by, whatever the Mac calls itself', async () => {
    await joining.connect(CAME_IN, '');
    handIn();
    const key = keyIdOf(MACS_KEY);
    const named = '3f0f6c1e-8a0f-4c37-9a61-0d5f6c2b7a11';
    expect(joining.accessOf({ key, named })).toBe(key);
    await joining.remove(key);
    expect(() => joining.accessOf({ key, named })).toThrow('no more');
    expect(joining.accessOf({ key: null, named })).toBe(named);
    for (const nameless of [null, key]) {
      expect(() => joining.accessOf({ key: null, named: nameless })).toThrow(
        'too old',
      );
    }
  });

  it('lists a Mac that comes by the user’s own SSH, and shuts it out by its session', async () => {
    const accessId = '3f0f6c1e-8a0f-4c37-9a61-0d5f6c2b7a11';
    const mac = {
      label: 'Geniro on Ann',
      lastSeenAt: '2026-12-29T09:00:00.000Z',
    };
    owners = [{ accessId, ...mac }];
    expect(joining.macs()).toEqual([{ keyId: accessId, ...mac }]);
    await expect(joining.remove(accessId)).resolves.toMatchObject({
      was: true,
    });
    expect(joining.macs()).toEqual([]);
    expect(erased).toBe(1);
  });
});
