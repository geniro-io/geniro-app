import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import type { IncomingHttpHeaders, Server } from 'node:http';
import { createServer, request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../../shared/contracts';
import { MACHINE_ROUTE_IDENTITY } from '../../shared/machines';
import {
  REMOTE_CSRF_HEADER,
  REMOTE_ROUTE_BRIDGE,
  REMOTE_ROUTE_PAIR,
  REMOTE_ROUTE_PAIR_DEVICE,
  REMOTE_SESSION_COOKIE,
  type RemotePairedState,
} from '../../shared/remote';
import {
  ALLOW_REMOTELY,
  allowRemotelyExceptFields,
  allowRemotelyRedacted,
  denyGuests,
  denyRemotely,
  IpcRegistry,
} from '../ipc-registry';
import { openRelay } from '../machines/machine-relay';
import type { Tunnel } from '../machines/machine-way';
import { DeviceRegistry } from './device-registry';
import { RemoteGateway, type ServerGateway } from './gateway';
import { Pairing } from './pairing';
import { isGuestAsking } from './remote-caller';

interface Answer {
  status: number;
  body: string;
}

function ask(
  port: number,
  path: string,
  {
    headers = {},
    method = 'GET',
    body,
  }: { headers?: Record<string, string>; method?: string; body?: string } = {},
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path, method, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

const stops: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** A daemon that answers every request with the headers it was sent. */
async function echoDaemon(
  token = 'launch-token',
  got: string[] = [],
): Promise<DaemonHandle> {
  const server: Server = createServer((req, res) => {
    got.push(`${req.url}`);
    res.end(JSON.stringify(req.headers));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  stops.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('expected a bound port');
  }
  return {
    host: '127.0.0.1',
    port: address.port,
    token,
  } as DaemonHandle;
}

async function serverGateway(
  overrides: Partial<ServerGateway> = {},
  preferredPort = 0,
) {
  const dir = mkdtempSync(join(tmpdir(), 'geniro-server-gateway-'));
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><html><head><title>Geniro</title></head></html>',
  );
  const deviceRegistry = new DeviceRegistry({
    filePath: join(dir, 'remote-devices.json'),
  });
  const ipcRegistry = new IpcRegistry();
  const behind = { daemon: await echoDaemon() };
  const pairing = new Pairing();
  const gateway = new RemoteGateway({
    pairing,
    deviceRegistry,
    ipcRegistry,
    daemonHandle: () => behind.daemon,
    staticRoot: dir,
    preferredPort,
    server: {
      hostName: 'box',
      proxyHosts: ['geniro.example.net'],
      identity: () => ({ geniroId: 'g-1', protocol: 1, version: '1.0.0' }),
      ...overrides,
    },
  });
  await gateway.start();
  stops.push(() => gateway.stop());
  const port = gateway.port();
  if (port === null) {
    throw new Error('the gateway has no port');
  }
  return { port, deviceRegistry, ipcRegistry, behind, pairing };
}

/** The way a Mac takes to a server, without the SSH in between. */
const directTunnel = (port: number): Tunnel => ({
  isOpen: () => true,
  connect: () => connect(port, '127.0.0.1'),
  dial: () => {
    throw new Error('no other port is asked for here');
  },
  close: () => undefined,
});

const cookie = (token: string) => `${REMOTE_SESSION_COOKIE}=${token}`;

describe('a server gateway', () => {
  it('says who it is on the connection a Mac’s window then goes on using', async () => {
    const { port } = await serverGateway();
    const seen: string[] = [];
    const tunnel = directTunnel(port);
    const relay = await openRelay('a-machine', {
      tunnel: () => tunnel,
      admits: ({ geniroId }) => {
        seen.push(geniroId);
        return true;
      },
    });
    stops.push(async () => relay.close());

    expect((await ask(relay.port, '/')).status).toBe(200);
    expect(seen).toEqual(['g-1']);
  });

  it.each([
    ['a request', 'GET /v1/chats HTTP/1.1'],
    ['the live feed', 'GET /ws/ HTTP/1.1\r\nConnection: upgrade\r\nUpgrade: x'],
    ['a call of the page', `POST ${REMOTE_ROUTE_BRIDGE} HTTP/1.1`],
  ])(
    'never carries %s of a window it told of one Geniro to another that took its place',
    async (_what, asked) => {
      const { port, deviceRegistry, ipcRegistry, behind } =
        await serverGateway();
      deviceRegistry.add({ token: 't', label: 'Mac', owner: true });
      const called: string[] = [];
      ipcRegistry.register('any', denyGuests('no'), () => called.push('any'));
      const window = connect(port, '127.0.0.1');
      window.on('error', () => undefined);
      const closed = once(window, 'close');
      const ask = (line: string): boolean =>
        window.write(
          [
            line,
            'Host: 127.0.0.1',
            `Cookie: ${cookie('t')}`,
            `${REMOTE_CSRF_HEADER}: 1`,
            'Content-Length: 27',
            '',
            '{"channel":"any","args":[]}',
          ].join('\r\n'),
        );
      ask(`GET ${MACHINE_ROUTE_IDENTITY} HTTP/1.1`);
      await once(window, 'data');
      ask('GET /v1/chats HTTP/1.1');
      expect(String((await once(window, 'data'))[0])).toContain('200 OK');

      const got: string[] = [];
      behind.daemon = await echoDaemon('another-launch', got);
      ask(asked);

      await closed;
      expect(got).toEqual([]);
      expect(called).toEqual([]);
    },
  );

  it('answers a loopback name on any port, and exactly the names the user wrote down', async () => {
    const { port } = await serverGateway();
    const status = async (host: string) =>
      (await ask(port, '/', { headers: { host } })).status;

    expect(await status('127.0.0.1:48123')).toBe(200);
    expect(await status('localhost:9')).toBe(200);
    expect(await status('geniro.example.net')).toBe(200);
    expect(await status('evil.example.net')).toBe(403);
    expect(await status('geniro.example.net.evil.com')).toBe(403);
    expect(await status('192.168.1.20:47617')).toBe(403);
    expect(await status('box.local:47617')).toBe(403);
  });

  it('refuses a page of another port on the same loopback name', async () => {
    const { port, deviceRegistry } = await serverGateway();
    deviceRegistry.add({ token: 't', label: 'Mac', owner: true });
    const status = async (origin: string) =>
      (
        await ask(port, '/v1/chats', {
          headers: { host: '127.0.0.1:48123', origin, cookie: cookie('t') },
        })
      ).status;

    expect(await status('http://127.0.0.1:48123')).toBe(200);
    expect(await status('http://127.0.0.1:3000')).toBe(403);
    expect(await status('http://localhost:48123')).toBe(403);
  });

  it('fails to start on a busy port instead of moving to another', async () => {
    const taken = await echoDaemon();
    await expect(serverGateway({}, taken.port)).rejects.toMatchObject({
      code: 'EADDRINUSE',
    });
  });

  it('says which Geniro answers without a session, and that alone', async () => {
    const { port } = await serverGateway();
    const headers = { host: '127.0.0.1' };

    const identity = await ask(port, MACHINE_ROUTE_IDENTITY, { headers });
    expect(JSON.parse(identity.body)).toEqual({
      geniroId: 'g-1',
      protocol: 1,
      version: '1.0.0',
    });
    expect((await ask(port, '/v1/chats', { headers })).status).toBe(401);
  });

  it('has no identity until its daemon has said it', async () => {
    const { port } = await serverGateway({ identity: () => null });
    expect(
      (
        await ask(port, MACHINE_ROUTE_IDENTITY, {
          headers: { host: '127.0.0.1' },
        })
      ).status,
    ).toBe(503);
  });

  it('writes its own name into the page as text', async () => {
    const { port } = await serverGateway({ hostName: '"><script>x' });
    const { body } = await ask(port, '/', { headers: { host: 'localhost' } });
    expect(body).toContain('content="&quot;>&lt;script>x"');
    expect(body).not.toContain('<script>');
  });

  it('names the access of a Mac to the daemon, and no name a client gives itself', async () => {
    const { port, deviceRegistry } = await serverGateway();
    deviceRegistry.add({
      token: 'mac',
      label: 'Mac',
      owner: true,
      accessId: 'the-key-of-the-mac',
    });
    deviceRegistry.add({ token: 'phone', label: 'Phone' });
    const told = async (token: string, via?: string) => {
      const { body } = await ask(port, '/v1/chats', {
        headers: {
          host: 'localhost',
          cookie: cookie(token),
          'x-geniro-access': 'another-mac',
          ...(via === undefined ? {} : { 'x-geniro-via': via }),
        },
      });
      return (JSON.parse(body) as IncomingHttpHeaders)['x-geniro-access'];
    };

    expect(await told('mac')).toBe('the-key-of-the-mac');
    expect(await told('mac', 'remote')).toBeUndefined();
    expect(await told('phone')).toBeUndefined();
  });

  it('tells the page and the daemon a session that came over SSH from a paired phone', async () => {
    const { port, deviceRegistry } = await serverGateway();
    deviceRegistry.add({ token: 'mac', label: 'Mac', owner: true });
    deviceRegistry.add({ token: 'phone', label: 'Phone' });
    const seen = async (token: string, via = 'desktop') => {
      const headers = {
        host: 'localhost',
        cookie: cookie(token),
        'x-geniro-via': via,
      };
      return {
        daemon: JSON.parse(
          (await ask(port, '/v1/chats', { headers })).body,
        ) as IncomingHttpHeaders,
        page: (await ask(port, '/', { headers })).body,
      };
    };

    const mac = await seen('mac');
    expect(mac.daemon['x-geniro-via']).toBeUndefined();
    expect(mac.page).toContain('geniro-owner');
    const phone = await seen('phone');
    expect(phone.daemon['x-geniro-via']).toBe('remote');
    expect(phone.page).not.toContain('geniro-owner');
    // The owner's other Geniro passes on what a phone paired with it asks for.
    const passedOn = await seen('mac', 'remote');
    expect(passedOn.daemon['x-geniro-via']).toBe('remote');
  });

  it('never offers a device that pairs the record of an owner, and refuses it when asked by hand', async () => {
    const { port, deviceRegistry, pairing } = await serverGateway();
    const browser = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
    const owner = deviceRegistry.add({
      token: 'mac',
      label: 'Macintosh',
      owner: true,
    });
    const paired = deviceRegistry.add({ token: 'browser', label: browser });
    const post = async (path: string, body: object, token = '') =>
      ask(port, path, {
        method: 'POST',
        headers: {
          host: 'geniro.example.net',
          'user-agent': browser,
          [REMOTE_CSRF_HEADER]: '1',
          cookie: cookie(token),
        },
        body: JSON.stringify(body),
      });
    const minted = vi.spyOn(pairing, 'mintSessionToken');

    const answer = await post(REMOTE_ROUTE_PAIR, {
      code: pairing.currentCode(),
    });
    const { deviceId, similar, timeZone } = JSON.parse(
      answer.body,
    ) as RemotePairedState;
    const token = minted.mock.results[0]!.value as string;

    expect(similar.map(({ id }) => id)).toEqual([paired.id]);
    // The phone's own zone is the user's; the server's is not.
    expect(timeZone).toBeUndefined();
    expect(
      (await post(REMOTE_ROUTE_PAIR_DEVICE, { deviceId: owner.id }, token))
        .status,
    ).toBe(409);
    const at = { host: 'geniro.example.net', home: true };
    expect(deviceRegistry.signedIn(token, at)?.id).toBe(deviceId);
    expect(deviceRegistry.signedIn(token, at)?.owner).toBeUndefined();
  });

  it('gives what the owner’s other Geniro passes on for a phone the rights of a phone', async () => {
    const { port, deviceRegistry, ipcRegistry } = await serverGateway();
    deviceRegistry.add({ token: 'mac', label: 'Mac', owner: true });
    const guests: boolean[] = [];
    ipcRegistry.register('mine', denyGuests('for the owner'), () => 'done');
    ipcRegistry.register('all', ALLOW_REMOTELY, () => {
      guests.push(isGuestAsking());
    });
    const call = async (channel: string, headers: Record<string, string>) =>
      JSON.parse(
        (
          await ask(port, REMOTE_ROUTE_BRIDGE, {
            method: 'POST',
            headers: {
              host: 'localhost',
              cookie: cookie('mac'),
              'content-type': 'application/json',
              [REMOTE_CSRF_HEADER]: '1',
              ...headers,
            },
            body: JSON.stringify({ channel, args: [] }),
          })
        ).body,
      ) as { value?: unknown; refusal?: unknown };

    expect(await call('mine', {})).toEqual({ value: 'done' });
    await call('all', {});
    expect(await call('mine', { 'x-geniro-via': 'remote' })).toMatchObject({
      refusal: { reason: 'for the owner' },
    });
    await call('all', { 'x-geniro-via': 'remote' });
    expect(guests).toEqual([false, true]);
  });

  it('withholds from a paired phone what it shows the owner', async () => {
    const { port, deviceRegistry, ipcRegistry } = await serverGateway();
    deviceRegistry.add({ token: 'mac', label: 'Mac', owner: true });
    deviceRegistry.add({ token: 'phone', label: 'Phone' });
    ipcRegistry.register(
      'code',
      allowRemotelyRedacted((value, { owner }) => (owner ? value : null)),
      () => '482917',
    );
    const shownTo = async (token: string) => {
      const { body } = await ask(port, REMOTE_ROUTE_BRIDGE, {
        method: 'POST',
        headers: {
          host: 'localhost',
          cookie: cookie(token),
          [REMOTE_CSRF_HEADER]: '1',
        },
        body: JSON.stringify({ channel: 'code', args: [] }),
      });
      return (JSON.parse(body) as { value: unknown }).value;
    };

    expect(await shownTo('mac')).toBe('482917');
    expect(await shownTo('phone')).toBeNull();
  });

  it('gives the owner the channels a paired phone is refused, but none that needs a window', async () => {
    const { port, deviceRegistry, ipcRegistry } = await serverGateway();
    deviceRegistry.add({ token: 'mac', label: 'Mac', owner: true });
    deviceRegistry.add({ token: 'phone', label: 'Phone' });
    ipcRegistry.register('guests', denyGuests('no'), () => 'done');
    ipcRegistry.register('window', denyRemotely('no'), () => 'done');
    ipcRegistry.register(
      'fields',
      allowRemotelyExceptFields(['cliPaths'], 'no'),
      () => 'done',
    );
    const call = async (token: string, channel: string) => {
      const { body } = await ask(port, REMOTE_ROUTE_BRIDGE, {
        method: 'POST',
        headers: {
          host: 'localhost',
          cookie: cookie(token),
          'content-type': 'application/json',
          [REMOTE_CSRF_HEADER]: '1',
        },
        body: JSON.stringify({ channel, args: [{ cliPaths: {} }] }),
      });
      return 'value' in (JSON.parse(body) as object);
    };

    expect(await call('mac', 'guests')).toBe(true);
    expect(await call('mac', 'fields')).toBe(true);
    expect(await call('mac', 'window')).toBe(false);
    expect(await call('phone', 'guests')).toBe(false);
    expect(await call('phone', 'fields')).toBe(false);
  });
});
