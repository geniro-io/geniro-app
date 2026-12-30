import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer, request as httpRequest } from 'node:http';
import type { Socket } from 'node:net';
import { hostname, networkInterfaces } from 'node:os';
import { join, resolve as resolvePath, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';

import type { DaemonHandle } from '../../shared/contracts';
import {
  type PairingRefusal,
  REMOTE_ROUTE_BRIDGE,
  REMOTE_ROUTE_EVENTS,
  REMOTE_ROUTE_PAIR,
  REMOTE_ROUTE_PAIR_DEVICE,
  REMOTE_ROUTE_PREFIX,
  REMOTE_ROUTE_SESSION,
  REMOTE_SESSION_COOKIE,
  type RemoteDevice,
  type RemoteGatewayState,
} from '../../shared/remote';
import type { IpcRegistry } from '../ipc-registry';
import { answerRemotely } from './after-answer';
import {
  isArtifactMediaRequest,
  isPluginPageRequest,
} from './artifact-media-request';
import {
  createCompressor,
  encodedHeaders,
  hasBody,
  isCompressible,
  negotiateEncoding,
} from './compression';
import {
  type DaemonResponseTimeouts,
  type ProxiedUpgrade,
  proxyHttp,
  proxyUpgrade,
  responseTimeoutFor,
} from './daemon-proxy';
import type { DeviceRegistry, SignInAddress } from './device-registry';
import { hostnameOf, isAllowedHost } from './host-guard';
import { buildRemoteLinks, readBonjourName } from './net-links';
import type { Pairing } from './pairing';
import { REMOTE_PREFERRED_PORT } from './remote.types';
import { RemoteEvents } from './remote-events';
import {
  createRemoteRoutes,
  parseCookies,
  readJsonBody,
  type RouteRequest,
  type RouteResult,
  type SignedIn,
} from './remote-routes';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function contentTypeFor(path: string): string {
  const dot = path.lastIndexOf('.');
  if (dot === -1) {
    return 'application/octet-stream';
  }
  return CONTENT_TYPES[path.slice(dot)] ?? 'application/octet-stream';
}

/**
 * Where vite writes the build's content-hashed chunks. A file there never
 * changes under its name — a rebuild writes a NEW name — so it may be cached
 * for good, and a request for one that is missing is a stale page asking for
 * an old build, never a navigation.
 */
const HASHED_ASSETS_PREFIX = '/assets/';

/**
 * Whether a request names a FILE rather than a page to navigate to: anything
 * under the hashed-assets directory, or a last segment carrying an extension.
 * Only a navigation may be answered with `index.html`.
 */
function isFileRequest(pathname: string): boolean {
  if (pathname.startsWith(HASHED_ASSETS_PREFIX)) {
    return true;
  }
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  return last.includes('.');
}

/**
 * The page itself is never stored: it is what names the build's chunks, so a
 * copy kept past an update — a reload, a restored tab — asks for chunks the
 * gateway no longer has. The chunks are named by their content and are kept
 * for good; anything else is revalidated.
 */
function cacheControlFor(pathname: string, filePath: string): string {
  if (filePath.endsWith('index.html')) {
    return 'no-store';
  }
  if (pathname.startsWith(HASHED_ASSETS_PREFIX)) {
    return 'public, max-age=31536000, immutable';
  }
  return 'no-cache';
}

/**
 * The request line's address, or null when it is none: `//` alone makes
 * `new URL` throw, and a throw in a `request` or `upgrade` listener takes the
 * whole gateway down for every device.
 */
function requestUrl(req: IncomingMessage): URL | null {
  try {
    return new URL(req.url ?? '/', 'http://internal');
  } catch {
    return null;
  }
}

function isoOrNull(epochMs: number | null): string | null {
  return epochMs === null ? null : new Date(epochMs).toISOString();
}

export interface GatewayOptions {
  pairing: Pairing;
  deviceRegistry: DeviceRegistry;
  ipcRegistry: IpcRegistry;
  /** Read fresh on every proxied call — a daemon restart rotates host/port/token. */
  daemonHandle: () => DaemonHandle | null;
  /** Where the packaged renderer bundle lives (`out/renderer`). */
  staticRoot: string;
  /**
   * When set, static requests are proxied to this origin (vite's own dev
   * server) instead of the filesystem — `staticRoot` does not exist in
   * development at all.
   */
  devServerUrl?: string;
  /** Test seam; defaults to {@link REMOTE_PREFERRED_PORT}. */
  preferredPort?: number;
  /** Test seam; defaults to `[os.hostname()]`. */
  allowedHostNames?: readonly string[];
  /** Test seam; defaults to the windows `daemon-proxy` sets. */
  responseTimeouts?: DaemonResponseTimeouts;
  /**
   * Host patterns to admit ON TOP of {@link allowedHostNames}, read FRESH on
   * every request.
   *
   * A function rather than an array because what it answers changes while the
   * listener runs: it is how an open tunnel's `*.suffix` reaches the guard,
   * and closing that tunnel has to stop admitting the suffix at once rather
   * than at the next restart. Empty whenever no tunnel is open, so the guard
   * is exactly as narrow as it was before this existed.
   */
  extraAllowedHosts?: () => readonly string[];
  /**
   * The exact public host open now, or null. {@link extraAllowedHosts} admits
   * the provider's whole zone, so that a page is served; a device signs in on
   * this one name alone.
   */
  publicHost?: () => string | null;
  /** What the event streams of paired devices are told; defaults to a fresh one. */
  events?: RemoteEvents;
  /** Whether this Mac's clock reads 12 hours. */
  twelveHourClock?: () => boolean;
  /** Told of a request the gateway could not finish, and of a use it could not write down. */
  onError?: (message: string, error: unknown) => void;
}

/**
 * The LAN gateway's HTTP listener: serves the renderer bundle, reverse-proxies
 * the daemon, and answers the pairing/bridge/events routes — all from Electron
 * MAIN, since the daemon itself binds `127.0.0.1` only and that constraint is
 * not this module's to relax. Styled on `terminal-sessions.ts`: options as
 * test seams, an explicit `start`/`stop`, no module-level singletons.
 */
export class RemoteGateway {
  private server: Server | null = null;
  /** An in-flight `stop()`, so `start()` cannot race a listener still closing. */
  private stopping: Promise<void> | null = null;
  /**
   * Every proxied `/ws` pair still open, keyed by the browser's socket and
   * tagged with the device whose cookie opened it.
   *
   * The server cannot answer for these itself: once a socket is upgraded,
   * `closeAllConnections()` no longer sees it while `close()` still waits on
   * it, and pairing is asked only at the handshake. So without this record an
   * open phone tab made `stop()` a promise that never settled — switching
   * remote access OFF hung, and so did quitting — and revoking a stolen phone
   * left its tab holding a live socket to the daemon, with the daemon's token
   * already injected into it.
   */
  private readonly upgrades = new Map<
    Socket,
    { deviceId: string; upgrade: ProxiedUpgrade }
  >();
  private readonly routes: ReturnType<typeof createRemoteRoutes>;
  private readonly events: RemoteEvents;
  private bonjourName: string | null = null;

  constructor(private readonly options: GatewayOptions) {
    this.events = options.events ?? new RemoteEvents();
    this.routes = createRemoteRoutes({
      pairing: options.pairing,
      deviceRegistry: options.deviceRegistry,
      ipcRegistry: options.ipcRegistry,
      events: this.events,
      twelveHourClock: options.twelveHourClock ?? (() => false),
      disconnectDevice: (deviceId) => this.disconnectDevice(deviceId),
    });
  }

  async start(): Promise<void> {
    this.bonjourName = await readBonjourName();
    // A listener still closing still holds the port, so binding before it is
    // released loses the preferred one to `EADDRINUSE` and silently falls
    // back to a random port.
    await this.stopping;
    if (this.server) {
      return;
    }
    const server = createServer((req, res) => this.handleRequest(req, res));
    server.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) =>
      this.handleUpgrade(req, socket, head),
    );
    await this.listen(
      server,
      this.options.preferredPort ?? REMOTE_PREFERRED_PORT,
    );
    this.server = server;
  }

  async stop(): Promise<void> {
    const server = this.server;
    if (!server) {
      return this.stopping ?? undefined;
    }
    // The field is cleared only once the socket is actually released. Nulling
    // it up front let a fast off→on toggle see `server === null`, bind a
    // SECOND listener, lose 47616 to the one still closing, and fall back to
    // a random port — after which every printed link and QR named a port
    // nothing would answer on.
    this.stopping = (async () => {
      // `close()` stops accepting and then WAITS for every open connection —
      // and this gateway deliberately holds long-lived ones: an SSE stream that
      // only ever ends when the phone closes its tab, and a proxied WebSocket.
      // Without this, one open phone tab makes `stop()` a promise that never
      // settles, which `before-quit` awaits (the app cannot quit) and the
      // Settings switch awaits too (turning remote access OFF hangs forever
      // with the port still open).
      server.closeAllConnections();
      // …which reaches every connection EXCEPT an upgraded one: Node drops a
      // socket from the set it closes the moment it is handed to `upgrade`,
      // while `close()` goes on waiting for it. Measured on Node 24, one open
      // `/ws` kept `close()` from ever calling back.
      for (const { upgrade } of this.upgrades.values()) {
        upgrade.close();
      }
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      this.server = null;
      this.stopping = null;
    })();
    return this.stopping;
  }

  /**
   * Ends every proxied `/ws` and event stream a device holds open. Revoking a
   * device removes its registry row, which refuses its NEXT request — but a
   * socket is authorized once, at the handshake, so one already open would
   * otherwise outlive the revoke with the daemon's own credential behind it.
   */
  disconnectDevice(deviceId: string): void {
    for (const entry of this.upgrades.values()) {
      if (entry.deviceId === deviceId) {
        entry.upgrade.close();
      }
    }
    this.events.closeDevice(deviceId);
  }

  /** The bound port, or `null` when the server is not listening. */
  port(): number | null {
    if (!this.server) {
      return null;
    }
    const address = this.server.address();
    if (address === null || typeof address === 'string') {
      return null;
    }
    return address.port;
  }

  /** What the listener itself can answer — see `RemoteGatewayState`. */
  state(): RemoteGatewayState {
    const port = this.port();
    const links =
      port !== null
        ? buildRemoteLinks(port, {
            hostname: hostname(),
            bonjourName: this.bonjourName,
            interfaces: networkInterfaces(),
          })
        : { hostUrl: null, addressUrl: null };
    const listening = port !== null;
    return {
      // This module has no access to `Settings.remoteAccessEnabled` (that is
      // main/index.ts's to read) — `enabled` here answers the only question
      // this class can: whether the listener is actually up.
      enabled: listening,
      listening,
      port,
      hostUrl: links.hostUrl,
      addressUrl: links.addressUrl,
      pairingCode: listening ? this.options.pairing.currentCode() : null,
      pairingKey: listening ? this.options.pairing.currentKey() : null,
      pairingCodeExpiresAt: listening
        ? isoOrNull(this.options.pairing.codeExpiresAt())
        : null,
      devices: this.devices(),
      unavailableReason: listening ? null : 'not listening',
    };
  }

  /** The paired devices, one with a connection open now counted as used now. */
  private devices(): RemoteDevice[] {
    const connected = this.events.devices();
    for (const { deviceId } of this.upgrades.values()) {
      connected.add(deviceId);
    }
    const now = new Date().toISOString();
    return this.options.deviceRegistry
      .list()
      .map((device) =>
        connected.has(device.id) ? { ...device, lastSeenAt: now } : device,
      );
  }

  private failed(message: string, error: unknown): void {
    (this.options.onError ?? console.error)(message, error);
  }

  private listen(server: Server, preferredPort: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException): void => {
        if (err.code === 'EADDRINUSE' && preferredPort !== 0) {
          server.removeListener('error', onError);
          // 0 asks the OS for any free port — the fallback this exists for.
          server.listen(0, '0.0.0.0', () => resolve());
          return;
        }
        reject(err);
      };
      server.once('error', onError);
      // IPv4 ONLY, deliberately: the host guard (`host-guard.ts`) refuses
      // any globally-routable IPv6 literal, because SLAAC routinely hands a
      // Mac one and accepting it would publish this LAN-only listener to
      // the open internet. Binding `0.0.0.0` rather than `::` means such a
      // request has no socket to arrive on in the first place — the guard
      // and the bind are two layers of the same refusal, not one relying on
      // the other.
      server.listen(preferredPort, '0.0.0.0', () => {
        server.removeListener('error', onError);
        resolve();
      });
    });
  }

  /**
   * The guard's input, built in ONE place.
   *
   * Both callers — the request path and the upgrade path — used to spell this
   * object out for themselves, which is how a widening comes to reach one of
   * them and not the other: an upgrade that ignored the tunnel's host pattern
   * would leave a phone on the public address able to list chats and unable
   * to watch one, the exact shape of a bug this directory has already had.
   */
  private guardOptions(port: number): {
    port: number;
    allowedHostNames: readonly string[];
  } {
    return {
      port,
      allowedHostNames: [
        ...this.homeHostNames(),
        ...(this.options.extraAllowedHosts?.() ?? []),
      ],
    };
  }

  private hostAllowed(req: IncomingMessage): boolean {
    const port = this.port();
    if (port === null) {
      return false;
    }
    return isAllowedHost(req.headers.host, this.guardOptions(port));
  }

  private handleRequest(req: IncomingMessage, res: ServerResponse): void {
    if (!this.hostAllowed(req)) {
      res.writeHead(403, { 'content-type': 'text/plain' });
      res.end('forbidden host');
      return;
    }
    const url = requestUrl(req);
    if (url === null) {
      res.writeHead(400, { 'content-type': 'text/plain' });
      res.end('bad request');
      return;
    }
    void this.route(req, res, url).catch((error: unknown) => {
      this.failed('a phone’s request failed', error);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const refusal: PairingRefusal = {
        message: 'Your Mac could not save that. Try again.',
      };
      this.writeResult(res, { status: 500, body: refusal });
    });
  }

  private handleUpgrade(
    req: IncomingMessage,
    socket: Socket,
    head: Buffer,
  ): void {
    // The Host guard applies to the upgrade path too — an upgrade that
    // skipped it would be exactly the DNS-rebinding hole the guard exists
    // to close, just reached over `/ws` instead of an ordinary fetch.
    if (!this.hostAllowed(req)) {
      socket.destroy();
      return;
    }
    const url = requestUrl(req);
    if (url === null) {
      socket.destroy();
      return;
    }
    // `/ws` AND `/ws/…`, because engine.io asks for the trailing-slash form
    // and the daemon answers only that form. Matching `'/ws'` exactly dropped
    // every real handshake at the gateway while still looking correct: the
    // socket was destroyed before anything was proxied, so the phone got a
    // hang-up, a permanent "Not connected to the local engine" banner and
    // `timed out joining run` — it could list chats and start one but never
    // watch it. Measured against a real `ws` client: the daemon answers
    // `/ws/?EIO=4` with 101 and hangs up on `/ws?EIO=4`, so the two ends were
    // admitting mutually exclusive shapes. The path is forwarded verbatim by
    // `proxyUpgrade` (it rewrites only the token query), which is what keeps
    // the daemon's own form intact.
    if (url.pathname !== '/ws' && !url.pathname.startsWith('/ws/')) {
      socket.destroy();
      return;
    }
    // A WebSocket upgrade is NOT subject to the same-origin policy, so the
    // cookie alone does not say the page asking for it is ours: any page in
    // any browser on this network can open one and the browser will attach
    // the cookie. The Origin header is what distinguishes them, and a
    // handshake carrying a foreign one is refused before the pairing check.
    if (!this.originAllowed(req)) {
      socket.destroy();
      return;
    }
    let signedIn: SignedIn | null = null;
    try {
      signedIn = this.signedIn(req);
    } catch (error) {
      this.failed('a phone’s connection failed', error);
    }
    if (signedIn === null) {
      socket.destroy();
      return;
    }
    const { device, token } = signedIn;
    const handle = this.options.daemonHandle();
    if (!handle) {
      socket.destroy();
      return;
    }
    const upgrade = proxyUpgrade(req, socket, head, handle);
    // Tagged with the DEVICE rather than the cookie, because a revoke names a
    // device id. The pair's own teardown destroys this socket on every path,
    // so its `close` is the one place the record can be retired.
    this.upgrades.set(socket, { deviceId: device.id, upgrade });
    socket.once('close', () => {
      this.upgrades.delete(socket);
      this.touch(token);
    });
  }

  /**
   * The paired device this request comes from, or `null`.
   *
   * THE authorization question, asked here alone for every surface: the
   * gateway's own routes, the daemon proxy and the `/ws` upgrade. Whatever it
   * lets in counts as the device being used.
   */
  private signedIn(req: IncomingMessage): SignedIn | null {
    const token = parseCookies(req.headers.cookie)[REMOTE_SESSION_COOKIE];
    const address = this.signInAddress(req);
    if (token === undefined || token === '' || address === null) {
      return null;
    }
    const device = this.options.deviceRegistry.signedIn(token, address);
    if (device === null) {
      return null;
    }
    this.touch(token);
    return { device, token };
  }

  /** Writes down that a device is in use; one that cannot be is let in all the same. */
  private touch(token: string): void {
    try {
      this.options.deviceRegistry.touch(token);
    } catch (error) {
      this.failed('a phone’s last use was not saved', error);
    }
  }

  /** Where the request came to, or null for a public name that is not the link open now. */
  private signInAddress(req: IncomingMessage): SignInAddress | null {
    const host = hostnameOf(req.headers.host);
    const port = this.port();
    if (host === null || port === null) {
      return null;
    }
    const allowedHostNames = this.homeHostNames();
    if (isAllowedHost(req.headers.host, { port, allowedHostNames })) {
      return { host, home: true };
    }
    return host === this.options.publicHost?.() ? { host, home: false } : null;
  }

  private homeHostNames(): readonly string[] {
    return this.options.allowedHostNames ?? [hostname()];
  }

  /**
   * Whether an `Origin` names this gateway itself, as this request reached it.
   *
   * Absent is allowed: a non-browser client (curl, a native app) sends none,
   * and it has already had to present a paired cookie to get this far. What
   * is refused is a PRESENT origin that is not ours, which is the only shape
   * a hostile page can produce. The page is served from the address the
   * request came to, so its origin names the same host as the `Host` header:
   * another LAN machine's page on the gateway's port passes the host guard
   * and is refused here.
   */
  private originAllowed(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (origin === undefined) {
      return true;
    }
    try {
      const url = new URL(origin);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return false;
      }
      // The port is restated even when the origin omits it. An origin on its
      // scheme's default port leaves it out (`http://192.168.1.5`), and the
      // guard reads a portless value as "whatever port this socket is" —
      // right for a Host header, since that request did arrive here, and
      // wrong for an Origin, which names where the PAGE came from: port 80
      // on this Mac is a different server. A tunnel's `https://…` origin
      // still passes, because its wildcard is matched before any port.
      const port = url.port || (url.protocol === 'https:' ? '443' : '80');
      const host = req.headers.host;
      if (
        host === undefined ||
        new URL(`http://${host}`).hostname !== url.hostname
      ) {
        return false;
      }
      return isAllowedHost(
        `${url.hostname}:${port}`,
        this.guardOptions(
          this.port() ?? this.options.preferredPort ?? REMOTE_PREFERRED_PORT,
        ),
      );
    } catch {
      return false;
    }
  }

  private async route(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    // NO CORS headers are ever written, on any path below — not a
    // permissive one, not a reflected one. The renderer page is SERVED by
    // this same origin, so nothing here is ever answering a legitimate
    // cross-origin request, and a CORS header would only ever help an
    // illegitimate one.
    const own = url.pathname.startsWith(REMOTE_ROUTE_PREFIX);
    const proxied =
      url.pathname === '/health' ||
      url.pathname.startsWith('/v1/') ||
      url.pathname === '/ws' ||
      url.pathname.startsWith('/ws/');
    // The same Origin check the `/ws` upgrade makes, for the same reason, on
    // every arm that acts: the gateway's own routes (the bridge starts the
    // daemon) and the proxied ones. The cookie's `SameSite` ignores PORTS, so
    // a page served from any other port on this Mac's LAN address is
    // same-site and the browser attaches the cookie to its requests here. A
    // request with no Origin is the page's own same-origin GET and passes as
    // it always has; a same-origin POST names this gateway (or the tunnel's
    // public origin), which the check admits exactly as it does for `/ws`.
    if ((own || proxied) && !this.originAllowed(req)) {
      res.writeHead(403, { 'content-type': 'text/plain' });
      res.end('forbidden origin');
      return;
    }
    if (own) {
      await this.routeOwn(req, res, url);
      return;
    }
    // `/ws` over plain HTTP is engine.io's POLLING transport, which it falls
    // back to when a websocket cannot be established. Left to fall through,
    // it hit the static arm and was answered with `index.html` at 200 —
    // which engine.io cannot parse, so the fallback failed in the one way
    // that looks like a success. This app's own client asks for websocket
    // only, so nothing today depends on it; answering it correctly is what
    // stops the fallback being a trap for the next client that does.
    if (proxied) {
      // The pairing gate, on the surface that most needs it: `proxyHttp`
      // injects the daemon's bearer token, so an ungated arm here hands an
      // unpaired stranger the credential the daemon's own guard exists to
      // demand — and `POST /v1/chats` starts an agent. Two exceptions, a
      // published page's own audio or video (`isArtifactMediaRequest`) and a
      // plugin's page (`isPluginPageRequest`), reach the daemon without the
      // token and are gated by the page's own key there.
      const paired = this.signedIn(req) !== null;
      if (
        !paired &&
        !isArtifactMediaRequest(req.method, url) &&
        !isPluginPageRequest(req.method, url)
      ) {
        res.writeHead(401, { 'content-type': 'text/plain' });
        res.end('pair this device first');
        return;
      }
      const handle = this.options.daemonHandle();
      if (!handle) {
        res.writeHead(502, { 'content-type': 'text/plain' });
        res.end('daemon not available');
        return;
      }
      proxyHttp(req, res, handle, {
        withToken: paired,
        responseTimeoutMs: responseTimeoutFor(
          req.method,
          url.pathname,
          this.options.responseTimeouts,
        ),
      });
      return;
    }
    this.serveStatic(req, res, url);
  }

  private async routeOwn(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    const routeReq = await this.buildRouteRequest(req);
    if (url.pathname === REMOTE_ROUTE_SESSION && req.method === 'GET') {
      this.writeResult(res, this.routes.session(routeReq));
      return;
    }
    if (url.pathname === REMOTE_ROUTE_PAIR && req.method === 'POST') {
      this.writeResult(res, this.routes.pair(routeReq));
      return;
    }
    if (url.pathname === REMOTE_ROUTE_PAIR_DEVICE && req.method === 'POST') {
      this.writeResult(res, this.routes.sameDevice(routeReq));
      return;
    }
    if (url.pathname === REMOTE_ROUTE_BRIDGE && req.method === 'POST') {
      const { answer, runLeft } = await answerRemotely(() =>
        this.routes.bridge(routeReq),
      );
      this.writeResult(res, answer, req);
      runLeft();
      return;
    }
    if (url.pathname === REMOTE_ROUTE_EVENTS && req.method === 'GET') {
      const { signedIn } = routeReq;
      if (signedIn !== null) {
        res.once('close', () => this.touch(signedIn.token));
      }
      this.routes.events(routeReq, res);
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  }

  private async buildRouteRequest(req: IncomingMessage): Promise<RouteRequest> {
    const body =
      req.method === 'POST'
        ? await readJsonBody(req).catch(() => null)
        : undefined;
    const userAgent = req.headers['user-agent'];
    return {
      headers: req.headers,
      signedIn: this.signedIn(req),
      address: this.signInAddress(req),
      remoteAddress: req.socket.remoteAddress ?? 'unknown',
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
      body,
    };
  }

  /** Compressed for the request that asked, when one is given and it accepts that. */
  private writeResult(
    res: ServerResponse,
    result: RouteResult,
    asked?: IncomingMessage,
  ): void {
    const body = Buffer.from(JSON.stringify(result.body));
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'content-length': String(body.length),
    };
    if (result.setCookie) {
      headers['set-cookie'] = result.setCookie;
    }
    const encoding = asked
      ? negotiateEncoding(asked.headers['accept-encoding'])
      : null;
    if (encoding === null || !isCompressible(headers)) {
      res.writeHead(result.status, headers);
      res.end(body);
      return;
    }
    res.writeHead(result.status, encodedHeaders(headers, encoding));
    const compressor = createCompressor(encoding);
    pipeline(compressor, res).catch(() => res.destroy());
    compressor.end(body);
  }

  private serveStatic(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): void {
    // Checked before anything else touches the filesystem or the dev
    // server: a source map is never meant for a browser that did not build
    // the bundle, and refusing it here means neither branch below has to
    // remember the rule.
    if (url.pathname.endsWith('.map')) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    if (this.options.devServerUrl) {
      // Vite serves the whole workspace through `/@fs/`, so forwarding every
      // path would publish this machine's source tree to the network — the
      // same hazard this repo already fixed for Storybook by binding
      // loopback. Refused by prefix rather than by binding loopback here,
      // because testing the phone layout in `pnpm dev` is the one thing the
      // dev arm exists for.
      if (
        url.pathname.startsWith('/@fs/') ||
        url.pathname.startsWith('/node_modules/')
      ) {
        res.writeHead(403, { 'content-type': 'text/plain' });
        res.end('forbidden path');
        return;
      }
      this.proxyToDevServer(req, res);
      return;
    }
    const candidate = this.resolveStaticPath(url.pathname);
    if (candidate === null) {
      res.writeHead(403, { 'content-type': 'text/plain' });
      res.end('forbidden path');
      return;
    }
    const found = existsSync(candidate) && statSync(candidate).isFile();
    // Only a NAVIGATION falls back to the page. A missing file — a lazy chunk
    // of the build the phone's page was loaded from, after the Mac updated —
    // answered with `index.html` at 200 is HTML WebKit refuses to run as a
    // module ("Importing a module script failed."). A 404 says what
    // happened, and a tunnel's edge cache cannot keep HTML under a `.js` URL.
    if (!found && isFileRequest(url.pathname)) {
      res.writeHead(404, {
        'content-type': 'text/plain',
        'cache-control': 'no-store',
      });
      res.end('not found');
      return;
    }
    const filePath = found
      ? candidate
      : join(this.options.staticRoot, 'index.html');
    if (!existsSync(filePath)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    const headers = {
      'content-type': contentTypeFor(filePath),
      'cache-control': cacheControlFor(url.pathname, filePath),
      'content-length': String(statSync(filePath).size),
    };
    const encoding = hasBody(req.method, 200)
      ? negotiateEncoding(req.headers['accept-encoding'])
      : null;
    if (encoding === null || !isCompressible(headers)) {
      res.writeHead(200, headers);
      pipeline(createReadStream(filePath), res).catch(() => res.destroy());
      return;
    }
    res.writeHead(200, encodedHeaders(headers, encoding));
    pipeline(createReadStream(filePath), createCompressor(encoding), res).catch(
      () => res.destroy(),
    );
  }

  /**
   * Resolves a request path inside `staticRoot`, refusing anything that
   * would land outside it. The check is SEGMENT-wise (`root + sep`), not a
   * bare `startsWith(root)` — a sibling directory whose name merely begins
   * with the root's (`out/renderer` vs `out/renderer-evil`) would otherwise
   * be admitted by a prefix match that never checks for the separator.
   */
  private resolveStaticPath(pathname: string): string | null {
    const root = resolvePath(this.options.staticRoot);
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return null;
    }
    const candidate = resolvePath(root, `.${decoded}`);
    if (candidate !== root && !candidate.startsWith(root + sep)) {
      return null;
    }
    return candidate;
  }

  private proxyToDevServer(req: IncomingMessage, res: ServerResponse): void {
    const target = new URL(req.url ?? '/', this.options.devServerUrl);
    const upstream = httpRequest(
      {
        hostname: target.hostname,
        port: target.port,
        method: req.method,
        path: `${target.pathname}${target.search}`,
        headers: req.headers,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
        upstreamRes.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'text/plain' });
      }
      res.end('dev server unreachable');
    });
    req.pipe(upstream);
  }
}
