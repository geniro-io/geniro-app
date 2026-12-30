import {
  createServer,
  type IncomingMessage,
  request,
  type Server,
} from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { MACHINE_ROUTE_IDENTITY } from '../../shared/machines';
import { type MachineRelay, openRelay, RELAY_HEADER } from './machine-relay';
import type { Tunnel } from './machine-way';

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) {
    stop();
  }
});

/** A Geniro of this id, and what a window would have sent it. */
async function geniro(geniroId: string) {
  const got: string[] = [];
  const server: Server = createServer((req, res) => {
    if (req.url === MACHINE_ROUTE_IDENTITY) {
      const body = JSON.stringify({ geniroId, protocol: 1, version: '1.0.0' });
      res.writeHead(200, { 'content-length': Buffer.byteLength(body) });
      res.end(body);
      return;
    }
    got.push(`${req.url} ${req.headers.cookie}`);
    res.end(`page of ${geniroId}`);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  stops.push(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  const sockets = new Set<Socket>();
  const tunnel: Tunnel = {
    isOpen: () => true,
    connect: () => {
      const socket = connect(port, '127.0.0.1');
      sockets.add(socket);
      return socket;
    },
    dial: () => {
      throw new Error('no other port is asked for here');
    },
    close: () => sockets.forEach((socket) => socket.destroy()),
  };
  return { got, tunnel };
}

async function relayTo(first: Tunnel | null) {
  const way = { tunnel: first };
  const relay = await openRelay('11111111-1111-4111-8111-111111111111', {
    tunnel: () => way.tunnel,
    admits: ({ geniroId }) => geniroId === 'mine',
  });
  stops.push(relay.close);
  return { way, relay };
}

function opened(
  { port }: MachineRelay,
  path: string,
  accept = 'text/html,*/*',
  headers: Record<string, string> = {},
): Promise<{ status: number | undefined; text: string; notSent: boolean }> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path,
        agent: false,
        headers: { cookie: 'session=owner', accept, ...headers },
      },
      (res: IncomingMessage) => {
        let text = '';
        res.on('data', (chunk: Buffer) => {
          text += chunk.toString();
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            text,
            notSent: res.headers[RELAY_HEADER] !== undefined,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('openRelay', () => {
  it('carries the window to the Geniro that was added', async () => {
    const mine = await geniro('mine');
    const { relay } = await relayTo(mine.tunnel);

    await expect(opened(relay, '/')).resolves.toMatchObject({
      status: 200,
      text: 'page of mine',
    });
    expect(mine.got).toEqual(['/ session=owner']);
  });

  it('sends another Geniro behind the same port nothing of the window’s, its session least of all', async () => {
    const other = await geniro('other');
    const { relay } = await relayTo(other.tunnel);

    const { status, text } = await opened(relay, '/');

    expect(status).toBe(503);
    expect(text).toContain('Waiting for this machine');
    await expect(
      opened(relay, '/v1/chats', 'application/json'),
    ).rejects.toThrow();
    expect(other.got).toEqual([]);
  });

  it('keeps the port while the tunnel is lost, shows a waiting page and carries on once it is back', async () => {
    const mine = await geniro('mine');
    const { way, relay } = await relayTo(mine.tunnel);

    way.tunnel = null;
    expect((await opened(relay, '/')).status).toBe(503);
    expect(mine.got).toEqual([]);

    way.tunnel = mine.tunnel;
    expect((await opened(relay, '/')).text).toBe('page of mine');
  });

  it('tells who asks for it that the request did not leave this Mac', async () => {
    const other = await geniro('other');
    const { way, relay } = await relayTo(other.tunnel);
    const asked = () =>
      opened(relay, '/v1/chats', 'application/json', { [RELAY_HEADER]: '1' });

    await expect(asked()).resolves.toMatchObject({
      status: 503,
      notSent: true,
    });
    way.tunnel = null;
    await expect(asked()).resolves.toMatchObject({ notSent: true });
    expect(other.got).toEqual([]);

    way.tunnel = (await geniro('mine')).tunnel;
    await expect(asked()).resolves.toMatchObject({
      status: 200,
      notSent: false,
    });
  });

  it('cuts what is under way when it is closed', async () => {
    const mine = await geniro('mine');
    const { relay } = await relayTo(mine.tunnel);
    const held = connect(relay.port, '127.0.0.1');
    held.on('error', () => undefined);
    await new Promise<void>((resolve) => {
      held.once('data', () => resolve());
      held.write('GET /kept HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
    });

    const cut = new Promise<void>((resolve) => {
      held.once('close', () => resolve());
    });
    relay.close();

    await cut;
    await expect(opened(relay, '/')).rejects.toThrow('ECONNREFUSED');
  });
});
