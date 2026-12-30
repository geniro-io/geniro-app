import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IPC } from '../../shared/contracts';
import {
  REMOTE_CSRF_HEADER,
  type RemoteBridgeResponse,
} from '../../shared/remote';
import { runGit } from '../__tests__/git-changes-repo';
import type { DaemonSupervisor } from '../daemon-supervisor';

const userData = vi.hoisted(() => ({ path: '' }));
vi.mock('electron', () => ({
  app: { getPath: () => userData.path, getSystemLocale: () => 'en-US' },
  dialog: {},
  ipcMain: { handle: () => undefined },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
}));

import { registerIpc } from '../ipc';
import { DeviceRegistry } from './device-registry';
import { Pairing } from './pairing';
import { RemoteEvents } from './remote-events';
import { createRemoteRoutes } from './remote-routes';

let project = '';
let foreign = '';
let daemon: Server;
let threads: string[];
let down: boolean;
let read: (folder: string) => Promise<RemoteBridgeResponse>;

function repository(name: string): string {
  const dir = mkdtempSync(join(userData.path, `${name}-`));
  runGit(dir, ['init', '-q']);
  runGit(dir, ['remote', 'add', 'origin', `git@github.com:acme/${name}.git`]);
  return dir;
}

beforeEach(async () => {
  userData.path = mkdtempSync(join(tmpdir(), 'geniro-bridge-'));
  project = repository('storefront');
  foreign = repository('secret');
  threads = [];
  down = false;
  daemon = createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '', 'http://daemon');
    res.writeHead(down ? 503 : 200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify(
        pathname === '/v1/projects'
          ? [{ folder: project }]
          : pathname === '/v1/chats'
            ? threads.map((cwd) => ({
                id: 'run-1',
                cwd,
                createdAt: '2020-01-01T00:00:00.000Z',
              }))
            : [],
      ),
    );
  });
  await new Promise<void>((resolve) => {
    daemon.listen(0, '127.0.0.1', resolve);
  });
  const { port } = daemon.address() as AddressInfo;
  const supervisor = {
    getHandle: () => ({ host: '127.0.0.1', port, token: 'token' }),
  } as unknown as DaemonSupervisor;
  const pairing = new Pairing();
  const deviceRegistry = new DeviceRegistry({
    filePath: join(userData.path, 'remote-devices.json'),
  });
  const routes = createRemoteRoutes({
    pairing,
    deviceRegistry,
    ipcRegistry: registerIpc(supervisor, {} as never, {} as never, {} as never),
    events: new RemoteEvents(),
    twelveHourClock: () => false,
    disconnectDevice: () => undefined,
  });
  const address = { host: '192.168.1.20', home: true };
  const request = {
    headers: { [REMOTE_CSRF_HEADER]: '1' },
    signedIn: null,
    address,
    remoteAddress: '192.168.1.50',
    userAgent: 'iPhone Safari',
  };
  const paired = routes.pair({
    ...request,
    body: { code: pairing.currentCode() },
  });
  const token = /geniro_remote=([^;]+)/.exec(paired.setCookie ?? '')![1]!;
  read = async (folder) =>
    (
      await routes.bridge({
        ...request,
        signedIn: { device: deviceRegistry.signedIn(token, address)!, token },
        body: { channel: IPC.readProjectCode, args: [folder] },
      })
    ).body as RemoteBridgeResponse;
});

afterEach(() => {
  daemon.close();
});

const code = (name: string) => ({
  value: expect.objectContaining({ repository: `acme/${name}` }),
});

describe('where a folder’s code lives, asked from a paired phone', () => {
  it('is told for the folder of a project, of a thread and of a recent choice', async () => {
    expect(await read(project)).toEqual(code('storefront'));
    threads = [foreign];
    expect(await read(foreign)).toEqual(code('secret'));
    threads = [];
    writeFileSync(
      join(userData.path, 'settings.json'),
      JSON.stringify({ recentFolders: [foreign] }),
    );
    expect(await read(foreign)).toEqual(code('secret'));
  });

  it('is refused for any other folder, however it is written, and while the daemon cannot say', async () => {
    const answers = [
      await read(foreign),
      await read(`${project}/../${basename(foreign)}`),
    ];
    expect(answers).toEqual([
      { refusal: expect.anything() },
      { refusal: expect.anything() },
    ]);
    down = true;
    answers.push(await read(foreign));
    expect(answers[2]).toHaveProperty('error');
    expect(JSON.stringify(answers)).not.toContain('acme/');
  });
});
