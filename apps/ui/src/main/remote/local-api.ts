import { createServer, type Server } from 'node:http';

import type { AccessKeys } from './access-keys';
import type { ApiDoor } from './access-keys.service';
import { API_PREFIX, type ApiGate, refuse } from './api-gate';
import { isServerHost, sameOriginAsHost } from './host-guard';

export interface LocalApiOptions {
  keys: AccessKeys;
  gate: ApiGate;
  /** `Settings.remoteWorkEnabled`, read at each {@link LocalApi.sync}. */
  enabled: () => boolean;
}

/**
 * The Mac's own door for programs: a loopback port apart from phone access,
 * which listens on the whole network. It is there only while remote work is on
 * and there is a key, and keeps the port it was first given.
 */
export class LocalApi implements ApiDoor {
  private server: Server | null = null;
  private failure: string | null = null;
  /** One change at a time: a key made while the listener closes must open it again. */
  private changing: Promise<void> = Promise.resolve();

  constructor(private readonly options: LocalApiOptions) {}

  sync(): Promise<void> {
    this.changing = this.changing.then(async () => {
      const wanted =
        this.options.enabled() && this.options.keys.list().length > 0;
      this.failure = null;
      if (!wanted) {
        await this.close();
      } else if (this.server === null) {
        await this.listen().catch((error: unknown) => {
          this.failure = error instanceof Error ? error.message : String(error);
        });
      }
    });
    return this.changing;
  }

  stop(): Promise<void> {
    this.changing = this.changing.then(() => this.close());
    return this.changing;
  }

  url(): string | null {
    const port = this.port();
    return port === null ? null : `http://127.0.0.1:${port}`;
  }

  /** Why it does not listen though it should; null otherwise. */
  problem(): string | null {
    return this.failure;
  }

  private port(): number | null {
    const address = this.server?.address();
    return typeof address === 'object' && address !== null
      ? address.port
      : null;
  }

  private async listen(): Promise<void> {
    const kept = this.options.keys.port();
    const server = createServer((req, res) => {
      if (!isServerHost(req.headers.host, [])) {
        refuse(res, 403, 'FORBIDDEN_HOST', 'Use the address 127.0.0.1');
        return;
      }
      const { origin } = req.headers;
      if (origin !== undefined && !sameOriginAsHost(origin, req.headers.host)) {
        refuse(res, 403, 'FORBIDDEN_ORIGIN', 'A web page cannot use this API');
        return;
      }
      const url = URL.canParse(req.url ?? '/', 'http://internal')
        ? new URL(req.url ?? '/', 'http://internal')
        : null;
      if (url === null || !url.pathname.startsWith(API_PREFIX)) {
        refuse(res, 404, 'NOT_FOUND', 'There is no such address');
        return;
      }
      void this.options.gate.handle(req, res, url);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', (error: NodeJS.ErrnoException) => {
        reject(
          error.code === 'EADDRINUSE'
            ? new Error(
                `Another program took port ${kept}, which your programs know. Close it and turn Remote work off and on again.`,
              )
            : error,
        );
      });
      server.listen(kept ?? 0, '127.0.0.1', resolve);
    });
    this.server = server;
    const port = this.port();
    if (kept === null && port !== null) {
      this.options.keys.rememberPort(port);
    }
  }

  private async close(): Promise<void> {
    const { server } = this;
    this.server = null;
    if (server === null) {
      return;
    }
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}
