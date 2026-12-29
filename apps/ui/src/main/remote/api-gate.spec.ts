import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  request as httpRequest,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { DaemonHandle } from '../../shared/contracts';
import { IpcRegistry } from '../ipc-registry';
import { AccessKeys } from './access-keys';
import { AccessKeysService } from './access-keys.service';
import { ApiGate } from './api-gate';
import { DeviceRegistry } from './device-registry';
import { RemoteGateway } from './gateway';
import { LocalApi } from './local-api';
import { Pairing } from './pairing';

const TOKEN = 'launch-token';

interface Heard {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  body: string;
}

const stops: (() => Promise<unknown>)[] = [];
let dir: string;
let heard: Heard[];
let daemon: DaemonHandle;
let folder: string | null;
let ready: boolean;
let keys: AccessKeys;
let gate: ApiGate;

/** A daemon that notes what it is asked; `/events` stays open, as a followed chat does. */
async function startDaemon(): Promise<DaemonHandle> {
  const server = createServer((req, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const path = req.url ?? '';
      heard.push({
        method: req.method ?? '',
        path,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      if (path === '/v1/external-chats/folder') {
        res.end(JSON.stringify({ folder }));
      } else if (path === '/health/check') {
        res.writeHead(ready ? 200 : 503).end('{"status":"checked"}');
      } else if (path.endsWith('/events')) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('event: state\ndata: {}\n\n');
      } else {
        res.end('{"reached":"the daemon"}');
      }
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  stops.push(async () => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  return { host: '127.0.0.1', port, token: TOKEN } as DaemonHandle;
}

function gatewayOf(api?: ApiGate): RemoteGateway {
  const gateway = new RemoteGateway({
    pairing: new Pairing(),
    deviceRegistry: new DeviceRegistry({
      filePath: join(dir, 'remote-devices.json'),
    }),
    ipcRegistry: new IpcRegistry(),
    daemonHandle: () => daemon,
    staticRoot: dir,
    preferredPort: 0,
    allowedHostNames: ['mac.local'],
    ...(api === undefined
      ? {}
      : {
          server: {
            hostName: 'box',
            proxyHosts: ['geniro.example.net'],
            identity: () => null,
            api,
          },
        }),
  });
  stops.push(() => gateway.stop());
  return gateway;
}

interface Asked {
  method?: string;
  key?: string;
  headers?: Record<string, string>;
  body?: unknown;
}

function ask(
  port: number,
  path: string,
  { method = 'GET', key, headers = {}, body }: Asked = {},
): Promise<{ status: number; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          ...(key === undefined ? {} : { authorization: `Bearer ${key}` }),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            type: res.headers['content-type'] ?? '',
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const serverPort = async (): Promise<number> => {
  const gateway = gatewayOf(gate);
  await gateway.start();
  return gateway.port()!;
};

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-api-gate-'));
  writeFileSync(join(dir, 'index.html'), '<title>Geniro</title>');
  heard = [];
  folder = '/work/shelf';
  ready = true;
  daemon = await startDaemon();
  keys = new AccessKeys(join(dir, 'access-keys.json'));
  gate = new ApiGate({
    keys,
    daemon: async () => daemon,
    snapshot: async (of) => ({
      customInstructions: 'Be brief.',
      startSha: `sha of ${of}`,
    }),
    settings: () => ({ customInstructions: 'Be brief.' }),
  });
});

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Every path the daemon answers, as its own client was generated from them. */
function daemonPaths(): string[] {
  const apis = join(__dirname, '..', '..', 'renderer', 'autogenerated', 'apis');
  return readdirSync(apis)
    .flatMap((file) =>
      [
        ...readFileSync(join(apis, file), 'utf8').matchAll(
          /[`'"](\/v1\/[^`'"]*)[`'"]/g,
        ),
      ].map(([, path]) => path!.replaceAll(/\{[^}]*\}/g, 'x')),
    )
    .filter((path, index, all) => all.indexOf(path) === index);
}

describe('a program with an access key', () => {
  it('reaches the chats under the key’s name, and never sees or sends the launch token', async () => {
    const port = await serverPort();
    const { secret, key } = keys.create('CI', 'run');

    const answer = await ask(port, '/api/v1/chats?limit=2', {
      key: secret,
      headers: {
        'x-geniro-key': 'forged',
        cookie: 'a=b',
        'x-geniro-via': 'desktop',
      },
    });

    expect(answer.status).toBe(200);
    const [{ path, headers }] = heard as [Heard];
    expect(path).toBe('/api/v1/chats?limit=2');
    expect(headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(headers.cookie).toBeUndefined();
    expect(
      JSON.parse(
        Buffer.from(String(headers['x-geniro-key']), 'base64url').toString(),
      ),
    ).toEqual({ id: key.id, name: 'CI', right: 'run' });
    expect(JSON.stringify(headers)).not.toContain(secret);
  });

  it('opens no other route of the daemon, of the gateway or the socket', async () => {
    const port = await serverPort();
    const { secret } = keys.create('CI', 'run');
    const paths = daemonPaths();
    expect(paths.length).toBeGreaterThan(300);

    for (const path of [
      ...paths,
      '/health',
      '/health/check/../../v1/chats',
      '/ws/?EIO=4&transport=polling',
      '/api/v1/../../v1/chats',
      '/api/v1/%2e%2e/%2e%2e/v1/chats',
    ]) {
      const { status } = await ask(port, path, { key: secret });
      expect([401, 404], path).toContain(status);
    }
    const own = await ask(port, '/__geniro/bridge', {
      key: secret,
      method: 'POST',
      headers: { 'x-geniro-csrf': '1' },
      body: { channel: 'geniro:getSettings', args: [] },
    });
    expect(own.status).toBe(401);
    expect(heard).toEqual([]);
  });

  it('is refused alike with no key, a wrong one and a revoked one', async () => {
    const port = await serverPort();
    const { secret, key } = keys.create('CI', 'run');
    keys.revoke(key.id);

    const answers = await Promise.all(
      [undefined, 'geniro_wrong', secret].map((used) =>
        ask(port, '/api/v1/chats', { key: used }),
      ),
    );

    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(
      1,
    );
    expect(answers[0]!.status).toBe(401);
    expect(JSON.parse(answers[0]!.body).error.code).toBe('UNAUTHORIZED');
    expect(heard).toEqual([]);
  });

  it('loses a stream it follows the moment its key is revoked, and no other key does', async () => {
    const port = await serverPort();
    const service = new AccessKeysService(keys, gate, {
      url: () => null,
      problem: () => null,
      sync: async () => undefined,
    });
    const [revoked, kept] = [
      keys.create('CI', 'read'),
      keys.create('Me', 'read'),
    ];
    const follow = async (key: string) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/v1/chats/x/events`,
        { headers: { authorization: `Bearer ${key}` } },
      );
      const reader = response.body!.getReader();
      await reader.read();
      return reader;
    };
    const [lost, still] = [
      await follow(revoked.secret),
      await follow(kept.secret),
    ];

    await service.revoke(revoked.key.id);

    await expect(lost.read()).rejects.toThrow();
    const waiting = await Promise.race([
      still.read().then(() => 'ended'),
      new Promise((resolve) => {
        setTimeout(resolve, 50, 'still open');
      }),
    ]);
    expect(waiting).toBe('still open');
    await still.cancel();
  });

  it('starts a chat with the user’s own settings and the folder’s stamp, neither from the program', async () => {
    const port = await serverPort();
    const { secret } = keys.create('CI', 'run');
    const asked = { agent: 'linus', message: 'Hi' };
    const start = (body: object) =>
      ask(port, '/api/v1/chats', {
        key: secret,
        method: 'POST',
        headers: { 'idempotency-key': 'n-1' },
        body,
      });

    await start(asked);
    expect(heard.map(({ path }) => path)).toEqual([
      '/v1/external-chats/folder',
      '/api/v1/chats',
    ]);
    expect(JSON.parse(heard[1]!.body)).toEqual({
      ...asked,
      context: {
        customInstructions: 'Be brief.',
        startSha: 'sha of /work/shelf',
      },
    });

    heard = [];
    const forged = await start({ ...asked, context: { startSha: 'x' } });
    expect(forged.status).toBe(400);
    expect(heard).toEqual([]);
  });

  it('is told in JSON when Geniro cannot answer, never with its page', async () => {
    const port = await serverPort();
    const { secret } = keys.create('CI', 'read');
    expect(await ask(port, '/api/v2/chats', { key: secret })).toMatchObject({
      status: 404,
      type: 'application/json',
    });

    daemon = { ...daemon, port: 1 };
    const answer = await ask(port, '/api/v1/chats', { key: secret });
    expect(answer.status).toBe(502);
    expect(JSON.parse(answer.body).error.code).toBe('UNAVAILABLE');
  });

  it('is refused under a name that is not the server’s, and from a page elsewhere', async () => {
    const port = await serverPort();
    const { secret } = keys.create('CI', 'read');
    const status = async (headers: Record<string, string>) =>
      (await ask(port, '/api/v1/chats', { key: secret, headers })).status;

    expect(await status({ host: 'evil.example.net' })).toBe(403);
    expect(await status({ origin: 'http://evil.example.net' })).toBe(403);
    expect(await status({ host: 'geniro.example.net' })).toBe(200);
  });

  it('is refused in one form by a server and by the Mac, before its key is looked at', async () => {
    const api = new LocalApi({ keys, gate, enabled: () => true });
    stops.push(() => api.stop());
    keys.create('CI', 'read');
    await api.sync();
    const refusals = await Promise.all(
      [await serverPort(), Number(new URL(api.url()!).port)].map((port) =>
        Promise.all(
          [
            ['host', 'evil.example.net'],
            ['origin', 'http://evil.example.net'],
          ].map(async (header) => {
            const { status, type, body } = await ask(port, '/api/v1/chats', {
              headers: Object.fromEntries([header]),
            });
            const { error } = JSON.parse(body) as { error: { code: string } };
            return [status, type, error.code];
          }),
        ),
      ),
    );

    expect(refusals[0]).toEqual([
      [403, 'application/json', 'FORBIDDEN_HOST'],
      [403, 'application/json', 'FORBIDDEN_ORIGIN'],
    ]);
    expect(refusals[1]).toEqual(refusals[0]);
  });

  it('goes on being let in, and its neighbours too, when the disk takes no note of its use', async () => {
    const port = await serverPort();
    const { secret } = keys.create('CI', 'read');
    chmodSync(dir, 0o500);
    stops.push(async () => chmodSync(dir, 0o700));

    const answers = await Promise.all(
      [secret, secret, 'geniro_wrong'].map((key) =>
        ask(port, '/api/v1/chats', { key }),
      ),
    );
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 401]);
    expect(keys.list()).toMatchObject([{ name: 'CI', lastUsedAt: null }]);
  });

  it('tells a monitor without a key whether Geniro is ready, on a server and on the Mac', async () => {
    const api = new LocalApi({ keys, gate, enabled: () => true });
    stops.push(() => api.stop());
    keys.create('CI', 'read');
    await api.sync();
    const ports = [await serverPort(), Number(new URL(api.url()!).port)];
    const checked = () =>
      Promise.all(
        ports.map(async (port) => (await ask(port, '/health/check')).status),
      );

    expect(await checked()).toEqual([200, 200]);
    expect(heard.map(({ headers }) => headers.authorization)).toEqual([
      undefined,
      undefined,
    ]);
    ready = false;
    expect(await checked()).toEqual([503, 503]);
    daemon = { ...daemon, port: 1 };
    expect(await checked()).toEqual([502, 502]);
  });

  it('is not let in through the Mac’s phone access, whatever its key', async () => {
    const gateway = gatewayOf();
    await gateway.start();
    const { secret } = keys.create('CI', 'run');
    expect(
      await ask(gateway.port()!, '/api/v1/chats', { key: secret }),
    ).toMatchObject({ status: 404, type: 'application/json' });
    expect(heard).toEqual([]);
  });
});

describe('the Mac’s own door for programs', () => {
  let enabled: boolean;
  const doorOf = (): { api: LocalApi; service: AccessKeysService } => {
    const api = new LocalApi({ keys, gate, enabled: () => enabled });
    stops.push(() => api.stop());
    return { api, service: new AccessKeysService(keys, gate, api) };
  };
  beforeEach(() => {
    enabled = true;
  });

  it('opens with the first key, closes with the last, and comes back on the same port', async () => {
    const { api, service } = doorOf();
    await api.sync();
    expect(service.state()).toMatchObject({
      keys: [],
      url: null,
      problem: null,
    });

    const { secret, state } = await service.create('CI', 'read');
    expect(state.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const port = Number(new URL(state.url!).port);
    expect((await ask(port, '/api/v1/chats', { key: secret })).status).toBe(
      200,
    );
    expect((await ask(port, '/', { key: secret })).status).toBe(404);
    expect(
      (
        await ask(port, '/api/v1/chats', {
          key: secret,
          headers: { host: 'mac.local' },
        })
      ).status,
    ).toBe(403);

    const id = service.state().keys[0]!.id;
    expect((await service.revoke(id)).url).toBeNull();
    await expect(ask(port, '/api/v1/chats', { key: secret })).rejects.toThrow();
    expect((await service.create('Again', 'read')).state.url).toBe(state.url);
  });

  it('is shut while remote work is off, and keeps the keys', async () => {
    const { api, service } = doorOf();
    await service.create('CI', 'read');
    enabled = false;
    await api.sync();
    expect(service.state()).toMatchObject({
      url: null,
      keys: [{ name: 'CI' }],
    });
  });

  it('says so when another program took its port, instead of moving to another', async () => {
    const { api, service } = doorOf();
    const { state } = await service.create('CI', 'read');
    await api.stop();
    const squatter = createServer();
    await new Promise<void>((resolve) => {
      squatter.listen(Number(new URL(state.url!).port), '127.0.0.1', resolve);
    });
    stops.push(async () => squatter.close());

    await api.sync();
    expect(service.state()).toMatchObject({
      url: null,
      problem: expect.stringContaining('port'),
    });
  });
});

describe('the keys file', () => {
  it('holds no key, only the user may read it, and one spoilt entry costs that one alone', () => {
    const path = join(dir, 'access-keys.json');
    const { secret } = keys.create('CI', 'read');
    expect(statSync(path).mode & 0o777).toBe(0o600);
    const text = readFileSync(path, 'utf8');
    expect(text).not.toContain(secret);
    expect(text).not.toContain(secret.replace('geniro_', ''));
    expect(JSON.stringify(keys.list())).not.toContain('hash');

    const file = JSON.parse(text) as { keys: unknown[] };
    writeFileSync(
      path,
      JSON.stringify({
        ...file,
        keys: [{ id: 'x', right: 'all' }, ...file.keys],
      }),
    );
    expect(keys.list().map(({ name }) => name)).toEqual(['CI']);
    writeFileSync(path, 'not json');
    expect(keys.use(secret)).toBeNull();
  });
});
