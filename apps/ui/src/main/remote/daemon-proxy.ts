import type { IncomingMessage, ServerResponse } from 'node:http';
import { request as httpRequest } from 'node:http';
import type { Socket } from 'node:net';
import { connect as netConnect } from 'node:net';
import { pipeline } from 'node:stream/promises';

import type { DaemonHandle } from '../../shared/contracts';
import { MACHINE_START_TIMEOUT_MS } from '../../shared/machines';
import {
  createCompressor,
  encodedHeaders,
  hasBody,
  isCompressible,
  negotiateEncoding,
} from './compression';

/**
 * How long the daemon has to answer a request before the client is let go.
 * This is a LAN gateway forwarding to a process on the same machine — a daemon
 * that has not answered in this window is hung or dead, not merely slow, and a
 * client left waiting forever on it is the actual failure mode this guards
 * against.
 *
 * `mcpCheckMs` is for one route only, the Check of an MCP server, which waits
 * on a third party: the daemon gives the server 30 s to answer (twin:
 * `CONNECT_TIMEOUT_MS` in `mcp-client-pool.service.ts`) and then lists what it
 * offers, so its own answer, "No answer in 30 s", arrives after the ordinary
 * window has closed. Cut there, a paired phone read "daemon unreachable" over
 * a check that was about to say what went wrong. It sits between the daemon's
 * deadline and the renderer's `MCP_ROUTE_TIMEOUT_MS`, so the daemon always
 * speaks first and a dead one is still let go before the client gives up.
 *
 * `pluginRunMs` and `pluginPressMs` are for a plugin's command and its button,
 * each past the longest time the plugin file may give it, twice that for the
 * command: a refresh asked after a press waits out the run the press outdated,
 * then runs its own (twins: `PLUGIN_TIMEOUT_SECONDS_MAX` and `PLUGIN_BUTTON_TIMEOUT_MINUTES_MAX` in the
 * daemon's `plugins.types.ts`) and under the renderer's own
 * `PLUGIN_RUN_TIMEOUT_MS` and `PLUGIN_PRESS_TIMEOUT_MS`. Check now and a
 * button of a plugin's message are such a press; a look at the tools of its
 * steps starts a CLI per account, so it has the command's window.
 *
 * `systemAnalysisMs` is for starting a system analysis, which reads the whole
 * period's history before it answers; under the renderer's own
 * `SYSTEM_ANALYSIS_TIMEOUT_MS`.
 *
 * `chatStartMs` is for starting a chat, which on a machine of the user's may
 * wait for a clone.
 *
 * `suggestedReplyMs` is for asking a suggested reply, whose thinking answer the
 * daemon waits a minute for; under the renderer's own
 * `SUGGESTED_REPLY_TIMEOUT_MS`.
 *
 * `trackerReadMs` is for a press that reads Linear or Jira, which the daemon
 * gives a minute; under the renderer's own `TRACKER_ROUTE_TIMEOUT_MS`. No other
 * route gets more than the ordinary window.
 */
export interface DaemonResponseTimeouts {
  ordinaryMs: number;
  mcpCheckMs: number;
  pluginRunMs: number;
  pluginPressMs: number;
  systemAnalysisMs: number;
  chatStartMs: number;
  suggestedReplyMs: number;
  trackerReadMs: number;
  machineLoginMs: number;
  machineEquipMs: number;
}

export const DAEMON_RESPONSE_TIMEOUTS: DaemonResponseTimeouts = {
  ordinaryMs: 30_000,
  mcpCheckMs: 45_000,
  pluginRunMs: 255_000,
  pluginPressMs: 60.5 * 60_000,
  systemAnalysisMs: 180_000,
  chatStartMs: MACHINE_START_TIMEOUT_MS,
  suggestedReplyMs: 75_000,
  trackerReadMs: 75_000,
  // Several calls of a CLI for each host, each of which may ask that host.
  machineLoginMs: 120_000,
  machineEquipMs: 8 * 60_000,
};

type LongRoutes = readonly [RegExp, keyof DaemonResponseTimeouts][];

const LONG_POSTS: LongRoutes = [
  [/^\/v1\/mcp-registry\/servers\/[^/]+\/[^/]+\/check$/, 'mcpCheckMs'],
  [/^\/v1\/plugins\/[^/]+\/(?:run|tools)$/, 'pluginRunMs'],
  [/^\/v1\/plugins\/[^/]+\/(?:buttons\/[^/]+\/press|check)$/, 'pluginPressMs'],
  [/^\/v1\/plugin-messages\/[^/]+\/items\/[^/]+\/press$/, 'pluginPressMs'],
  [/^\/v1\/system-analyses$/, 'systemAnalysisMs'],
  [/^\/v1\/(?:chats|(?:teams|agent-library)\/[^/]+\/runs)$/, 'chatStartMs'],
  [/^\/v1\/chats\/[^/]+\/suggested-reply$/, 'suggestedReplyMs'],
  [/^\/v1\/task-trackers\/(?:issues|take|refresh)$/, 'trackerReadMs'],
  [/^\/v1\/machine-intake\/logins\/[^/]+\/equip$/, 'machineEquipMs'],
];
const LONG_ROUTES: Readonly<Record<string, LongRoutes>> = {
  POST: LONG_POSTS,
  PUT: [[/^\/v1\/machine-intake\/logins\/[^/]+$/, 'machineLoginMs']],
};

/** The response window of one request: the ordinary one, or its route's own. */
export function responseTimeoutFor(
  method: string | undefined,
  pathname: string,
  timeouts: DaemonResponseTimeouts = DAEMON_RESPONSE_TIMEOUTS,
): number {
  const long = LONG_ROUTES[method ?? '']?.find(([path]) => path.test(pathname));
  return timeouts[long?.[1] ?? 'ordinaryMs'];
}

/** How long a WebSocket upgrade has to reach the daemon's loopback port. */
const DAEMON_CONNECT_TIMEOUT_MS = 10_000;

/**
 * Stamped on every request this gateway forwards for a device paired with a
 * code, so the daemon can refuse what only the Mac's own user may do (signing
 * in to a CLI, changing the sharing settings) however the phone phrases the
 * request. A session handed out over SSH is that user's, and goes without it.
 *
 * TWIN PARSER: `REMOTE_VIA_HEADER` in `apps/daemon/src/auth/remote-marker.ts`,
 * which reads it.
 */
export const REMOTE_VIA_HEADER = 'x-geniro-via';
const REMOTE_VIA_VALUE = 'remote';

/** Marks a request to another Geniro of the owner's as a paired device's. */
export function asksForGuest(): Record<string, string> {
  return { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE };
}

/**
 * Whether a paired request has its owner's rights. The owner's other Geniro
 * marks what a device paired with it asks for, and that gets a device's rights
 * here too; the mark can only take rights away.
 */
export function asksAsOwner(
  device: { owner?: boolean } | null,
  headers: IncomingMessage['headers'],
): boolean {
  return (
    device?.owner === true && headers[REMOTE_VIA_HEADER] !== REMOTE_VIA_VALUE
  );
}

/**
 * Names the access key of a request `api-gate.ts` let in.
 *
 * TWIN PARSER: `ACCESS_KEY_HEADER` in
 * `apps/daemon/src/v1/external-api/utils/access-key.ts`, which reads it.
 */
export const ACCESS_KEY_HEADER = 'x-geniro-key';

/**
 * Names the access another Geniro of the owner's is let in by, so that what it
 * shares here can go once that access is taken back.
 *
 * TWIN PARSER: `ACCESS_ID_HEADER` in `apps/daemon/src/auth/remote-marker.ts`,
 * which reads it.
 */
export const ACCESS_ID_HEADER = 'x-geniro-access';

/** What the daemon is told of the paired device a request comes from. */
export function headersOf(
  device: { owner?: boolean; accessId?: string } | null,
  headers: IncomingMessage['headers'],
): Record<string, string> {
  return asksAsOwner(device, headers) && device?.accessId !== undefined
    ? { [ACCESS_ID_HEADER]: device.accessId }
    : {};
}

const STRIPPED_REQUEST_HEADERS = new Set([
  'authorization',
  'cookie',
  'host',
  REMOTE_VIA_HEADER,
  ACCESS_KEY_HEADER,
  ACCESS_ID_HEADER,
]);

/**
 * Copies every header from a browser's request EXCEPT the six that must
 * never reach the daemon as the phone sent them: `authorization` and
 * `cookie` (the phone never holds the daemon's bearer token, and the
 * gateway's own pairing cookie is a fact about pairing with THIS gateway,
 * not with the daemon behind it), `host` (restated below for the
 * upstream address rather than forwarded as the phone addressed it), and
 * the remote marker and the names of the access key and of the access, which
 * only this gateway may set.
 */
function forwardableHeaders(
  source: IncomingMessage['headers'],
): Record<string, string | string[]> {
  const headers: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) {
      continue;
    }
    if (STRIPPED_REQUEST_HEADERS.has(key.toLowerCase())) {
      continue;
    }
    headers[key] = value;
  }
  return headers;
}

/**
 * Re-issues an incoming request to the loopback daemon, piping its response
 * back verbatim. The daemon's bearer token is attached HERE, never trusted
 * from the client — a phone that presented its own `Authorization` header
 * would otherwise be able to impersonate the daemon's own launch token by
 * simply sending one. `withToken: false` sends none, for a request the gateway
 * admits without pairing.
 */
export function proxyHttp(
  req: IncomingMessage,
  res: ServerResponse,
  handle: DaemonHandle,
  {
    withToken = true,
    responseTimeoutMs = DAEMON_RESPONSE_TIMEOUTS.ordinaryMs,
    owner = false,
    path = req.url,
    headers: added = {},
    body,
    failure,
  }: {
    withToken?: boolean;
    responseTimeoutMs?: number;
    owner?: boolean;
    path?: string;
    headers?: Record<string, string>;
    /** Sent instead of the request's own body, which was read already. */
    body?: string;
    /** The JSON a client is answered when the daemon does not answer. */
    failure?: string;
  } = {},
): void {
  const headers = { ...forwardableHeaders(req.headers), ...added };
  if (body !== undefined) {
    headers['content-length'] = String(Buffer.byteLength(body));
    delete headers['transfer-encoding'];
  }
  if (withToken) {
    headers.authorization = `Bearer ${handle.token}`;
  }
  headers.host = `${handle.host}:${handle.port}`;
  if (!owner) {
    headers[REMOTE_VIA_HEADER] = REMOTE_VIA_VALUE;
  }

  const upstream = httpRequest({
    host: handle.host,
    port: handle.port,
    method: req.method,
    path,
    headers,
    timeout: responseTimeoutMs,
  });

  // Once the answer has started, a sentence appended to it would corrupt the
  // body (inside a compressed stream, the whole of it), so it is cut instead.
  const failUpstream = (): void => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(502, {
      'content-type': failure === undefined ? 'text/plain' : 'application/json',
    });
    res.end(failure ?? 'daemon unreachable');
  };

  // The socket-level timeout above only starts the clock; it fires as a
  // `timeout` event rather than ending the request by itself, so the request
  // must be destroyed explicitly or it hangs open past its own deadline.
  upstream.on('timeout', () => {
    upstream.destroy(new Error('daemon did not respond in time'));
  });
  upstream.on('error', failUpstream);

  upstream.on('response', (upstreamRes: IncomingMessage) => {
    const status = upstreamRes.statusCode ?? 502;
    const encoding = hasBody(req.method, status)
      ? negotiateEncoding(req.headers['accept-encoding'])
      : null;
    // `pipeline`, never `pipe`: a daemon dying mid-answer destroys
    // `upstreamRes` without an `error` on the request, and `pipe` would leave
    // the client's response open for good.
    if (encoding === null || !isCompressible(upstreamRes.headers)) {
      res.writeHead(status, upstreamRes.headers);
      pipeline(upstreamRes, res).catch(() => res.destroy());
      return;
    }
    res.writeHead(status, encodedHeaders(upstreamRes.headers, encoding));
    pipeline(upstreamRes, createCompressor(encoding), res).catch(() =>
      res.destroy(),
    );
  });

  // A client that goes away mid-request (the phone locks, the app is
  // backgrounded) must not leave the daemon-side request dangling either.
  req.on('error', () => upstream.destroy());
  res.on('close', () => {
    if (!res.writableEnded) {
      upstream.destroy();
    }
  });

  if (body === undefined) {
    req.pipe(upstream);
  } else {
    upstream.end(body);
  }
}

/**
 * A live upgrade the gateway can end from OUTSIDE the pair. The caller needs
 * this because nothing else will: `server.closeAllConnections()` skips a
 * socket once it has been upgraded, while `server.close()` still waits for it,
 * and pairing is checked only at the handshake — so without a handle, neither
 * stopping the listener nor revoking the device ends a socket already open.
 */
export interface ProxiedUpgrade {
  /** Destroys BOTH sockets — the browser's and the daemon's. Idempotent. */
  close(): void;
}

/**
 * Proxies a WebSocket upgrade to the daemon. The daemon authenticates a
 * socket handshake from a `token` QUERY PARAM (a browser cannot set a header
 * on a WebSocket handshake), so rewriting the URL is the whole of the auth
 * story here — no frame ever needs to be inspected or rewritten.
 */
export function proxyUpgrade(
  req: IncomingMessage,
  socket: Socket,
  head: Buffer,
  handle: DaemonHandle,
  { owner = false }: { owner?: boolean } = {},
): ProxiedUpgrade {
  const requestUrl = new URL(req.url ?? '/', 'http://internal');
  // Replaced outright, not merged: whatever token the phone's own URL
  // carried (there should be none) is not one the daemon should ever see.
  requestUrl.searchParams.set('token', handle.token);

  const upstream = netConnect({ host: handle.host, port: handle.port });

  let torn = false;
  const teardown = (): void => {
    if (torn) {
      return;
    }
    torn = true;
    // A pair torn down before the daemon answered (a stop, a revoke) must not
    // leave its connect timer holding the event loop for the rest of it.
    clearTimeout(connectTimeout);
    socket.destroy();
    upstream.destroy();
  };
  // `pipe()` forwards a source's `end` onto the destination's WRITABLE side
  // alone — it does not destroy the source, and a socket does not emit
  // `close` until both its own directions are done. With two sockets each
  // piped INTO the other, neither one's `close` ever fires by itself: each
  // is still open in the direction fed by the OTHER socket, which is
  // exactly a half-open leak. So `end`, not only `close`/`error`, tears the
  // whole pair down — the moment either side is done in either direction is
  // the moment neither socket has anything further to do.
  socket.on('error', teardown);
  socket.on('close', teardown);
  socket.on('end', teardown);
  upstream.on('error', teardown);
  upstream.on('close', teardown);
  upstream.on('end', teardown);

  const connectTimeout = setTimeout(teardown, DAEMON_CONNECT_TIMEOUT_MS);

  upstream.once('connect', () => {
    clearTimeout(connectTimeout);

    const headerLines: string[] = [
      `${req.method ?? 'GET'} ${requestUrl.pathname}${requestUrl.search} HTTP/1.1`,
    ];
    // Same strip as `proxyHttp` above, through the SAME helper — the strip
    // set is a security boundary, and a second hand-rolled copy here is how
    // a header added to one silently stops applying on the `/ws` upgrade.
    for (const [key, value] of Object.entries(
      forwardableHeaders(req.headers),
    )) {
      const values = Array.isArray(value) ? value : [value];
      for (const one of values) {
        headerLines.push(`${key}: ${one}`);
      }
    }
    headerLines.push(`Host: ${handle.host}:${handle.port}`);
    if (!owner) {
      headerLines.push(`${REMOTE_VIA_HEADER}: ${REMOTE_VIA_VALUE}`);
    }
    upstream.write(`${headerLines.join('\r\n')}\r\n\r\n`);
    if (head.length > 0) {
      upstream.write(head);
    }
    socket.pipe(upstream);
    upstream.pipe(socket);
  });

  return { close: teardown };
}
