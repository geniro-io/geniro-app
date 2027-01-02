import { randomBytes } from 'node:crypto';
import { createServer, type Server, type ServerResponse } from 'node:http';

const MAX_QUERY_CHARS = 8_000;

const PAGE = (title: string, words: string): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark">
<style>body{font:15px/1.5 -apple-system,system-ui,sans-serif;display:grid;place-content:center;min-height:90vh;text-align:center}h1{font-size:18px;margin:0 0 4px}p{margin:0;opacity:.7}</style>
</head><body><h1>${title}</h1><p>${words}</p><script>window.close()</script></body></html>`;

/** An address of this computer as a sign-in page may name it; `localhost` is either of the others, by the browser's choice. */
export const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'] as const;

export interface ReturnAddress {
  host: (typeof LOOPBACK_HOSTS)[number];
  /** 0 where any will do. */
  port: number;
  path: string;
}

/** The addresses a program that waits at `host` may be behind. */
export function addressesOf(host: ReturnAddress['host']): string[] {
  return host === 'localhost' ? ['127.0.0.1', '[::1]'] : [host];
}

export interface BrowserReturn {
  readonly port: number;
  /** A page of ours that sends the browser on: the address it leads to can hold a token, and a command line may not. */
  startAt(address: string): string;
  /** What the browser brought back; rejects when it did not come in time or was given up. */
  readonly returned: Promise<URLSearchParams>;
  close(): void;
}

/**
 * Waits on this computer's loopback for a browser to come back from a sign-in.
 * One page, answered once: whatever else is asked gets nothing.
 */
export async function awaitBrowserReturn({
  to,
  signal,
  take = async () => null,
}: {
  /** Where the page sends the browser back to, or null when it sends it nowhere. */
  to: ReturnAddress | null;
  signal: AbortSignal;
  /** Has the answer used before the browser is told how it went, or names one more page to send it to. */
  take?: (query: URLSearchParams) => Promise<string | null>;
}): Promise<BrowserReturn> {
  signal.throwIfAborted();
  const start = `/start/${randomBytes(16).toString('hex')}`;
  let onward: string | null = null;
  let settle: {
    resolve: (query: URLSearchParams) => void;
    reject: (reason: unknown) => void;
  } | null = null;
  const returned = new Promise<URLSearchParams>((resolve, reject) => {
    settle = { resolve, reject };
  });
  returned.catch(() => undefined);
  let used = false;
  const answer = async (url: URL, response: ServerResponse): Promise<void> => {
    if (url.pathname === start && onward !== null) {
      sendOn(response, onward);
      return;
    }
    if (
      url.pathname !== to?.path ||
      used ||
      url.search.length > MAX_QUERY_CHARS
    ) {
      response.writeHead(404).end();
      return;
    }
    used = true;
    let failed = false;
    try {
      const next = await take(url.searchParams);
      if (next !== null) {
        onward = next;
        used = false;
        sendOn(response, next);
        return;
      }
      settle?.resolve(url.searchParams);
    } catch (error) {
      failed = true;
      settle?.reject(error);
    }
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    });
    response.end(
      failed || url.searchParams.has('error')
        ? PAGE('Not signed in', 'Go back to Geniro to see why.')
        : PAGE('Signed in', 'You can close this tab and go back to Geniro.'),
    );
  };
  const { host, port }: Pick<ReturnAddress, 'host' | 'port'> = to ?? {
    host: '127.0.0.1',
    port: 0,
  };
  const addresses = addressesOf(host);
  const servers: Server[] = [];
  let bound = port;
  try {
    for (const address of addresses) {
      const server = createServer((request, response) => {
        // A kept connection would bring the next sign-in's browser to this one.
        response.setHeader('connection', 'close');
        if (request.method !== 'GET') {
          response.writeHead(405).end();
          return;
        }
        void answer(new URL(request.url ?? '/', 'http://127.0.0.1'), response);
      });
      const taken = await listen(server, address, bound);
      if (taken !== null) {
        bound = taken;
        servers.push(server);
      }
    }
  } catch (error) {
    servers.forEach((server) => server.close());
    throw error;
  }
  const close = (): void => {
    signal.removeEventListener('abort', giveUp);
    servers.forEach((server) => server.close());
    settle?.reject(new Error('The sign-in was given up.'));
  };
  const giveUp = (): void => {
    settle?.reject(signal.reason);
    close();
  };
  signal.addEventListener('abort', giveUp, { once: true });
  return {
    port: bound,
    startAt: (address) => {
      onward = address;
      return `http://${addresses[0]}:${bound}${start}`;
    },
    returned,
    close,
  };
}

function sendOn(response: ServerResponse, address: string): void {
  response.writeHead(302, {
    location: address,
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
  });
  response.end();
}

/** The port it listens on, or null where this computer has no such address. */
function listen(
  server: Server,
  address: string,
  port: number,
): Promise<number | null> {
  return new Promise((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT') {
        resolve(null);
        return;
      }
      reject(
        error.code === 'EADDRINUSE'
          ? new Error(
              `Another program on this Mac holds port ${port}, which this sign-in comes back to. Finish the other sign-in and try again.`,
            )
          : error,
      );
    });
    server.listen(port, address.replace(/[[\]]/g, ''), () => {
      const address = server.address();
      resolve(typeof address === 'object' && address ? address.port : port);
    });
  });
}
