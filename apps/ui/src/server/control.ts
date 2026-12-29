import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { dirname, join } from 'node:path';

import {
  accessKeyIdSchema,
  accessKeyNameSchema,
  accessKeyRightSchema,
} from '../main/ipc-schemas';
import type { AccessKeysService } from '../main/remote/access-keys.service';
import type { MachinePairing, MachineServiceStatus } from '../shared/machines';

/** What the running service answers its own `geniro` command. */
export interface ServerControl {
  status: () => MachineServiceStatus;
  /** A six-digit code for a phone or a browser, typed on its pairing screen. */
  code: () => { code: string; expiresAt: string | null };
  /** A session for the app that asked over SSH. */
  pair: (label: string) => MachinePairing;
  keys: Pick<AccessKeysService, 'state' | 'create' | 'revoke'>;
}

/** The service is not running, or another user runs it. */
export class ServerNotRunningError extends Error {}

/** Longer than this, a socket path is cut by the kernel. */
const SOCKET_PATH_MAX_BYTES = 103;

/**
 * A socket in the data folder, 0600: whoever may open it is the user the
 * service runs as. Never a route of the gateway, which a proxy may publish.
 */
export function controlSocketPath(dataDir: string): string {
  return join(dataDir, 'control.sock');
}

export async function serveControl(
  path: string,
  control: ServerControl,
): Promise<Server> {
  if (Buffer.byteLength(path) > SOCKET_PATH_MAX_BYTES) {
    throw new Error(
      `the data folder's path is too long for a socket: ${dirname(path)}`,
    );
  }
  if (await answers(path)) {
    throw new Error(`Geniro already runs on ${dirname(path)}`);
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  rmSync(path, { force: true });
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://control');
    const answer = (status: number, body: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const fail = (error: unknown): void =>
      answer(503, {
        error: error instanceof Error ? error.message : String(error),
      });
    const settle = (made: Promise<unknown>): void => {
      made.then((body) => answer(200, body), fail);
    };
    try {
      if (req.method === 'GET' && url.pathname === '/keys') {
        answer(200, control.keys.state());
      } else if (req.method === 'POST' && url.pathname === '/keys') {
        settle(
          control.keys.create(
            accessKeyNameSchema.parse(url.searchParams.get('name')),
            accessKeyRightSchema.parse(url.searchParams.get('right')),
          ),
        );
      } else if (req.method === 'POST' && url.pathname === '/keys/revoke') {
        settle(
          control.keys.revoke(
            accessKeyIdSchema.parse(url.searchParams.get('id')),
          ),
        );
      } else if (req.method === 'GET' && url.pathname === '/status') {
        answer(200, control.status());
      } else if (req.method === 'POST' && url.pathname === '/code') {
        answer(200, control.code());
      } else if (req.method === 'POST' && url.pathname === '/pair') {
        answer(200, control.pair(url.searchParams.get('label') ?? ''));
      } else {
        answer(404, { error: 'not found' });
      }
    } catch (error) {
      fail(error);
    }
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

async function answers(path: string): Promise<boolean> {
  return askControl(path, 'GET', '/status').then(
    () => true,
    (error: unknown) => !(error instanceof ServerNotRunningError),
  );
}

export function askControl(
  socketPath: string,
  method: 'GET' | 'POST',
  path: string,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = request(
      { socketPath, method, path, timeout: 10_000 },
      (res) => {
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
      },
    );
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
