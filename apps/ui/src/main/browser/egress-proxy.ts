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
  BlockList,
  connect,
  isIP,
  type LookupFunction,
  type Server,
  Socket,
} from 'node:net';
import { networkInterfaces } from 'node:os';
import type { Duplex } from 'node:stream';

import { isLoopbackAddress } from '../../shared/loopback-address';

export interface EgressProxy {
  port: number;
  /** Why the last tunnel to an https address could not be opened, or null when it opened. */
  tunnelFailure(url: string): string | null;
  /** Whether the address leads elsewhere by this proxy than by any other browser of this Mac. */
  leadsElsewhere(url: string): boolean;
  close(): Promise<void>;
}

/**
 * Whether a connection to a host and port may be opened. A rejection is a
 * refusal, and so is no answer once `signal` trips.
 */
export type AdmitTarget = (
  host: string,
  port: number,
  signal: AbortSignal,
) => Promise<boolean>;

/** A connection to that port of another computer's own, for a chat whose `localhost` is there. */
export type DialElsewhere = (port: number) => Socket;

export interface EgressProxyOptions {
  admit?: AdmitTarget;
  elsewhere?: DialElsewhere;
}

/** How long an admission may take before it counts as a refusal. */
export const ADMIT_TIMEOUT_MS = 2_000;
/** How often the targets of open connections are asked about again. */
export const ADMIT_RECHECK_MS = 10_000;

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
const FORBIDDEN = 'HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n';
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

/** Loopback and the unspecified addresses, which reach this Mac; an IPv4 rule holds for its IPv4-mapped form too. */
const thisMac = new BlockList();
thisMac.addSubnet('127.0.0.0', 8, 'ipv4');
thisMac.addSubnet('0.0.0.0', 8, 'ipv4');
thisMac.addSubnet('::', 96, 'ipv6');

/** Whether `address` reaches this Mac itself; text that is no address counts as one that does. */
export function reachesThisMac(address: string): boolean {
  const bare = address.split('%', 1)[0] ?? '';
  const version = isIP(bare);
  return version === 0 || thisMac.check(bare, version === 6 ? 'ipv6' : 'ipv4');
}

/**
 * Every address that is not of the public internet. TWIN: `BLOCKED` in the
 * daemon's `remote-image.ts`. NAT64, 6to4 and Teredo carry an IPv4 address a
 * gateway may translate to a private one, so they are refused whole.
 */
const notPublic = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  notPublic.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['2001::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  notPublic.addSubnet(network, prefix, 'ipv6');
}

/**
 * Whether `address` is this Mac's own or of a network it stands in: a home
 * with IPv6 gives each of its devices an address of the public internet.
 */
export function reachesHomeNetwork(address: string): boolean {
  const bare = address.split('%', 1)[0] ?? '';
  const version = isIP(bare);
  if (version === 0) {
    return true;
  }
  const family = version === 6 ? 'ipv6' : 'ipv4';
  const own = new BlockList();
  for (const ours of Object.values(networkInterfaces()).flatMap(
    (found) => found ?? [],
  )) {
    const itsFamily = ours.family === 'IPv6' ? 'ipv6' : 'ipv4';
    const prefix = Number(ours.cidr?.split('/')[1] ?? Number.NaN);
    if (Number.isInteger(prefix)) {
      own.addSubnet(ours.address, prefix, itsFamily);
    } else {
      own.addAddress(ours.address, itsFamily);
    }
  }
  return notPublic.check(bare, family) || own.check(bare, family);
}

/**
 * {@link resolveName} that refuses a name with any address `isRefused` names.
 * `connect` dials the very answer judged here, so a name cannot be resolved to
 * something else between the check and the connection.
 */
function resolveBut(
  isRefused: (address: string) => boolean,
  why: (hostname: string) => string,
): LookupFunction {
  return (hostname, options, callback) => {
    resolveName(hostname, options, (error, address, family) => {
      const addresses = Array.isArray(address)
        ? address.map((entry) => entry.address)
        : [address];
      if (error === null && addresses.some(isRefused)) {
        callback(new Error(why(hostname)), address, family);
        return;
      }
      callback(error, address, family);
    });
  };
}

const resolveOutside = resolveBut(
  reachesThisMac,
  (hostname) => `${hostname} resolves to this Mac`,
);

const AT_HOME =
  'a chat on a server does not open addresses of this Mac or of its home network';
const resolvePublic = resolveBut(reachesHomeNetwork, () => AT_HOME);

type Dial = (target: ConnectTarget) => Socket;

/** `localhost` leads to the other computer, and nothing else a page there names may lead to this Mac or its home network. */
function dialAway(
  { host, port }: ConnectTarget,
  elsewhere: DialElsewhere,
): Socket {
  const isHere =
    isIP(host) === 0 ? isLocalhostName(host) : reachesThisMac(host);
  if (isHere) {
    return elsewhere(port);
  }
  if (isIP(host) !== 0 && reachesHomeNetwork(host)) {
    const refused = new Socket();
    setImmediate(() => refused.destroy(new Error(AT_HOME)));
    return refused;
  }
  return connect({ host, port, lookup: resolvePublic });
}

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

interface HeldConnection {
  target: ConnectTarget;
  cut: () => void;
}

/** Admits each connection of a gated proxy, and cuts the open ones whose target is no longer admitted. */
class AdmissionGate {
  private readonly held = new Set<HeldConnection>();
  private recheck: NodeJS.Timeout | null = null;

  constructor(private readonly admit: AdmitTarget) {}

  /** The release of an admitted connection, or null when it is refused. */
  async enter(
    target: ConnectTarget,
    cut: () => void,
  ): Promise<(() => void) | null> {
    if (isIP(target.host) !== 0 && reachesThisMac(target.host)) {
      return null;
    }
    if (!(await this.admits(target))) {
      return null;
    }
    const connection: HeldConnection = { target, cut };
    this.held.add(connection);
    this.recheck ??= setInterval(
      () => void this.cutRefused(),
      ADMIT_RECHECK_MS,
    ).unref();
    return () => {
      this.held.delete(connection);
      if (this.held.size === 0) {
        this.stop();
      }
    };
  }

  stop(): void {
    if (this.recheck !== null) {
      clearInterval(this.recheck);
      this.recheck = null;
    }
  }

  private async cutRefused(): Promise<void> {
    const byTarget = new Map<string, HeldConnection[]>();
    for (const connection of this.held) {
      const { host, port } = connection.target;
      const key = `${host}:${port}`;
      byTarget.set(key, [...(byTarget.get(key) ?? []), connection]);
    }
    await Promise.all(
      [...byTarget.values()].map(async (connections) => {
        if (!(await this.admits(connections[0]!.target))) {
          for (const connection of connections) {
            connection.cut();
          }
        }
      }),
    );
  }

  private async admits({ host, port }: ConnectTarget): Promise<boolean> {
    const asking = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        this.admit(host.toLowerCase().replace(/\.$/, ''), port, asking.signal),
        new Promise<false>((resolve) => {
          timer = setTimeout(() => {
            resolve(false);
            asking.abort();
          }, ADMIT_TIMEOUT_MS);
        }),
      ]);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * The only way a browser tab's traffic leaves the process: a loopback HTTP
 * proxy that tunnels CONNECT and forwards absolute-form `http://` requests.
 * Origin-form requests are refused so a page cannot use the proxy as a relay
 * to loopback services by naming a path.
 *
 * With `admit` it is the app window's allow-list proxy instead: every
 * connection is asked about before its name is resolved and again while it
 * stands, an address on this Mac is refused, and so is a CONNECT without a
 * `User-Agent`. That last one is WebRTC's (TURN over TCP), which no page policy
 * stops; a page's own requests and WebSockets carry the header.
 *
 * With `elsewhere` it is the proxy of the chats that work on another computer:
 * `localhost` is that computer's, and of the rest only the public internet is
 * open ({@link dialAway}).
 */
export function startEgressProxy({
  admit,
  elsewhere,
}: EgressProxyOptions = {}): Promise<EgressProxy> {
  const open = new Set<Socket>();
  const gate = admit === undefined ? null : new AdmissionGate(admit);
  const lookup = gate === null ? resolveName : resolveOutside;
  const dial: Dial =
    elsewhere === undefined
      ? ({ host, port }) => connect({ host, port, lookup })
      : (target) => dialAway(target, elsewhere);
  // ssh takes a connection before it knows whether the port there is served.
  const reasonOf = (error: Error): string =>
    elsewhere !== undefined &&
    (error as NodeJS.ErrnoException).code === 'ECONNRESET'
      ? 'nothing answered on this port'
      : connectErrorText(error);
  const failures = new TunnelFailures();
  const track = (socket: Socket): Socket => {
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    socket.on('error', () => socket.destroy());
    return socket;
  };

  const server: Server = createServer(
    (req: IncomingMessage, res: ServerResponse) => {
      const target = parseForwardTarget(req.url);
      if (target === null) {
        refuse(res, 400);
        return;
      }
      if (gate === null) {
        forward(target, req, res, track, dial, reasonOf);
        return;
      }
      void gate
        .enter(
          { host: bareHost(target.hostname), port: forwardPort(target) },
          () => res.destroy(),
        )
        .then((release) => {
          if (release === null) {
            refuse(res, 403);
          } else if (res.destroyed) {
            release();
          } else {
            res.once('close', release);
            forward(target, req, res, track, dial, reasonOf);
          }
        });
    },
  );
  server.on('connection', track);
  server.on('connect', (req: IncomingMessage, client: Duplex, head: Buffer) => {
    client.on('error', () => client.destroy());
    const target = parseConnectTarget(req.url);
    if (target === null) {
      refuseSocket(client, BAD_REQUEST);
      return;
    }
    if (gate === null) {
      tunnel(target, client, head, track, failures, dial);
      return;
    }
    if (!req.headers['user-agent']) {
      refuseSocket(client, FORBIDDEN);
      return;
    }
    void gate
      .enter(target, () => client.destroy())
      .then((release) => {
        if (release === null) {
          refuseSocket(client, FORBIDDEN);
        } else if (client.destroyed) {
          release();
        } else {
          client.once('close', release);
          tunnel(target, client, head, track, failures, dial);
        }
      });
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
        leadsElsewhere: (url) =>
          elsewhere !== undefined && isLoopbackAddress(url),
        close: () =>
          new Promise<void>((done) => {
            gate?.stop();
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
  target: ConnectTarget,
  client: Duplex,
  head: Buffer,
  track: (socket: Socket) => Socket,
  failures: TunnelFailures,
  dial: Dial,
): void {
  const upstream = track(dial(target));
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

function parseForwardTarget(address: string | undefined): URL | null {
  try {
    const target = new URL(address ?? '');
    return target.protocol === 'http:' ? target : null;
  } catch {
    return null;
  }
}

const forwardPort = (target: URL): number =>
  target.port === '' ? 80 : Number(target.port);

function forward(
  target: URL,
  req: IncomingMessage,
  res: ServerResponse,
  track: (socket: Socket) => Socket,
  dial: Dial,
  reasonOf: (error: Error) => string,
): void {
  const upstream = request({
    createConnection: (_options, opened) => {
      const socket = dial({
        host: bareHost(target.hostname),
        port: forwardPort(target),
      });
      const failed = (error: Error): void => opened(error, socket);
      socket.once('error', failed);
      socket.once('connect', () => {
        socket.off('error', failed);
        opened(null, socket);
      });
      return undefined;
    },
    path: `${target.pathname}${target.search}`,
    method: req.method,
    headers: forwardedHeaders(req.headers),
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
        `${PROXY_CONNECT_FAILED}${reasonOf(error).replace(/[^\x20-\x7e]/g, ' ')}`,
      );
    }
  });
  req.on('error', () => upstream.destroy());
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}

function refuse(
  res: ServerResponse,
  status: 400 | 403 | 502,
  reason?: string,
): void {
  res.writeHead(status, reason, { Connection: 'close' });
  res.end();
}
