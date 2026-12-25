import { lookup as dnsLookup } from 'node:dns';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  request,
  type ServerResponse,
} from 'node:http';
import {
  connect,
  type LookupFunction,
  type Server,
  type Socket,
} from 'node:net';
import type { Duplex } from 'node:stream';

export interface EgressProxy {
  port: number;
  /** Why the last tunnel to an https address could not be opened, or null when it opened. */
  tunnelFailure(url: string): string | null;
  close(): Promise<void>;
}

const LOOPBACK_ADDRESS = '127.0.0.1';
const LOOPBACK_ADDRESS_V6 = '::1';

const HOP_BY_HOP_HEADERS: ReadonlySet<string> = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

/** Opens the reason phrase of the 502 the proxy sends when it could not reach a site; the error follows it. */
export const PROXY_CONNECT_FAILED = 'Proxy could not connect: ';

const UNKNOWN_CONNECT_ERROR = 'the connection failed';

/** Chromium drops the spaces that end a reason phrase, so the opening is looked for without its own. */
const opensAsConnectFailure = (reason: string): boolean =>
  reason.startsWith(PROXY_CONNECT_FAILED.trimEnd());

/** The error behind a load that committed as the proxy's own 502, or null for any other response. */
export function proxyConnectFailure(
  httpResponseCode: number,
  httpStatusText: string,
): string | null {
  return httpResponseCode === 502 && opensAsConnectFailure(httpStatusText)
    ? httpStatusText.slice(PROXY_CONNECT_FAILED.length).trim() ||
        UNKNOWN_CONNECT_ERROR
    : null;
}

/** A name with several addresses fails with an AggregateError, whose own message is empty. */
function connectErrorText(error: Error): string {
  const cause: unknown =
    error instanceof AggregateError ? (error.errors[0] ?? error) : error;
  const text = cause instanceof Error ? cause.message : error.message;
  return text.trim() === '' ? UNKNOWN_CONNECT_ERROR : text;
}

const MAX_TUNNEL_FAILURES = 200;

/** The last failed tunnel of each target, which Chromium reports to the page without its reason. */
class TunnelFailures {
  private readonly reasons = new Map<string, string>();

  private static key(target: ConnectTarget): string {
    return `${target.host.toLowerCase()}:${target.port}`;
  }

  failed(target: ConnectTarget, reason: string): void {
    const key = TunnelFailures.key(target);
    this.reasons.delete(key);
    this.reasons.set(key, reason);
    const [oldest] = this.reasons.keys();
    if (this.reasons.size > MAX_TUNNEL_FAILURES && oldest !== undefined) {
      this.reasons.delete(oldest);
    }
  }

  opened(target: ConnectTarget): void {
    this.reasons.delete(TunnelFailures.key(target));
  }

  of(address: string): string | null {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return null;
    }
    return (
      this.reasons.get(
        TunnelFailures.key({
          host: bareHost(url.hostname),
          port: url.port === '' ? 443 : Number(url.port),
        }),
      ) ?? null
    );
  }
}

const BAD_GATEWAY = 'HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n';
const BAD_REQUEST = 'HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n';
const TUNNEL_ESTABLISHED = 'HTTP/1.1 200 Connection Established\r\n\r\n';

const isLocalhostName = (hostname: string): boolean => {
  const name = hostname.toLowerCase().replace(/\.$/, '');
  return name === 'localhost' || name.endsWith('.localhost');
};

const resolveName: LookupFunction = (hostname, options, callback) => {
  if (isLocalhostName(hostname)) {
    if (options.all) {
      callback(null, [
        { address: LOOPBACK_ADDRESS, family: 4 },
        { address: LOOPBACK_ADDRESS_V6, family: 6 },
      ]);
    } else {
      callback(null, LOOPBACK_ADDRESS, 4);
    }
    return;
  }
  dnsLookup(hostname, options, callback);
};

const bareHost = (hostname: string): string =>
  hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;

interface ConnectTarget {
  host: string;
  port: number;
}

function parseConnectTarget(
  authority: string | undefined,
): ConnectTarget | null {
  if (authority === undefined) {
    return null;
  }
  try {
    const url = new URL(`http://${authority}`);
    const port = Number(/:(\d{1,5})$/.exec(authority)?.[1] ?? Number.NaN);
    if (url.hostname === '' || !Number.isInteger(port) || port <= 0) {
      return null;
    }
    return { host: bareHost(url.hostname), port };
  } catch {
    return null;
  }
}

function forwardedHeaders(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const named = new Set(
    String(headers.connection ?? '')
      .split(',')
      .map((token) => token.trim().toLowerCase())
      .filter((token) => token !== ''),
  );
  const kept: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!HOP_BY_HOP_HEADERS.has(name) && !named.has(name)) {
      kept[name] = value;
    }
  }
  return kept;
}

function refuseSocket(socket: Duplex, response: string): void {
  if (socket.writable) {
    socket.end(response);
  } else {
    socket.destroy();
  }
}

/**
 * The only way a browser tab's traffic leaves the process: a loopback HTTP
 * proxy that tunnels CONNECT and forwards absolute-form `http://` requests.
 * Origin-form requests are refused so a page cannot use the proxy as a relay
 * to loopback services by naming a path.
 */
export function startEgressProxy(): Promise<EgressProxy> {
  const open = new Set<Socket>();
  const failures = new TunnelFailures();
  const track = (socket: Socket): Socket => {
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    socket.on('error', () => socket.destroy());
    return socket;
  };

  const server: Server = createServer(
    (req: IncomingMessage, res: ServerResponse) => {
      forward(req, res, track);
    },
  );
  server.on('connection', track);
  server.on('connect', (req: IncomingMessage, client: Duplex, head: Buffer) => {
    tunnel(req, client, head, track, failures);
  });
  server.on('clientError', (_error: Error, socket: Duplex) => {
    refuseSocket(socket, BAD_REQUEST);
  });

  return new Promise<EgressProxy>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK_ADDRESS, () => {
      server.removeListener('error', reject);
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('the egress proxy has no port'));
        return;
      }
      resolve({
        port: address.port,
        tunnelFailure: (url) => failures.of(url),
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            for (const socket of open) {
              socket.destroy();
            }
          }),
      });
    });
  });
}

function tunnel(
  req: IncomingMessage,
  client: Duplex,
  head: Buffer,
  track: (socket: Socket) => Socket,
  failures: TunnelFailures,
): void {
  client.on('error', () => client.destroy());
  const target = parseConnectTarget(req.url);
  if (target === null) {
    refuseSocket(client, BAD_REQUEST);
    return;
  }
  const upstream = track(
    connect({ host: target.host, port: target.port, lookup: resolveName }),
  );
  let established = false;
  upstream.once('connect', () => {
    established = true;
    failures.opened(target);
    client.write(TUNNEL_ESTABLISHED);
    if (head.length > 0) {
      upstream.write(head);
    }
    client.pipe(upstream);
    upstream.pipe(client);
    upstream.on('close', () => client.destroy());
    client.on('close', () => upstream.destroy());
  });
  upstream.once('error', (error) => {
    if (!established) {
      failures.failed(target, connectErrorText(error));
      refuseSocket(client, BAD_GATEWAY);
    }
  });
  client.on('close', () => upstream.destroy());
}

function forward(
  req: IncomingMessage,
  res: ServerResponse,
  track: (socket: Socket) => Socket,
): void {
  let target: URL;
  try {
    target = new URL(req.url ?? '');
  } catch {
    refuse(res, 400);
    return;
  }
  if (target.protocol !== 'http:') {
    refuse(res, 400);
    return;
  }
  const upstream = request({
    host: bareHost(target.hostname),
    port: target.port === '' ? 80 : Number(target.port),
    path: `${target.pathname}${target.search}`,
    method: req.method,
    headers: forwardedHeaders(req.headers),
    lookup: resolveName,
    agent: false,
  });
  upstream.on('socket', track);
  upstream.once('response', (answer) => {
    res.writeHead(
      answer.statusCode ?? 502,
      opensAsConnectFailure(answer.statusMessage ?? '')
        ? undefined
        : answer.statusMessage?.replace(/[^\t\x20-\x7e\x80-\xff]/g, ' '),
      forwardedHeaders(answer.headers),
    );
    answer.on('error', () => res.destroy());
    answer.pipe(res);
  });
  upstream.once('error', (error) => {
    if (res.headersSent) {
      res.destroy();
    } else {
      refuse(
        res,
        502,
        `${PROXY_CONNECT_FAILED}${connectErrorText(error).replace(/[^\x20-\x7e]/g, ' ')}`,
      );
    }
  });
  req.on('error', () => upstream.destroy());
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}

function refuse(res: ServerResponse, status: 400 | 502, reason?: string): void {
  res.writeHead(status, reason, { Connection: 'close' });
  res.end();
}
