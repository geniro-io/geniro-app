import { randomUUID } from 'node:crypto';
import { createServer, request, type Server } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';

import { REMOTE_VIA_HEADER } from '../../../auth/remote-marker';
import type { DaemonInfo } from '../../../utils/handshake';
import { MACHINE_LOCATION_PREFIX } from '../../machines/machines.types';

export const MACHINE_ID = 'dev-server';
export const LOCATION = `${MACHINE_LOCATION_PREFIX}${MACHINE_ID}`;
export const SOURCE = {
  repositoryUrl: 'https://example.test/acme/shelf.git',
  ref: 'main',
  pushed: true,
  folder: '',
};

/**
 * The way from this Mac to a server's daemon as the tunnel and the gateway are:
 * the owner's session lets a request in, the launch token goes on beyond it,
 * and the bridge puts a chat in `cwd`. `cut` ends every connection and takes no
 * new one; `cutAfter` ends every one once they have carried that many bytes
 * back between them; `loseCopies` leaves that many asks for a copy unanswered;
 * `holdCopy` keeps the next copy back until it is let go; `facts` stands in
 * for what the server says it speaks; `loseStart` breaks the next answer to a
 * start off after its headers, and with `cut` takes the way there with it;
 * `failStart` answers the next start with an error once the server made it.
 */
export class Gateway {
  readonly session = randomUUID();
  readonly seen: { method: string; path: string; via: unknown }[] = [];
  readonly calls: { channel: string; args: unknown[] }[] = [];
  private startLost: { cut: boolean } | null = null;
  private startFailed = false;
  facts: { status: number; body: unknown } | null = null;
  private left: number | null = null;
  private lost = 0;
  private held: { asked: () => void; released: Promise<void> } | null = null;
  private readonly sockets = new Set<Socket>();
  private port = 0;
  private open = true;
  private readonly server: Server;

  constructor(
    private readonly daemon: () => DaemonInfo,
    private readonly cwd: string,
  ) {
    this.server = createServer((incoming, outgoing) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => {
        const path = incoming.url ?? '/';
        this.seen.push({
          method: incoming.method ?? '',
          path,
          via: incoming.headers[REMOTE_VIA_HEADER],
        });
        if (!(incoming.headers.cookie ?? '').includes(this.session)) {
          outgoing.writeHead(401).end();
          return;
        }
        if (path === '/__geniro/bridge') {
          const call = JSON.parse(Buffer.concat(chunks).toString()) as {
            channel: string;
            args: unknown[];
          };
          this.calls.push(call);
          outgoing.writeHead(200, { 'content-type': 'application/json' });
          outgoing.end(
            JSON.stringify({
              value: { cwd: this.cwd, projectId: null, startSha: null },
            }),
          );
          return;
        }
        if (this.facts !== null && path === '/v1/machine-exchange') {
          outgoing.writeHead(this.facts.status, {
            'content-type': 'application/json',
          });
          outgoing.end(JSON.stringify(this.facts.body));
          return;
        }
        if (this.lost > 0 && path.endsWith('/copy')) {
          this.lost -= 1;
          incoming.socket.destroy();
          return;
        }
        const { host, port, token } = this.daemon();
        const onward = request(
          {
            host,
            port,
            method: incoming.method,
            path,
            headers: { ...incoming.headers, authorization: `Bearer ${token}` },
          },
          (answer) => {
            let released = Promise.resolve();
            if (this.held !== null && path.endsWith('/copy')) {
              const { asked } = this.held;
              ({ released } = this.held);
              this.held = null;
              asked();
            }
            void released.then(() => {
              if (this.startFailed && path === '/v1/machine-exchange/chats') {
                this.startFailed = false;
                answer.resume().on('end', () => {
                  outgoing.writeHead(500, {
                    'content-type': 'application/json',
                  });
                  outgoing.end(
                    JSON.stringify({ code: 'INTERNAL_SERVER_ERROR' }),
                  );
                });
                return;
              }
              outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
              if (
                this.startLost !== null &&
                path === '/v1/machine-exchange/chats'
              ) {
                const { cut } = this.startLost;
                this.startLost = null;
                answer.destroy();
                outgoing.write('{', () => {
                  outgoing.destroy();
                  if (cut) {
                    this.cut();
                  }
                });
                return;
              }
              answer.on('data', (chunk: Buffer) => {
                if (this.left !== null) {
                  this.left -= chunk.length;
                }
                if (this.left !== null && this.left < 0) {
                  outgoing.destroy();
                  answer.destroy();
                  return;
                }
                outgoing.write(chunk);
              });
              answer.on('end', () => outgoing.end());
            });
          },
        );
        onward.on('error', () => outgoing.destroy());
        onward.end(Buffer.concat(chunks));
      });
    });
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('error', () => undefined);
      socket.on('close', () => this.sockets.delete(socket));
      if (!this.open) {
        socket.destroy();
      }
    });
    this.server.on('upgrade', (incoming, socket: Socket, head) => {
      const { host, port, token } = this.daemon();
      const onward = connect(port, host, () => {
        const headers = Object.entries(incoming.headers)
          .map(([name, value]) => `${name}: ${String(value)}`)
          .join('\r\n');
        onward.write(
          `GET ${incoming.url}&token=${token} HTTP/1.1\r\n${headers}\r\n\r\n`,
        );
        onward.write(head);
        onward.pipe(socket).pipe(onward);
      });
      onward.on('error', () => socket.destroy());
      socket.on('error', () => onward.destroy());
      socket.on('close', () => onward.destroy());
    });
  }

  async listen(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, '127.0.0.1', resolve);
    });
    this.port = (this.server.address() as AddressInfo).port;
  }

  cut(): void {
    this.open = false;
    for (const socket of this.sockets) {
      socket.destroy();
    }
  }

  cutAfter(bytes: number | null): void {
    this.left = bytes;
  }

  loseCopies(count: number): void {
    this.lost = count;
  }

  loseStart(cut = false): void {
    this.startLost = { cut };
  }

  failStart(): void {
    this.startFailed = true;
  }

  holdCopy(): { asked: Promise<void>; release: () => void } {
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const asked = new Promise<void>((resolve) => {
      this.held = { asked: resolve, released };
    });
    return { asked, release };
  }

  /** The bytes `cutAfter` gave are carried, and an answer was cut. */
  get spent(): boolean {
    return this.left !== null && this.left < 0;
  }

  mend(): void {
    this.open = true;
  }

  link(state: 'ready' | 'no-answer' | 'needs-update' = 'ready') {
    return {
      id: MACHINE_ID,
      name: 'Dev server',
      geniroId: 'server-geniro',
      state,
      silentSince: state === 'no-answer' ? new Date().toISOString() : null,
      port: this.port,
      session: this.session,
    };
  }

  async close(): Promise<void> {
    this.cut();
    await new Promise<void>((resolve) => {
      this.server.close(() => resolve());
    });
  }
}
