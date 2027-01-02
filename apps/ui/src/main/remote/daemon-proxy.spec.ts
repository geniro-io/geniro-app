import type { IncomingMessage, Server } from 'node:http';
import { createServer, request as httpRequest } from 'node:http';
import type { Socket } from 'node:net';
import { connect as netConnect } from 'node:net';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

import { afterEach, describe, expect, it } from 'vitest';

import {
  PLUGIN_PRESS_TIMEOUT_MS,
  PLUGIN_RUN_TIMEOUT_MS,
  SUGGESTED_REPLY_TIMEOUT_MS,
  SYSTEM_ANALYSIS_TIMEOUT_MS,
  TRACKER_ROUTE_TIMEOUT_MS,
} from '../../renderer/daemon-api';
import type { DaemonHandle } from '../../shared/contracts';
import {
  DAEMON_RESPONSE_TIMEOUTS,
  proxyHttp,
  proxyUpgrade,
  responseTimeoutFor,
} from './daemon-proxy';

function makeHandle(port: number, token: string): DaemonHandle {
  return {
    host: '127.0.0.1',
    port,
    token,
    version: '0.0.0',
    startedAt: new Date().toISOString(),
  };
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        throw new Error('expected a bound port');
      }
      resolve(address.port);
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => {
    // Node's `server.close()` only stops accepting new connections and
    // waits for every existing one to end on its own — a raw socket this
    // suite drove directly (rather than through a client that closes
    // itself promptly) can otherwise leave the callback waiting well past
    // the suite's own hook timeout.
    server.closeAllConnections();
    server.close(() => resolve());
  });
}

/** A GET whose body is read as sent: `fetch` would decode it and hide the encoding. */
function rawGet(
  port: number,
  path: string,
  acceptEncoding?: string,
): Promise<{ headers: IncomingMessage['headers']; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        headers:
          acceptEncoding === undefined
            ? {}
            : { 'accept-encoding': acceptEncoding },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ headers: res.headers, body: Buffer.concat(chunks) }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => close(server)));
});

describe('proxyHttp', () => {
  it("attaches the daemon's own bearer token and strips the client's authorization/cookie headers", async () => {
    let received: IncomingMessage | null = null;
    const daemon = createServer((req, res) => {
      received = req;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    servers.push(daemon);
    const daemonPort = await listen(daemon);
    const handle = makeHandle(daemonPort, 'real-daemon-token');

    const gateway = createServer((req, res) => proxyHttp(req, res, handle));
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    const response = await fetch(`http://127.0.0.1:${gatewayPort}/v1/whoami`, {
      headers: {
        authorization: 'Bearer client-forged-token',
        cookie: 'geniro_remote=phone-session',
      },
    });
    const body = (await response.json()) as { ok: boolean };

    expect(body).toEqual({ ok: true });
    expect(received).not.toBeNull();
    // The real daemon token was attached by the proxy itself...
    expect(received!.headers.authorization).toBe('Bearer real-daemon-token');
    // ...and the client's own authorization/cookie never arrived at all.
    expect(received!.headers.cookie).toBeUndefined();
    expect(received!.headers.authorization).not.toContain(
      'client-forged-token',
    );
  });

  it('sends no token at all, and none the client sent, when asked to go without one', async () => {
    let received: IncomingMessage | null = null;
    const daemon = createServer((req, res) => {
      received = req;
      res.end();
    });
    servers.push(daemon);
    const handle = makeHandle(await listen(daemon), 'real-daemon-token');
    const gateway = createServer((req, res) =>
      proxyHttp(req, res, handle, { withToken: false }),
    );
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    await fetch(`http://127.0.0.1:${gatewayPort}/v1/artifacts/x`, {
      headers: { authorization: 'Bearer client-forged-token' },
    });

    expect(received).not.toBeNull();
    expect(received!.headers.authorization).toBeUndefined();
  });

  it('marks the request as from a paired device, replacing any mark the client forged', async () => {
    let received: IncomingMessage | null = null;
    const daemon = createServer((req, res) => {
      received = req;
      res.end();
    });
    servers.push(daemon);
    const handle = makeHandle(await listen(daemon), 'real-daemon-token');
    const gateway = createServer((req, res) => proxyHttp(req, res, handle));
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    await fetch(`http://127.0.0.1:${gatewayPort}/v1/shares`, {
      method: 'POST',
      // A phone pretending to be the desktop.
      headers: { 'x-geniro-via': 'desktop' },
    });

    expect(received!.headers['x-geniro-via']).toBe('remote');
  });

  it("never puts the daemon's token anywhere in the response sent back to the client", async () => {
    const daemon = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    servers.push(daemon);
    const daemonPort = await listen(daemon);
    const handle = makeHandle(daemonPort, 'super-secret-token');

    const gateway = createServer((req, res) => proxyHttp(req, res, handle));
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    const response = await fetch(`http://127.0.0.1:${gatewayPort}/v1/whoami`);
    const text = await response.text();
    const headerDump = JSON.stringify([...response.headers.entries()]);

    expect(text).not.toContain('super-secret-token');
    expect(headerDump).not.toContain('super-secret-token');
  });

  it('ends the client request rather than hanging when the daemon is unreachable', async () => {
    // A closed port — nothing is listening — so the upstream connection is
    // refused immediately. This is the fast, deterministic way to drive the
    // proxy's error path; the module's own 30s response timeout guards a
    // daemon that accepted the connection and then went silent, which is
    // the same "must not hang the client open" contract but not one a unit
    // test should sit through in real time.
    const daemon = createServer((_req, res) => res.end());
    const daemonPort = await listen(daemon);
    await close(daemon);
    const handle = makeHandle(daemonPort, 'token');

    const gateway = createServer((req, res) => proxyHttp(req, res, handle));
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    const response = await fetch(
      `http://127.0.0.1:${gatewayPort}/v1/unreachable`,
      {
        signal: AbortSignal.timeout(5_000),
      },
    );
    expect(response.status).toBe(502);
  });

  it("compresses a daemon answer for a client that accepts it, and passes one it can't use through untouched", async () => {
    const page = JSON.stringify({
      items: Array.from({ length: 500 }, (_, seq) => ({
        seq,
        kind: 'tool_result',
        payload: { result: 'the same output, again and again' },
      })),
    });
    const daemon = createServer((req, res) => {
      if (req.url === '/v1/stream') {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`data: ${'x'.repeat(4096)}\n\n`);
        return;
      }
      if (req.url === '/v1/small') {
        res.writeHead(200, {
          'content-type': 'application/json',
          'content-length': '11',
        });
        res.end('{"ok":true}');
        return;
      }
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': String(Buffer.byteLength(page)),
      });
      res.end(page);
    });
    servers.push(daemon);
    const handle = makeHandle(await listen(daemon), 'token');
    const gateway = createServer((req, res) => proxyHttp(req, res, handle));
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    const gzipped = await rawGet(gatewayPort, '/v1/chats/run/items', 'gzip');
    const brotli = await rawGet(
      gatewayPort,
      '/v1/chats/run/items',
      'gzip, deflate, br',
    );
    const identity = await rawGet(gatewayPort, '/v1/chats/run/items');
    const small = await rawGet(gatewayPort, '/v1/small', 'gzip');
    const stream = await rawGet(gatewayPort, '/v1/stream', 'gzip');

    expect(gzipped.headers['content-encoding']).toBe('gzip');
    expect(gzipped.headers['content-length']).toBeUndefined();
    expect(gzipped.headers.vary).toBe('Accept-Encoding');
    expect(gzipped.body.length).toBeLessThan(page.length / 10);
    expect(gunzipSync(gzipped.body).toString('utf8')).toBe(page);
    expect(brotli.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(brotli.body).toString('utf8')).toBe(page);
    expect(identity.headers['content-encoding']).toBeUndefined();
    expect(identity.body.toString('utf8')).toBe(page);
    expect(small.headers['content-encoding']).toBeUndefined();
    expect(small.body.toString('utf8')).toBe('{"ok":true}');
    expect(stream.headers['content-encoding']).toBeUndefined();
  });

  it('cuts an answer the daemon goes silent in, rather than appending a sentence to its body', async () => {
    const daemon = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write(`[${'"row",'.repeat(2000)}`);
    });
    servers.push(daemon);
    const handle = makeHandle(await listen(daemon), 'token');
    const gateway = createServer((req, res) =>
      proxyHttp(req, res, handle, { responseTimeoutMs: 150 }),
    );
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    const read = (acceptEncoding?: string) =>
      new Promise<{ outcome: string; body: string }>((resolve) => {
        const chunks: Buffer[] = [];
        const req = httpRequest(
          {
            host: '127.0.0.1',
            port: gatewayPort,
            path: '/v1/chats/run/items',
            headers:
              acceptEncoding === undefined
                ? {}
                : { 'accept-encoding': acceptEncoding },
          },
          (res) => {
            const done = (outcome: string) => () =>
              resolve({ outcome, body: Buffer.concat(chunks).toString() });
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('end', done('ended'));
            res.on('aborted', done('cut'));
            res.on('error', done('cut'));
          },
        );
        req.on('error', () => resolve({ outcome: 'cut', body: '' }));
        req.end();
        setTimeout(() => resolve({ outcome: 'hung', body: '' }), 3_000);
      });

    const plain = await read();
    const gzipped = await read('gzip');

    expect(plain.outcome).toBe('cut');
    expect(plain.body).not.toContain('daemon unreachable');
    expect(gzipped.outcome).toBe('cut');
  });

  it('cuts an answer short when the daemon dies halfway through it, compressed or not, rather than leaving it open', async () => {
    const daemon = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write(`[${'"row",'.repeat(2000)}`);
      setTimeout(() => res.socket?.destroy(), 20);
    });
    servers.push(daemon);
    const handle = makeHandle(await listen(daemon), 'token');
    const gateway = createServer((req, res) => proxyHttp(req, res, handle));
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    const read = (acceptEncoding?: string) =>
      new Promise<string>((resolve) => {
        const req = httpRequest(
          {
            host: '127.0.0.1',
            port: gatewayPort,
            path: '/v1/chats/run/items',
            headers:
              acceptEncoding === undefined
                ? {}
                : { 'accept-encoding': acceptEncoding },
          },
          (res) => {
            res.on('data', () => undefined);
            res.on('end', () => resolve('ended'));
            res.on('error', () => resolve('cut'));
            res.on('aborted', () => resolve('cut'));
          },
        );
        req.on('error', () => resolve('cut'));
        req.end();
        setTimeout(() => resolve('hung'), 3_000);
      });

    expect(await read('gzip')).toBe('cut');
    expect(await read()).toBe('cut');
  });
});

describe('responseTimeoutFor', () => {
  const MCP_CHECK = '/v1/mcp-registry/servers/global/linear/check';

  it('waits for a plugin’s command and its button past the longest time their file may allow, and answers before the renderer gives up', () => {
    const run = responseTimeoutFor('POST', '/v1/plugins/deploys/run');
    expect(run).toBeGreaterThan(2 * 120_000);
    expect(run).toBeLessThan(PLUGIN_RUN_TIMEOUT_MS);
    const press = responseTimeoutFor(
      'POST',
      '/v1/plugins/deploys/buttons/deploy/press',
    );
    expect(press).toBeGreaterThan(60 * 60_000);
    expect(press).toBeLessThan(PLUGIN_PRESS_TIMEOUT_MS);
    expect(responseTimeoutFor('POST', '/v1/plugins/deploys/check')).toBe(press);
    expect(
      responseTimeoutFor('POST', '/v1/plugin-messages/m1/items/2/press'),
    ).toBe(press);
    expect(responseTimeoutFor('POST', '/v1/plugins/deploys/tools')).toBe(run);
  });

  it('gives a server the time a sign-in to several hosts takes there, and the download of a CLI for it', () => {
    const login = '/v1/machine-intake/logins/gitlab';
    expect(responseTimeoutFor('PUT', login)).toBeGreaterThanOrEqual(120_000);
    expect(responseTimeoutFor('POST', `${login}/equip`)).toBeGreaterThan(
      6 * 60_000,
    );
    expect(responseTimeoutFor('DELETE', '/v1/machine-intake/logins')).toBe(
      DAEMON_RESPONSE_TIMEOUTS.ordinaryMs,
    );
  });

  it('gives a system analysis its whole three minutes to start on a phone, and answers before the renderer gives up', () => {
    const start = responseTimeoutFor('POST', '/v1/system-analyses');
    expect(start).toBeGreaterThanOrEqual(3 * 60_000);
    expect(start).toBeLessThan(SYSTEM_ANALYSIS_TIMEOUT_MS);
    expect(responseTimeoutFor('GET', '/v1/system-analyses')).toBe(
      DAEMON_RESPONSE_TIMEOUTS.ordinaryMs,
    );
  });

  it('waits for a suggested reply past the daemon’s longest ask, and answers before the renderer gives up', () => {
    const ask = responseTimeoutFor('POST', '/v1/chats/run-1/suggested-reply');
    expect(ask).toBeGreaterThan(60_000);
    expect(ask).toBeLessThan(SUGGESTED_REPLY_TIMEOUT_MS);
    expect(
      responseTimeoutFor(
        'POST',
        '/v1/chats/run-1/suggested-reply/sr_1/outcome',
      ),
    ).toBe(DAEMON_RESPONSE_TIMEOUTS.ordinaryMs);
  });

  it('waits for a tracker read past the daemon’s own minute, so a phone hears why Linear or Jira did not answer', () => {
    for (const press of ['issues', 'take', 'refresh']) {
      const read = responseTimeoutFor('POST', `/v1/task-trackers/${press}`);
      expect(read).toBeGreaterThan(60_000);
      expect(read).toBeLessThan(TRACKER_ROUTE_TIMEOUT_MS);
    }
    expect(responseTimeoutFor('POST', '/v1/task-trackers/unlink')).toBe(
      DAEMON_RESPONSE_TIMEOUTS.ordinaryMs,
    );
  });

  it('gives the MCP Check more room than the ordinary window, and no other route', () => {
    expect(responseTimeoutFor('POST', MCP_CHECK)).toBe(
      DAEMON_RESPONSE_TIMEOUTS.mcpCheckMs,
    );
    expect(
      responseTimeoutFor(
        'POST',
        '/v1/mcp-registry/servers/0d9f2c1e-7b1a-4c53-9a3e-2f6a1b8c4d5e/linear/check',
      ),
    ).toBe(DAEMON_RESPONSE_TIMEOUTS.mcpCheckMs);

    for (const [method, path] of [
      ['GET', MCP_CHECK],
      ['PUT', MCP_CHECK],
      ['POST', '/v1/mcp-registry/servers/global/linear/sign-in'],
      ['POST', '/v1/mcp-registry/servers/global/linear/move'],
      ['PUT', '/v1/mcp-registry/servers/global/linear/secrets'],
      ['GET', '/v1/mcp-registry/servers'],
      ['POST', '/v1/mcp-registry/servers/global/linear/check/extra'],
      ['POST', '/v1/mcp-registry/servers/global/check'],
      ['GET', '/v1/plugins/deploys/run'],
      ['POST', '/v1/plugins/deploys/approve'],
      ['POST', '/v1/plugins/deploys/buttons/press'],
      ['GET', '/v1/chats'],
      ['POST', '/v1/chats/r1/messages'],
    ] as const) {
      expect(responseTimeoutFor(method, path), `${method} ${path}`).toBe(
        DAEMON_RESPONSE_TIMEOUTS.ordinaryMs,
      );
    }
  });

  it('waits for a clone where a phone starts a chat', () => {
    for (const path of [
      '/v1/chats',
      '/v1/teams/review-team/runs',
      '/v1/agent-library/ada/runs',
    ]) {
      expect(responseTimeoutFor('POST', path), path).toBe(
        DAEMON_RESPONSE_TIMEOUTS.chatStartMs,
      );
    }
  });

  it('keeps the Check’s window over the ordinary one and under the renderer’s MCP budget', () => {
    expect(DAEMON_RESPONSE_TIMEOUTS.mcpCheckMs).toBeGreaterThan(
      DAEMON_RESPONSE_TIMEOUTS.ordinaryMs,
    );
    expect(DAEMON_RESPONSE_TIMEOUTS.mcpCheckMs).toBeLessThan(60_000);
  });
});

describe('proxyUpgrade', () => {
  it('rewrites the token query param to the real daemon token and pipes both directions', async () => {
    let daemonRequestUrl: string | undefined;
    let daemonRequestHeaders: IncomingMessage['headers'] | undefined;
    const daemon = createServer();
    daemon.on('upgrade', (req, socket, head) => {
      daemonRequestUrl = req.url;
      daemonRequestHeaders = req.headers;
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
      );
      if (head.length > 0) {
        socket.write(head);
      }
      // Echo whatever the client sends back, so the test can observe both
      // directions of the pipe rather than just the daemon's receipt.
      socket.on('data', (chunk: Buffer) => socket.write(chunk));
      // A well-behaved peer closes its own side once the other half is
      // done, same as `proxyUpgrade` itself does — without this the fake
      // daemon's socket sits half-open after the gateway tears its side
      // down, which is exactly the leak this suite exists to catch.
      socket.on('end', () => socket.destroy());
    });
    servers.push(daemon);
    const daemonPort = await listen(daemon);
    const handle = makeHandle(daemonPort, 'real-ws-token');

    const gateway = createServer();
    gateway.on('upgrade', (req, socket: Socket, head) =>
      proxyUpgrade(req, socket, head, handle),
    );
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    const echoed = await new Promise<string>((resolve, reject) => {
      const client = netConnect(gatewayPort, '127.0.0.1', () => {
        client.write(
          [
            'GET /ws?token=phone-guessed-token HTTP/1.1',
            'Host: 127.0.0.1',
            'Connection: Upgrade',
            'Upgrade: websocket',
            // The two headers `forwardableHeaders` strips on the ordinary
            // HTTP path (`proxyHttp`) — carried here too, since an upgrade
            // is a raw socket write and nothing stops a phone's browser (or
            // a hand-rolled client) from sending them on this path as well.
            'Authorization: Bearer client-forged-token',
            'Cookie: geniro_remote=phone-session',
            'X-Geniro-Via: desktop',
            '',
            '',
          ].join('\r\n'),
        );
      });
      let buffer = '';
      let switched = false;
      client.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        if (!switched && buffer.includes('\r\n\r\n')) {
          switched = true;
          client.write('ping-payload');
          buffer = '';
          return;
        }
        if (switched && buffer.length > 0) {
          resolve(buffer);
          client.destroy();
        }
      });
      client.on('error', reject);
    });

    expect(echoed).toBe('ping-payload');
    expect(daemonRequestUrl).toContain('token=real-ws-token');
    expect(daemonRequestUrl).not.toContain('phone-guessed-token');
    // The daemon must see NEITHER — the gateway's own pairing cookie is a
    // fact about pairing with the GATEWAY, and a client's own Authorization
    // must never reach the daemon it did not authenticate to.
    expect(daemonRequestHeaders?.authorization).toBeUndefined();
    expect(daemonRequestHeaders?.cookie).toBeUndefined();
    // The upgrade is marked too, and the client's own mark is dropped.
    expect(daemonRequestHeaders?.['x-geniro-via']).toBe('remote');
  });

  it('destroys both sockets when the client side closes', async () => {
    const daemon = createServer();
    let daemonSocketClosed = false;
    daemon.on('upgrade', (_req, socket) => {
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
      );
      socket.on('close', () => {
        daemonSocketClosed = true;
      });
      // See the previous test's identical comment: closing only the
      // gateway's own side leaves this end half-open under nothing but a
      // graceful `end`.
      socket.on('end', () => socket.destroy());
    });
    servers.push(daemon);
    const daemonPort = await listen(daemon);
    const handle = makeHandle(daemonPort, 'token');

    const gateway = createServer();
    gateway.on('upgrade', (req, socket: Socket, head) =>
      proxyUpgrade(req, socket, head, handle),
    );
    servers.push(gateway);
    const gatewayPort = await listen(gateway);

    await new Promise<void>((resolve, reject) => {
      const client = netConnect(gatewayPort, '127.0.0.1', () => {
        client.write(
          [
            'GET /ws HTTP/1.1',
            'Host: 127.0.0.1',
            'Connection: Upgrade',
            'Upgrade: websocket',
            '',
            '',
          ].join('\r\n'),
        );
      });
      client.on('data', () => {
        // Got the 101 response — now abruptly end the client side.
        client.destroy();
        // Give the teardown handlers a macrotask to run.
        setTimeout(resolve, 200);
      });
      client.on('error', reject);
    });

    expect(daemonSocketClosed).toBe(true);
  });
});
