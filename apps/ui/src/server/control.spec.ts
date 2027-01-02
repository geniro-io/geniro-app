import { mkdtempSync, renameSync, rmSync, statSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  askControl,
  controlSocketPath,
  serveControl,
  type ServerControl,
  ServerNotRunningError,
} from './control';

const control: ServerControl = {
  status: () => ({
    identity: { geniroId: 'g-1', protocol: 1, version: '1.0.0' },
    port: 47617,
    hostName: 'box',
    proxyHosts: [],
    problem: null,
  }),
  code: () => ({ code: '123456', expiresAt: null }),
  launch: async ({ runId, memberId, sessionId }) => ({
    command: 'claude',
    args: [runId, String(memberId), String(sessionId)],
    cwd: '/srv',
    env: {},
    unavailableReason: null,
  }),
  updates: {
    follow: async (version, { atOnce, again }) => ({
      state: atOnce && !again ? 'running' : 'busy',
      problem: version,
    }),
    giveWay: async (id) => ({ state: id === 'the-ask' ? 'gone' : 'busy' }),
  },
  pair: (label) => ({
    geniroId: 'g-1',
    protocol: 1,
    version: '1.0.0',
    port: 47617,
    sessionToken: `for ${label}`,
  }),
  keys: {
    state: () => ({
      keys: [],
      url: 'http://127.0.0.1:47617',
      problem: null,
      commandFolder: null,
    }),
    create: async (name, right) => ({
      secret: `${right} key of ${name}`,
      state: { keys: [], url: null, problem: null, commandFolder: null },
    }),
    revoke: async () => ({
      keys: [],
      url: null,
      problem: null,
      commandFolder: null,
    }),
  },
  signIns: {
    unended: async () => [],
    dismiss: async () => undefined,
  },
  joining: {
    connect: async (session, address) => ({
      line: `${session}|${address}`,
      expiresAt: '2026-12-29T10:15:00.000Z',
    }),
    accept: () => ({ accepted: true }),
    macs: () => [],
    remove: async () => ({
      was: true,
      signIns: {
        left: [],
        unconfirmed: [],
        unreturned: [],
        othersRemain: false,
        problem: null,
      },
    }),
  },
};

const servers: Server[] = [];
const dataDirs: string[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
  for (const dir of dataDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Short: a socket path has room for about a hundred bytes. */
function dataDir(): string {
  const dir = mkdtempSync('/tmp/gs-');
  dataDirs.push(dir);
  return dir;
}

/** A socket file nobody listens on, as a SIGKILL leaves it. */
async function leaveDeadSocket(path: string): Promise<void> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(`${path}.live`, () => resolve());
  });
  renameSync(`${path}.live`, path);
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
}

describe('the control socket', () => {
  it('hands out a session, and only to the user the service runs as', async () => {
    const path = controlSocketPath(dataDir());
    servers.push(await serveControl(path, control));

    expect(statSync(path).mode & 0o777).toBe(0o600);
    await expect(
      askControl(path, 'POST', `/pair?label=${encodeURIComponent('Mac & co')}`),
    ).resolves.toMatchObject({ sessionToken: 'for Mac & co', port: 47617 });
  });

  it('passes on where whoever asks for a line came in, and the address they name', async () => {
    const path = controlSocketPath(dataDir());
    servers.push(await serveControl(path, control));
    const asked = new URLSearchParams({
      session: '203.0.113.9 50000 10.0.0.4 22',
      address: '[2001:db8::7]:2222',
    });
    await expect(
      askControl(path, 'POST', `/connect?${asked}`),
    ).resolves.toMatchObject({
      line: '203.0.113.9 50000 10.0.0.4 22|[2001:db8::7]:2222',
    });
  });

  it('names the app that carries on one conversation of a chat', async () => {
    const path = controlSocketPath(dataDir());
    servers.push(await serveControl(path, control));
    await expect(
      askControl(path, 'GET', '/launch?run=r-1&session=s-1'),
    ).resolves.toMatchObject({ args: ['r-1', 'null', 's-1'] });
  });

  it('passes on which version the Mac runs, and whether it can wait', async () => {
    const path = controlSocketPath(dataDir());
    servers.push(await serveControl(path, control));
    await expect(
      askControl(path, 'POST', '/update?version=2.0.0&at-once='),
    ).resolves.toEqual({ state: 'running', problem: '2.0.0' });
    await expect(
      askControl(path, 'POST', '/update?version=2.0.0'),
    ).resolves.toEqual({ state: 'busy', problem: '2.0.0' });
  });

  it('passes on which ask the installer makes way for', async () => {
    const path = controlSocketPath(dataDir());
    servers.push(await serveControl(path, control));
    await expect(
      askControl(path, 'POST', '/give-way?id=the-ask'),
    ).resolves.toEqual({ state: 'gone' });
    await expect(askControl(path, 'POST', '/give-way')).resolves.toEqual({
      state: 'busy',
    });
  });

  it('makes a key with a name and a right, and nothing with anything else', async () => {
    const path = controlSocketPath(dataDir());
    servers.push(await serveControl(path, control));
    const make = (name: string, right: string) =>
      askControl(
        path,
        'POST',
        `/keys?name=${encodeURIComponent(name)}&right=${right}`,
      );

    await expect(make('CI & co', 'read')).resolves.toMatchObject({
      secret: 'read key of CI & co',
    });
    await expect(make('CI', 'everything')).rejects.toThrow();
    await expect(make('', 'read')).rejects.toThrow();
  });

  it('says the service is not running, and passes on why it cannot answer', async () => {
    const path = controlSocketPath(dataDir());
    await expect(askControl(path, 'GET', '/status')).rejects.toBeInstanceOf(
      ServerNotRunningError,
    );

    servers.push(
      await serveControl(path, {
        ...control,
        pair: () => {
          throw new Error('Geniro is starting.');
        },
      }),
    );
    await expect(askControl(path, 'POST', '/pair')).rejects.toThrow(
      'Geniro is starting.',
    );
  });

  it('takes the place of a socket a killed service left', async () => {
    const path = controlSocketPath(dataDir());
    await leaveDeadSocket(path);
    servers.push(await serveControl(path, control));

    await expect(askControl(path, 'GET', '/status')).resolves.toBeTruthy();
  });

  it('refuses a data folder whose socket path the kernel would cut', async () => {
    await expect(
      serveControl(join('/tmp', 'x'.repeat(120), 'control.sock'), control),
    ).rejects.toThrow('too long');
  });
});
