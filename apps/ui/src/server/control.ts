import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { dirname, join } from 'node:path';

import {
  accessKeyIdSchema,
  accessKeyNameSchema,
  accessKeyRightSchema,
} from '../main/ipc-schemas';
import {
  type ConversationLaunch,
  type ServerUnendedSignIn,
  signInIdSchema,
} from '../main/machines/machine-answers';
import type { AccessKeysService } from '../main/remote/access-keys.service';
import type { MachinePairing, MachineServiceStatus } from '../shared/machines';
import type { AskedAccess, Joining } from './connect/joining';
import type { ServerUpdates } from './updates';

/** A chat of this machine, or one conversation of it. */
export interface AskedConversation {
  runId: string;
  memberId: string | null;
  sessionId: string | null;
}

/** What the running service answers its own `geniro` command. */
export interface ServerControl {
  status: () => MachineServiceStatus;
  /** A six-digit code for a phone or a browser, typed on its pairing screen. */
  code: () => { code: string; expiresAt: string | null };
  /** The CLI that carries a chat on, with the sign-in it needs: for whoever may open this socket. */
  launch: (chat: AskedConversation) => Promise<ConversationLaunch>;
  updates: Pick<ServerUpdates, 'follow' | 'giveWay'>;
  /** A session for the app that asked over SSH. */
  pair: (label: string, asked: AskedAccess) => MachinePairing;
  keys: Pick<AccessKeysService, 'state' | 'create' | 'revoke'>;
  /** The Macs let in over SSH, and the line that lets one more in. */
  joining: Pick<Joining, 'connect' | 'accept' | 'macs' | 'remove'>;
  /** The sign-ins erased here whose vendor did not confirm that they ended. */
  signIns: {
    unended: () => Promise<ServerUnendedSignIn[]>;
    dismiss: (id: string) => Promise<void>;
  };
}

/** The service is not running, or another user runs it. */
export class ServerNotRunningError extends Error {}

/** Longer than this, a socket path is cut by the kernel. */
const SOCKET_PATH_MAX_BYTES = 103;

/**
 * A socket in the data folder, 0600: whoever may open it is the user the
 * service runs as. Never a route of the gateway, which a proxy may publish.
 * The folder is held by then (`data-lock.ts`), so one found there is a leftover.
 */
export function controlSocketPath(dataDir: string): string {
  return join(dataDir, 'control.sock');
}

type ControlRoute = (control: ServerControl, asked: URLSearchParams) => unknown;

/** One row for each command of the running service. */
const ROUTES: Record<string, ControlRoute> = {
  'GET /status': (control) => control.status(),
  'POST /code': (control) => control.code(),
  'POST /pair': (control, asked) =>
    control.pair(asked.get('label') ?? '', {
      key: asked.get('key'),
      named: asked.get('access'),
    }),
  'GET /launch': (control, asked) =>
    control.launch({
      runId: asked.get('run') ?? '',
      memberId: asked.get('member'),
      sessionId: asked.get('session'),
    }),
  'POST /update': (control, asked) =>
    control.updates.follow(asked.get('version') ?? '', {
      atOnce: asked.has('at-once'),
      again: asked.has('again'),
    }),
  'POST /give-way': (control, asked) =>
    control.updates.giveWay(asked.get('id') ?? ''),
  'POST /connect': (control, asked) =>
    control.joining.connect(
      asked.get('session') ?? '',
      asked.get('address') ?? '',
    ),
  'POST /accept': (control, asked) =>
    control.joining.accept(asked.get('line') ?? '', asked.get('given') ?? ''),
  'GET /macs': (control) => control.joining.macs(),
  'POST /macs/remove': (control, asked) =>
    control.joining.remove(asked.get('id') ?? ''),
  'GET /sign-ins': (control) => control.signIns.unended(),
  'POST /sign-ins/done': async (control, asked) => {
    await control.signIns.dismiss(signInIdSchema.parse(asked.get('id')));
    return {};
  },
  'GET /keys': (control) => control.keys.state(),
  'POST /keys': (control, asked) =>
    control.keys.create(
      accessKeyNameSchema.parse(asked.get('name')),
      accessKeyRightSchema.parse(asked.get('right')),
    ),
  'POST /keys/revoke': (control, asked) =>
    control.keys.revoke(accessKeyIdSchema.parse(asked.get('id'))),
};

export async function serveControl(
  path: string,
  control: ServerControl,
): Promise<Server> {
  if (Buffer.byteLength(path) > SOCKET_PATH_MAX_BYTES) {
    throw new Error(
      `the data folder's path is too long for a socket: ${dirname(path)}`,
    );
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  rmSync(path, { force: true });
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://control');
    const answer = (status: number, body: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const route = ROUTES[`${req.method} ${url.pathname}`];
    if (route === undefined) {
      answer(404, { error: 'not found' });
      return;
    }
    Promise.resolve()
      .then(() => route(control, url.searchParams))
      .then(
        (body) => answer(200, body),
        (error: unknown) =>
          answer(503, {
            error: error instanceof Error ? error.message : String(error),
          }),
      );
  });
  await new Promise<void>((resolve, reject) => {
    const before = process.umask(0o177);
    server.once('error', reject);
    server.listen(path, () => {
      server.removeListener('error', reject);
      resolve();
    });
    process.umask(before);
  });
  chmodSync(path, 0o600);
  return server;
}

export function askControl(
  socketPath: string,
  method: 'GET' | 'POST',
  path: string,
  timeout = 10_000,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, method, path, timeout }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          error?: string;
        };
        if (res.statusCode === 200) {
          resolve(body);
        } else {
          reject(new Error(body.error ?? `answered ${res.statusCode}`));
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('the service is silent')));
    req.on('error', (error: NodeJS.ErrnoException) => {
      const code = error.code ?? '';
      reject(
        ['ENOENT', 'ECONNREFUSED', 'EACCES'].includes(code)
          ? new ServerNotRunningError(
              code === 'EACCES'
                ? 'Geniro runs as another user here. Sign in to this machine as that user.'
                : 'Geniro is not running here. Start it: sudo systemctl start geniro',
            )
          : error,
      );
    });
    req.end();
  });
}
