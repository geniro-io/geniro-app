import type * as Dns from 'node:dns';
import { once } from 'node:events';
import type * as Http from 'node:http';
import {
  createServer as createHttpServer,
  get,
  type IncomingHttpHeaders,
  type IncomingMessage,
  request,
  type Server as HttpServer,
} from 'node:http';
import type * as Net from 'node:net';
import {
  type AddressInfo,
  connect,
  createServer as createTcpServer,
  type LookupFunction,
  type Server as TcpServer,
  type Socket,
} from 'node:net';
import type * as Os from 'node:os';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ADMIT_RECHECK_MS,
  ADMIT_TIMEOUT_MS,
  type AdmitTarget,
  type EgressProxy,
  PROXY_CONNECT_FAILED,
  proxyConnectFailure,
  reachesHomeNetwork,
  reachesThisMac,
  startEgressProxy,
} from './egress-proxy';

type Resolved = { address: string; family: number }[];

const network = vi.hoisted(() => ({
  /** What a name resolves to, or null for the machine's own resolver. */
  resolve: null as ((name: string) => Resolved) | null,
  /** Addresses of this Mac beside its real ones, each with the length of its network's prefix. */
  own: [] as string[],
}));

/** An address no machine has: a connection to it is carried to 127.0.0.1, where the test servers listen. */
const REMOTE = '192.0.2.10';

vi.mock('node:os', async (importOriginal) => {
  const os = await importOriginal<typeof Os>();
  return {
    ...os,
    networkInterfaces: () => ({
      ...os.networkInterfaces(),
      test0: network.own.map((cidr) => ({
        address: cidr.split('/')[0],
        family: cidr.includes(':') ? 'IPv6' : 'IPv4',
        cidr,
      })),
    }),
  };
});
vi.mock('node:dns', async (importOriginal) => {
  const dns = await importOriginal<typeof Dns>();
  return {
    ...dns,
    lookup: (
      name: string,
      options: { all?: boolean },
      callback: (...args: unknown[]) => void,
    ) => {
      if (network.resolve === null) {
        dns.lookup(name, options as { all: true }, callback);
        return;
      }
      const found = network.resolve(name);
      if (options.all) {
        callback(null, found);
      } else {
        callback(null, found[0]!.address, found[0]!.family);
      }
    },
  };
});

const carried = vi.hoisted(() => <T>(options: T): T => {
  const { lookup } = options as { lookup?: LookupFunction };
  if (lookup === undefined) {
    return options;
  }
  const local = (address: string): string =>
    address === '192.0.2.10' ? '127.0.0.1' : address;
  const carry: LookupFunction = (name, asked, callback) =>
    lookup(name, asked, (error, address, family) =>
      callback(
        error,
        Array.isArray(address)
          ? address.map((each) => ({
              ...each,
              address: local(each.address),
            }))
          : address && local(address),
        family,
      ),
    );
  return { ...options, lookup: carry };
});

vi.mock('node:net', async (importOriginal) => {
  const net = await importOriginal<typeof Net>();
  return {
    ...net,
    connect: (options: never, ...rest: never[]) =>
      net.connect(carried(options), ...rest),
  };
});

vi.mock('node:http', async (importOriginal) => {
  const http = await importOriginal<typeof Http>();
  return {
    ...http,
    request: (options: never, ...rest: never[]) =>
      http.request(carried(options), ...rest),
  };
});

const listen = async <T extends HttpServer | TcpServer>(
  server: T,
): Promise<number> => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
};

const closeServer = (server: HttpServer | TcpServer): Promise<void> =>
  new Promise((resolve) => {
    if ('closeAllConnections' in server) {
      server.closeAllConnections();
    }
    server.close(() => resolve());
  });

const bindsOn = (
  server: TcpServer,
  port: number,
  host: string,
): Promise<boolean> =>
  new Promise((resolve) => {
    const onError = (): void => {
      server.off('listening', onListening);
      resolve(false);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve(true);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });

const PORTS_BELOW_EPHEMERAL = { from: 20000, to: 30000 };

/** A port-0 server elsewhere in the suite can hold the same number on 127.0.0.1, which the proxy tries before ::1; ports below the ephemeral range are never handed out for port 0. */
const listenOnV6Only = async (server: TcpServer): Promise<number> => {
  const { from, to } = PORTS_BELOW_EPHEMERAL;
  for (let port = from; port < to; port++) {
    const v4Probe = createTcpServer();
    if (!(await bindsOn(v4Probe, port, '127.0.0.1'))) {
      continue;
    }
    await closeServer(v4Probe);
    if (await bindsOn(server, port, '::1')) {
      return port;
    }
  }
  throw new Error(`no port in ${from}-${to} is free on both 127.0.0.1 and ::1`);
};

const closedPort = async (): Promise<number> => {
  const server = createTcpServer();
  const port = await listen(server);
  await closeServer(server);
  return port;
};

/** Sends a CONNECT and resolves with the status line and what followed it. */
const sendConnect = (
  proxyPort: number,
  authority: string,
  headers = '',
): Promise<{ socket: Socket; head: string; rest: string }> =>
  new Promise((resolve, reject) => {
    const socket = connect(proxyPort, '127.0.0.1');
    let received = '';
    socket.on('error', reject);
    socket.on('data', function onData(chunk: Buffer) {
      received += chunk.toString('latin1');
      const end = received.indexOf('\r\n\r\n');
      if (end === -1) {
        return;
      }
      socket.off('data', onData);
      resolve({
        socket,
        head: received.slice(0, end),
        rest: received.slice(end + 4),
      });
    });
    socket.on('close', () => {
      if (!received.includes('\r\n\r\n')) {
        resolve({ socket, head: received, rest: '' });
      }
    });
    socket.write(
      `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n${headers}\r\n`,
    );
  });

const echoThrough = (socket: Socket, text: string): Promise<string> =>
  new Promise((resolve) => {
    socket.once('data', (chunk: Buffer) => resolve(chunk.toString()));
    socket.write(text);
  });

describe('egress proxy, over real sockets', () => {
  let proxy: EgressProxy;
  let echo: TcpServer;
  let echoPort: number;
  let origin: HttpServer;
  let originPort: number;
  let originHits: { url: string | undefined; headers: IncomingHttpHeaders }[];
  const sockets: Socket[] = [];

  beforeEach(async () => {
    proxy = await startEgressProxy();
    echo = createTcpServer((socket) => {
      socket.on('error', () => socket.destroy());
      socket.pipe(socket);
    });
    echoPort = await listen(echo);
    originHits = [];
    origin = createHttpServer((req: IncomingMessage, res) => {
      originHits.push({ url: req.url, headers: req.headers });
      res.setHeader('Set-Cookie', ['a=1', 'b=2']);
      res.setHeader('Content-Type', 'text/plain');
      res.end(`origin saw ${req.url}`);
    });
    originPort = await listen(origin);
  });

  afterEach(async () => {
    for (const socket of sockets.splice(0)) {
      socket.destroy();
    }
    await proxy.close();
    await closeServer(echo);
    await closeServer(origin);
  });

  it('tunnels CONNECT to a loopback target', async () => {
    const tunnel = await sendConnect(proxy.port, `127.0.0.1:${echoPort}`);
    sockets.push(tunnel.socket);

    expect(tunnel.head).toMatch(/^HTTP\/1\.1 200 /);
    expect(await echoThrough(tunnel.socket, 'ping through the tunnel')).toBe(
      'ping through the tunnel',
    );
  });

  it('forwards an absolute-form GET', async () => {
    const answer = await new Promise<{
      status: number | undefined;
      body: string;
      setCookie: string[] | undefined;
    }>((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: proxy.port,
          path: `http://127.0.0.1:${originPort}/hello?x=1`,
          headers: {
            Host: `127.0.0.1:${originPort}`,
            'Proxy-Connection': 'keep-alive',
            'X-Kept': 'yes',
          },
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => (body += chunk));
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              body,
              setCookie: res.headers['set-cookie'],
            }),
          );
        },
      );
      req.on('error', reject);
      req.end();
    });

    expect(answer.status).toBe(200);
    expect(answer.body).toBe('origin saw /hello?x=1');
    expect(answer.setCookie).toEqual(['a=1', 'b=2']);
    expect(originHits).toHaveLength(1);
    expect(originHits[0]!.headers['x-kept']).toBe('yes');
    expect(originHits[0]!.headers['proxy-connection']).toBeUndefined();
  });

  it('forwards a request body to the origin', async () => {
    const received = new Promise<string>((resolve) => {
      origin.removeAllListeners('request');
      origin.on('request', (req, res) => {
        let body = '';
        req.setEncoding('utf8');
        req.on('data', (chunk: string) => (body += chunk));
        req.on('end', () => {
          res.end();
          resolve(body);
        });
      });
    });
    const req = request({
      host: '127.0.0.1',
      port: proxy.port,
      method: 'POST',
      path: `http://127.0.0.1:${originPort}/submit`,
      headers: { Host: `127.0.0.1:${originPort}` },
    });
    req.on('error', () => undefined);
    req.end('field=value');

    expect(await received).toBe('field=value');
  });

  it('refuses an origin-form request with 400 and never reaches the target', async () => {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      get(
        {
          host: '127.0.0.1',
          port: proxy.port,
          path: '/hello',
          headers: { Host: `127.0.0.1:${originPort}` },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        },
      ).on('error', reject);
    });

    expect(status).toBe(400);
    expect(originHits).toEqual([]);
  });

  it('maps *.localhost to 127.0.0.1', async () => {
    for (const name of ['app.localhost', 'a.b.localhost', 'localhost']) {
      const tunnel = await sendConnect(proxy.port, `${name}:${echoPort}`);
      sockets.push(tunnel.socket);

      expect(tunnel.head, name).toMatch(/^HTTP\/1\.1 200 /);
      expect(await echoThrough(tunnel.socket, name), name).toBe(name);
    }
  });

  it('reaches a localhost stand that listens on ::1 only', async () => {
    const v6 = createTcpServer((socket) => {
      socket.on('error', () => socket.destroy());
      socket.pipe(socket);
    });
    const v6Port = await listenOnV6Only(v6);
    const tunnel = await sendConnect(proxy.port, `localhost:${v6Port}`);
    try {
      expect(tunnel.head).toMatch(/^HTTP\/1\.1 200 /);
      expect(await echoThrough(tunnel.socket, 'v6')).toBe('v6');
    } finally {
      tunnel.socket.destroy();
      await proxy.close();
      await closeServer(v6);
      proxy = await startEgressProxy();
    }
  });

  it('tunnels CONNECT to port 80, which a URL drops as the default', async () => {
    const tunnel = await sendConnect(proxy.port, 'localhost:80');
    sockets.push(tunnel.socket);

    expect(tunnel.head).not.toMatch(/^HTTP\/1\.1 400 /);
  });

  it('maps *.localhost to 127.0.0.1 for a forwarded http request too', async () => {
    const body = await new Promise<string>((resolve, reject) => {
      get(
        {
          host: '127.0.0.1',
          port: proxy.port,
          path: `http://dev.localhost:${originPort}/page`,
          headers: { Host: `dev.localhost:${originPort}` },
        },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => (text += chunk));
          res.on('end', () => resolve(text));
        },
      ).on('error', reject);
    });

    expect(body).toBe('origin saw /page');
    expect(originHits[0]!.headers.host).toBe(`dev.localhost:${originPort}`);
  });

  it('answers 502 when the CONNECT target refuses', async () => {
    const port = await closedPort();

    const refused = await sendConnect(proxy.port, `127.0.0.1:${port}`);
    sockets.push(refused.socket);

    expect(refused.head).toMatch(/^HTTP\/1\.1 502 /);
    if (!refused.socket.closed) {
      await once(refused.socket, 'close');
    }
    expect(refused.socket.closed).toBe(true);
  });

  it('answers 502 to a forwarded request whose target refuses', async () => {
    const port = await closedPort();

    const answer = await new Promise<{
      status: number | undefined;
      reason: string | undefined;
    }>((resolve, reject) => {
      get(
        {
          host: '127.0.0.1',
          port: proxy.port,
          path: `http://127.0.0.1:${port}/`,
          headers: { Host: `127.0.0.1:${port}` },
        },
        (res) => {
          res.resume();
          res.on('end', () =>
            resolve({ status: res.statusCode, reason: res.statusMessage }),
          );
        },
      ).on('error', reject);
    });

    expect(answer).toEqual({
      status: 502,
      reason: `${PROXY_CONNECT_FAILED}connect ECONNREFUSED 127.0.0.1:${port}`,
    });
    expect(proxyConnectFailure(answer.status ?? 0, answer.reason ?? '')).toBe(
      `connect ECONNREFUSED 127.0.0.1:${port}`,
    );
  });

  it('says why a localhost dev server that is not running did not answer', async () => {
    const port = await closedPort();

    const answer = await new Promise<{ status: number; reason: string }>(
      (resolve, reject) => {
        get(
          {
            host: '127.0.0.1',
            port: proxy.port,
            path: `http://localhost:${port}/`,
            headers: { Host: `localhost:${port}` },
          },
          (res) => {
            res.resume();
            res.on('end', () =>
              resolve({
                status: res.statusCode ?? 0,
                reason: res.statusMessage ?? '',
              }),
            );
          },
        ).on('error', reject);
      },
    );

    expect(proxyConnectFailure(answer.status, answer.reason)).toContain(
      `ECONNREFUSED 127.0.0.1:${port}`,
    );
  });

  it('counts its 502 with no cause as a failure once Chromium has trimmed the phrase', () => {
    expect(proxyConnectFailure(502, PROXY_CONNECT_FAILED.trimEnd())).toBe(
      'the connection failed',
    );
  });

  it('remembers why a tunnel could not be opened until one to that address opens', async () => {
    const port = await closedPort();
    const url = `https://localhost:${port}/app?x=1`;
    expect(proxy.tunnelFailure(url)).toBeNull();

    sockets.push((await sendConnect(proxy.port, `localhost:${port}`)).socket);

    expect(proxy.tunnelFailure(url)).toContain(
      `ECONNREFUSED 127.0.0.1:${port}`,
    );
    expect(proxy.tunnelFailure(`https://127.0.0.1:${port}/`)).toBeNull();

    const server = createTcpServer((socket) => socket.destroy());
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    try {
      sockets.push((await sendConnect(proxy.port, `localhost:${port}`)).socket);
      expect(proxy.tunnelFailure(url)).toBeNull();
    } finally {
      await closeServer(server);
    }
  });

  it("does not pass on a site's reason phrase that mimics the proxy's failure", async () => {
    const mimic = createHttpServer((_req, res) => {
      res.writeHead(502, `${PROXY_CONNECT_FAILED}forged`);
      res.end('site body');
    });
    const mimicPort = await listen(mimic);
    try {
      const answer = await new Promise<{
        status: number | undefined;
        reason: string | undefined;
      }>((resolve, reject) => {
        get(
          {
            host: '127.0.0.1',
            port: proxy.port,
            path: `http://127.0.0.1:${mimicPort}/`,
            headers: { Host: `127.0.0.1:${mimicPort}` },
          },
          (res) => {
            res.resume();
            res.on('end', () =>
              resolve({ status: res.statusCode, reason: res.statusMessage }),
            );
          },
        ).on('error', reject);
      });

      expect(answer).toEqual({ status: 502, reason: 'Bad Gateway' });
      expect(
        proxyConnectFailure(answer.status ?? 0, answer.reason ?? ''),
      ).toBeNull();
    } finally {
      await closeServer(mimic);
    }
  });

  it('passes on a site whose reason phrase holds a control character', async () => {
    const site = createTcpServer((socket) => {
      socket.on('error', () => undefined);
      socket.once('data', () =>
        socket.end(
          'HTTP/1.1 200 O\u0001K\r\nContent-Length: 2\r\nConnection: close\r\n\r\nhi',
        ),
      );
    });
    const sitePort = await listen(site);
    try {
      const reason = await new Promise<string | undefined>(
        (resolve, reject) => {
          get(
            {
              host: '127.0.0.1',
              port: proxy.port,
              path: `http://127.0.0.1:${sitePort}/`,
              headers: { Host: `127.0.0.1:${sitePort}` },
            },
            (res) => {
              res.resume();
              res.on('end', () => resolve(res.statusMessage));
            },
          ).on('error', reject);
        },
      );

      expect(reason).toBe('O K');
    } finally {
      await closeServer(site);
    }
  });

  it("reads no proxy failure from a site's own response", () => {
    expect(proxyConnectFailure(502, 'Bad Gateway')).toBeNull();
    expect(
      proxyConnectFailure(500, `${PROXY_CONNECT_FAILED}connect ECONNREFUSED`),
    ).toBeNull();
    expect(proxyConnectFailure(200, 'OK')).toBeNull();
  });

  it('answers 400 to a CONNECT with no port', async () => {
    const bad = await sendConnect(proxy.port, 'example.com');
    sockets.push(bad.socket);

    expect(bad.head).toMatch(/^HTTP\/1\.1 400 /);
  });

  it('close() destroys open tunnels', async () => {
    const tunnel = await sendConnect(proxy.port, `127.0.0.1:${echoPort}`);
    sockets.push(tunnel.socket);
    expect(await echoThrough(tunnel.socket, 'up')).toBe('up');

    const closed = once(tunnel.socket, 'close');
    await proxy.close();
    await closed;

    expect(tunnel.socket.destroyed).toBe(true);
  });
});

describe('egress proxy of the chats on another computer, over real sockets', () => {
  let proxy: EgressProxy;
  let there: HttpServer;
  let asked: number[];

  const get502 = (address: string): Promise<{ status: number; said: string }> =>
    new Promise((resolve, reject) => {
      get({ host: '127.0.0.1', port: proxy.port, path: address }, (answer) => {
        let body = '';
        answer.on('data', (chunk: Buffer) => (body += chunk.toString()));
        answer.on('end', () =>
          resolve({
            status: answer.statusCode ?? 0,
            said: body || (answer.statusMessage ?? ''),
          }),
        );
      }).on('error', reject);
    });

  beforeEach(async () => {
    asked = [];
    there = createHttpServer((req, res) => res.end(`there: ${req.url}`));
    const port = await listen(there);
    proxy = await startEgressProxy({
      elsewhere: (wanted) => {
        asked.push(wanted);
        return connect(port, '127.0.0.1');
      },
    });
  });

  afterEach(async () => {
    network.resolve = null;
    network.own = [];
    await proxy.close();
    await closeServer(there);
  });

  it.each([
    'localhost',
    'app.localhost',
    '127.0.0.1',
    '127.8.8.8',
    '0.0.0.0',
    '[::1]',
  ])('leads %s to that computer, and never to this Mac', async (host) => {
    const here = createHttpServer((_req, res) => res.end('this Mac'));
    const port = await listen(here);
    const address = `http://${host}:${port}/page`;

    expect(await get502(address)).toEqual({
      status: 200,
      said: 'there: /page',
    });
    const tunnel = await sendConnect(proxy.port, `${host}:${port}`);
    tunnel.socket.destroy();
    await closeServer(here);

    expect(tunnel.head).toMatch(/^HTTP\/1\.1 200 /);
    expect(asked).toEqual([port, port]);
    expect(proxy.leadsElsewhere(address)).toBe(true);
  });

  it('refuses a name that resolves to this Mac, and opens any other site from here', async () => {
    const here = createHttpServer((_req, res) => res.end('a site'));
    const port = await listen(here);
    network.resolve = (name) => [
      { address: name === 'rebound.test' ? '127.0.0.1' : REMOTE, family: 4 },
    ];

    expect((await get502(`http://rebound.test:${port}/`)).status).toBe(502);
    expect(await get502(`http://site.test:${port}/`)).toEqual({
      status: 200,
      said: 'a site',
    });
    await closeServer(here);

    expect(asked).toEqual([]);
    expect(proxy.leadsElsewhere('https://site.test/')).toBe(false);
  });

  it.each([
    '192.168.1.1',
    '10.0.0.5',
    '172.20.0.2',
    '169.254.169.254',
    '100.100.0.7',
    '[fe80::1]',
    '[fd00::7]',
    '[::ffff:192.168.1.1]',
    '[2001:db8::99]',
  ])(
    'opens %s neither as a page nor as a tunnel, and says so',
    async (host) => {
      network.own = ['2001:db8::99/128'];

      const { status, said } = await get502(`http://${host}:8080/`);
      const tunnel = await sendConnect(proxy.port, `${host}:8080`);
      tunnel.socket.destroy();

      expect(proxyConnectFailure(status, said)).toContain('home network');
      expect(tunnel.head).toMatch(/^HTTP\/1\.1 502 /);
      expect(proxy.tunnelFailure(`https://${host}:8080/`)).toContain(
        'home network',
      );
      expect(asked).toEqual([]);
    },
  );

  it('opens no name that has an address of the home network, whatever else it has', async () => {
    network.resolve = () => [
      { address: REMOTE, family: 4 },
      { address: '192.168.1.1', family: 4 },
    ];

    const { status, said } = await get502('http://printer.test:8080/');

    expect(proxyConnectFailure(status, said)).toContain('home network');
  });

  it('says that nothing answered when the port there is not served', async () => {
    await closeServer(there);
    there = createHttpServer();
    there.on('connection', (socket: Socket) => socket.destroy());
    const port = await listen(there);
    await proxy.close();
    proxy = await startEgressProxy({
      elsewhere: () => connect(port, '127.0.0.1'),
    });

    const { status, said } = await get502('http://localhost:3000/');
    expect(proxyConnectFailure(status, said)).toBe(
      'nothing answered on this port',
    );
  });
});

describe('reachesHomeNetwork', () => {
  it.each([REMOTE, '1.1.1.1', '2606:4700::1111', '::ffff:1.1.1.1'])(
    'does not hold for %s',
    (address) => {
      expect(reachesHomeNetwork(address)).toBe(false);
    },
  );

  it.each([
    ['2001:db8:1:2:aaaa::7/64', '2001:db8:1:2:bbbb::9', '2001:db8:1:3::9'],
    ['203.0.113.7/28', '203.0.113.12', '203.0.113.20'],
    ['203.0.113.7/28', '::ffff:203.0.113.12', '::ffff:203.0.113.20'],
  ])(
    'with this Mac at %s holds for its neighbour %s and not for %s',
    (own, neighbour, beyond) => {
      network.own = [own];

      expect(reachesHomeNetwork(neighbour)).toBe(true);
      expect(reachesHomeNetwork(beyond)).toBe(false);
    },
  );
});

describe('reachesThisMac', () => {
  it.each([
    '127.0.0.1',
    '127.200.0.9',
    '0.0.0.0',
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:0.0.0.0',
    '::127.0.0.1',
    '::1%lo0',
    'not an address',
  ])('holds for %s', (address) => {
    expect(reachesThisMac(address)).toBe(true);
  });

  it.each([
    '192.0.2.10',
    '10.0.0.5',
    '192.168.1.20',
    '::ffff:192.0.2.10',
    '2001:db8::1',
    'fe80::2%en0',
  ])('does not hold for %s', (address) => {
    expect(reachesThisMac(address)).toBe(false);
  });
});

describe('egress proxy with an allow list, over real sockets', () => {
  const PAGE = 'User-Agent: Chrome\r\n';
  let proxy: EgressProxy;
  let echo: TcpServer;
  let echoPort: number;
  let reached: number;
  let resolved: string[];
  let admit: ReturnType<typeof vi.fn<AdmitTarget>>;
  const sockets: Socket[] = [];

  const open = async (authority: string, headers = PAGE) => {
    const tunnel = await sendConnect(proxy.port, authority, headers);
    sockets.push(tunnel.socket);
    return tunnel;
  };

  beforeEach(async () => {
    resolved = [];
    network.resolve = (name) => {
      resolved.push(name);
      return [{ address: REMOTE, family: 4 }];
    };
    admit = vi.fn<AdmitTarget>(async () => true);
    proxy = await startEgressProxy({ admit });
    reached = 0;
    echo = createTcpServer((socket) => {
      reached += 1;
      socket.on('error', () => socket.destroy());
      socket.pipe(socket);
    });
    echoPort = await listen(echo);
  });

  afterEach(async () => {
    vi.useRealTimers();
    network.resolve = null;
    for (const socket of sockets.splice(0)) {
      socket.destroy();
    }
    await proxy.close();
    await closeServer(echo);
  });

  it('tunnels to an admitted site, asked about by its name and port', async () => {
    const tunnel = await open(`Site.Test.:${echoPort}`);

    expect(tunnel.head).toMatch(/^HTTP\/1\.1 200 /);
    expect(await echoThrough(tunnel.socket, 'hello')).toBe('hello');
    expect(admit.mock.calls.map(([host, port]) => [host, port])).toEqual([
      ['site.test', echoPort],
    ]);
  });

  it('refuses a CONNECT without a User-Agent, which is WebRTC’s, to an admitted site too', async () => {
    const tunnel = await open(`site.test:${echoPort}`, '');

    expect(tunnel.head).toMatch(/^HTTP\/1\.1 403 /);
    expect(resolved).toEqual([]);
    expect(reached).toBe(0);
  });

  it.each<[string, AdmitTarget]>([
    ['is not admitted', async () => false],
    ['could not be asked about', () => Promise.reject(new Error('no daemon'))],
  ])(
    'refuses a site that %s and never resolves its name',
    async (_case, answer) => {
      admit.mockImplementation(answer);

      const tunnel = await open(`site.test:${echoPort}`);

      expect(tunnel.head).toMatch(/^HTTP\/1\.1 403 /);
      expect(resolved).toEqual([]);
      expect(reached).toBe(0);
    },
  );

  it('refuses a site nobody answered about in time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const asked = new Promise<AbortSignal>((resolve) => {
      admit.mockImplementation((_host, _port, signal) => {
        resolve(signal);
        return new Promise<boolean>(() => {
          /* never answers */
        });
      });
    });
    const tunnel = open(`site.test:${echoPort}`);
    const signal = await asked;

    vi.advanceTimersByTime(ADMIT_TIMEOUT_MS);

    expect((await tunnel).head).toMatch(/^HTTP\/1\.1 403 /);
    expect(signal.aborted).toBe(true);
    expect(resolved).toEqual([]);
  });

  it.each<[string, Resolved]>([
    ['127.0.0.1', [{ address: '127.0.0.1', family: 4 }]],
    [
      'an IPv4-mapped loopback address',
      [{ address: '::ffff:127.0.0.1', family: 6 }],
    ],
    [
      'loopback beside a public address',
      [
        { address: REMOTE, family: 4 },
        { address: '127.0.0.1', family: 4 },
      ],
    ],
  ])('refuses an admitted name that resolves to %s', async (_case, answer) => {
    network.resolve = () => answer;

    const tunnel = await open(`site.test:${echoPort}`);

    expect(tunnel.head).toMatch(/^HTTP\/1\.1 502 /);
    expect(reached).toBe(0);
  });

  it.each(['127.0.0.1', '[::ffff:127.0.0.1]', '0x7f.1', 'localhost'])(
    'refuses %s even when it is admitted',
    async (host) => {
      const tunnel = await open(`${host}:${echoPort}`);

      expect(tunnel.head).toMatch(/^HTTP\/1\.1 (403|502) /);
      expect(reached).toBe(0);
    },
  );

  it('connects to the very answer it judged, not to a second one', async () => {
    const answers = [REMOTE, '127.0.0.1'];
    network.resolve = (name) => {
      resolved.push(name);
      return [{ address: answers.shift()!, family: 4 }];
    };

    const tunnel = await open(`site.test:${echoPort}`);

    expect(tunnel.head).toMatch(/^HTTP\/1\.1 200 /);
    expect(resolved).toEqual(['site.test']);
  });

  it('cuts an open tunnel once its site is no longer admitted, and leaves the others', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const removed = await open(`removed.test:${echoPort}`);
    const kept = await open(`kept.test:${echoPort}`);
    expect(await echoThrough(removed.socket, 'up')).toBe('up');
    const cut = once(removed.socket, 'close');
    admit.mockImplementation(async (host) => host === 'kept.test');

    vi.advanceTimersByTime(ADMIT_RECHECK_MS);
    await cut;

    expect(await echoThrough(kept.socket, 'still up')).toBe('still up');
  });

  describe('for a plain http site', () => {
    let origin: HttpServer;
    let originPort: number;
    let hits: string[];

    beforeEach(async () => {
      hits = [];
      origin = createHttpServer((req, res) => {
        hits.push(req.url ?? '');
        if (req.url === '/stream') {
          res.write('first');
        } else {
          res.end('site data');
        }
      });
      originPort = await listen(origin);
    });

    afterEach(async () => {
      await closeServer(origin);
    });

    /** A GET sent on `socket`, answered with what the proxy wrote back first. */
    const ask = async (socket: Socket, path: string): Promise<string> => {
      const answer = once(socket, 'data');
      socket.write(
        `GET http://site.test:${originPort}${path} HTTP/1.1\r\nHost: site.test:${originPort}\r\n\r\n`,
      );
      return String((await answer)[0]);
    };

    const client = async (): Promise<Socket> => {
      const socket = connect({ port: proxy.port, host: '127.0.0.1' });
      sockets.push(socket);
      await once(socket, 'connect');
      return socket;
    };

    it('asks about every request of a connection kept open', async () => {
      const socket = await client();
      expect(await ask(socket, '/one')).toMatch(/^HTTP\/1\.1 200 /);
      admit.mockImplementation(async () => false);
      resolved = [];

      expect(await ask(socket, '/two')).toMatch(/^HTTP\/1\.1 403 /);

      expect(hits).toEqual(['/one']);
      expect(resolved).toEqual([]);
    });

    it('refuses a name that resolves to loopback', async () => {
      network.resolve = () => [{ address: '127.0.0.1', family: 4 }];

      expect(await ask(await client(), '/one')).toMatch(/^HTTP\/1\.1 502 /);
      expect(hits).toEqual([]);
    });

    it('cuts an answer still arriving once the site is no longer admitted', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const socket = await client();
      expect(await ask(socket, '/stream')).toMatch(/^HTTP\/1\.1 200 /);
      const cut = once(socket, 'close');
      admit.mockImplementation(async () => false);

      vi.advanceTimersByTime(ADMIT_RECHECK_MS);

      await cut;
      expect(socket.destroyed).toBe(true);
    });
  });
});
