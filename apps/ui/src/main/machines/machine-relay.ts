import { createServer, type Server, type Socket } from 'node:net';

import {
  MACHINE_ROUTE_IDENTITY,
  type MachineIdentity,
} from '../../shared/machines';
import { readIdentity } from './machine-answers';
import { NoAnswerError, type Tunnel } from './machine-way';

const ANSWER_TIMEOUT_MS = 10_000;
const MAX_ANSWER_BYTES = 8_192;
const MAX_REQUEST_HEAD_BYTES = 65_536;
/** Above the ports of the daemon, the gateway and the stands. */
const FIRST_PORT = 48_200;
const PORTS = 800;
const HEAD_END = '\r\n\r\n';

/**
 * A request that carries it is told when it did not leave this Mac, by an
 * answer that carries it too. TWIN: `RELAY_HEADER` in
 * `apps/daemon/src/v1/machines/services/machine-client.service.ts`.
 */
export const RELAY_HEADER = 'x-geniro-relay';

/** The port of this Mac a machine's window asks; held by the app itself for as long as the machine may be opened. */
export interface MachineRelay {
  readonly port: number;
  close: () => void;
}

export interface MachineRelayDeps {
  /** The way to the machine, or null while there is none it was recognised through. */
  tunnel: () => Tunnel | null;
  /** Whether this is the Geniro that was added. */
  admits: (identity: MachineIdentity) => boolean;
}

/**
 * Every connection of the window is a new one through the tunnel, and says who
 * is at its other end before one byte of the window's goes there. So neither a
 * lost tunnel nor another Geniro behind the same port ever receives the
 * window's session.
 */
export async function openRelay(
  machineId: string,
  deps: MachineRelayDeps,
): Promise<MachineRelay> {
  const clients = new Set<Socket>();
  const server = createServer({ pauseOnConnect: true }, (client) => {
    clients.add(client);
    client.on('error', () => undefined);
    client.once('close', () => clients.delete(client));
    void carry(client, deps);
  });
  const port = await listenFor(server, machineId);
  return {
    port,
    close: () => {
      server.close();
      for (const client of clients) {
        client.destroy();
      }
    },
  };
}

/** Which Geniro answers behind the tunnel; sends nothing of the user's. */
export async function machineIdentity(
  tunnel: Tunnel,
): Promise<MachineIdentity> {
  const socket = tunnel.connect();
  try {
    return await askIdentity(socket);
  } finally {
    socket.destroy();
  }
}

async function carry(client: Socket, deps: MachineRelayDeps): Promise<void> {
  const upstream = await recognised(deps);
  if (client.destroyed) {
    upstream?.destroy();
    return;
  }
  if (upstream === null) {
    answerWaiting(client);
    return;
  }
  client.once('close', () => upstream.destroy());
  upstream.once('close', () => client.destroySoon());
  client.pipe(upstream).pipe(client);
}

async function recognised({
  tunnel,
  admits,
}: MachineRelayDeps): Promise<Socket | null> {
  const way = tunnel();
  if (way === null) {
    return null;
  }
  const socket = way.connect();
  try {
    const identity = await askIdentity(socket);
    if (admits(identity) && tunnel() === way) {
      return socket;
    }
  } catch {
    // Said by the page below, and by the machine's row once the silence lasts.
  }
  socket.destroy();
  return null;
}

/** Reads one answer off a connection and leaves the connection ready for the next request. */
function askIdentity(socket: Socket): Promise<MachineIdentity> {
  return new Promise((resolve, reject) => {
    let said = Buffer.alloc(0);
    const settle = (finish: () => void): void => {
      clearTimeout(timer);
      socket.pause();
      socket.removeListener('data', onData);
      socket.removeListener('close', onClose);
      finish();
    };
    const fail = (): void =>
      settle(() => reject(new NoAnswerError('This machine does not answer.')));
    const onClose = fail;
    const onData = (chunk: Buffer): void => {
      said = Buffer.concat([said, chunk]);
      const headEnd = said.indexOf(HEAD_END);
      if (headEnd === -1) {
        if (said.length > MAX_ANSWER_BYTES) {
          fail();
        }
        return;
      }
      const head = said.toString('latin1', 0, headEnd);
      const length = /\r\ncontent-length: *(\d{1,4})(?:\r\n|$)/i.exec(
        head,
      )?.[1];
      if (!head.startsWith('HTTP/1.1 200 ') || length === undefined) {
        fail();
        return;
      }
      const end = headEnd + HEAD_END.length + Number(length);
      if (said.length < end) {
        return;
      }
      if (said.length > end) {
        fail();
        return;
      }
      const body = said.toString('utf8', headEnd + HEAD_END.length);
      settle(() => {
        try {
          resolve(readIdentity(body));
        } catch (error) {
          reject(error);
        }
      });
    };
    const timer = setTimeout(fail, ANSWER_TIMEOUT_MS);
    socket.on('error', () => undefined);
    socket.on('data', onData);
    socket.on('close', onClose);
    socket.write(
      `GET ${MACHINE_ROUTE_IDENTITY} HTTP/1.1\r\nHost: 127.0.0.1${HEAD_END}`,
    );
  });
}

/** A page being opened is told to wait, the daemon that nothing was sent; anything else fails as it does when a server is down, and is asked again. */
function answerWaiting(client: Socket): void {
  let asked = '';
  client.setTimeout(ANSWER_TIMEOUT_MS, () => client.destroy());
  client.setEncoding('latin1');
  client.on('data', (text: string) => {
    asked += text;
    if (!asked.includes(HEAD_END)) {
      if (asked.length > MAX_REQUEST_HEAD_BYTES) {
        client.destroy();
      }
      return;
    }
    if (NAMES_RELAY.test(asked)) {
      client.end(NOT_SENT);
    } else if (
      asked.startsWith('GET ') &&
      /\r\naccept: *text\/html/i.test(asked)
    ) {
      client.end(WAITING_PAGE);
    } else {
      client.destroy();
    }
  });
  client.resume();
}

const NAMES_RELAY = new RegExp(`\\r\\n${RELAY_HEADER}:`, 'iu');
const NOT_SENT = `${[
  'HTTP/1.1 503 Service Unavailable',
  `${RELAY_HEADER}: not-sent`,
  'Content-Length: 0',
  'Connection: close',
].join('\r\n')}${HEAD_END}`;

const WAITING_BODY = `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="refresh" content="3">
<title>Geniro</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px system-ui}</style>
<p>Waiting for this machine to answer. Geniro opens here by itself.</p>
`;
const WAITING_PAGE = [
  'HTTP/1.1 503 Service Unavailable',
  'Content-Type: text/html; charset=utf-8',
  'Cache-Control: no-store',
  `Content-Length: ${Buffer.byteLength(WAITING_BODY)}`,
  'Connection: close',
  '',
  WAITING_BODY,
].join('\r\n');

/** The same port for a machine at every launch, since its page's drafts belong to an origin; the next free one when it is taken. */
async function listenFor(server: Server, machineId: string): Promise<number> {
  const first = [...machineId].reduce(
    (hash, char) => (hash * 31 + char.charCodeAt(0)) % PORTS,
    0,
  );
  for (let step = 0; step < PORTS; step += 1) {
    const port = FIRST_PORT + ((first + step) % PORTS);
    if (await listens(server, port)) {
      return port;
    }
  }
  throw new Error('No port on this Mac is free for this machine.');
}

function listens(server: Server, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const refused = (): void => {
      server.removeListener('listening', bound);
      resolve(false);
    };
    const bound = (): void => {
      server.removeListener('error', refused);
      resolve(true);
    };
    server.once('error', refused);
    server.once('listening', bound);
    server.listen(port, '127.0.0.1');
  });
}
