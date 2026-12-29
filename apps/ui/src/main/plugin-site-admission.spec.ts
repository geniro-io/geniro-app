import { once } from 'node:events';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { daemonAdmitsSite } from './plugin-site-admission';

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

async function daemon(answer: RequestListener): Promise<DaemonHandle> {
  const server = createServer(answer);
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    host: '127.0.0.1',
    port: (server.address() as AddressInfo).port,
    token: 'launch-token',
    version: '1.0.0',
    startedAt: new Date(0).toISOString(),
  };
}

const LIVE = new AbortController().signal;

describe('daemonAdmitsSite', () => {
  it('admits what the daemon says an approved plugin names', async () => {
    const seen: (string | undefined)[] = [];
    const handle = await daemon((req, res) => {
      seen.push(req.url, req.headers.authorization);
      res.end('{"admitted":true}');
    });

    expect(await daemonAdmitsSite(handle, 'api.example.com', 3000, LIVE)).toBe(
      true,
    );
    expect(seen).toEqual([
      '/v1/plugins/sites/admits?host=api.example.com&port=3000',
      'Bearer launch-token',
    ]);
  });

  it.each([
    ['says no', 200, '{"admitted":false}'],
    ['fails', 500, '{"admitted":true}'],
    ['answers something else', 200, '{"admitted":"yes"}'],
    ['answers no JSON', 200, 'admitted'],
  ])('refuses when the daemon %s', async (_case, status, body) => {
    const handle = await daemon((_req, res) => {
      res.statusCode = status;
      res.end(body);
    });

    expect(await daemonAdmitsSite(handle, 'api.example.com', 443, LIVE)).toBe(
      false,
    );
  });

  it('refuses while no daemon is up, and once the question is given up', async () => {
    expect(await daemonAdmitsSite(null, 'api.example.com', 443, LIVE)).toBe(
      false,
    );
    const giveUp = new AbortController();
    const handle = await daemon(() => giveUp.abort());

    expect(
      await daemonAdmitsSite(handle, 'api.example.com', 443, giveUp.signal),
    ).toBe(false);
  });
});
