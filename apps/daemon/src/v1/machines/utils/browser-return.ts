import { randomBytes } from 'node:crypto';
import { createServer, type Server, type ServerResponse } from 'node:http';

const MAX_QUERY_CHARS = 8_000;

const PAGE = (title: string, words: string): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark">
<style>body{font:15px/1.5 -apple-system,system-ui,sans-serif;display:grid;place-content:center;min-height:90vh;text-align:center}h1{font-size:18px;margin:0 0 4px}p{margin:0;opacity:.7}</style>
</head><body><h1>${title}</h1><p>${words}</p><script>window.close()</script></body></html>`;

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
  path,
  port,
  signal,
  take = async () => undefined,
}: {
  path: string;
  /** The port the sign-in names, or 0 where any will do. */
  port: number;
  signal: AbortSignal;
  /** Has the answer used before the browser is told how it went. */
  take?: (query: URLSearchParams) => Promise<void>;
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
      response.writeHead(302, {
        location: onward,
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
      });
      response.end();
      return;
    }
    if (url.pathname !== path || used || url.search.length > MAX_QUERY_CHARS) {
      response.writeHead(404).end();
      return;
    }
    used = true;
    let failed = false;
    try {
      await take(url.searchParams);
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
  const server = createServer((request, response) => {
    if (request.method !== 'GET') {
      response.writeHead(405).end();
      return;
    }
    void answer(new URL(request.url ?? '/', 'http://127.0.0.1'), response);
  });
  const bound = await listen(server, port);
  const close = (): void => {
    signal.removeEventListener('abort', giveUp);
    server.close();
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
      return `http://127.0.0.1:${bound}${start}`;
    },
    returned,
    close,
  };
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) =>
      reject(
        error.code === 'EADDRINUSE'
          ? new Error(
              `Another program on this Mac holds port ${port}, which this sign-in comes back to. Finish the other sign-in and try again.`,
            )
          : error,
      ),
    );
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      resolve(typeof address === 'object' && address ? address.port : port);
    });
  });
}
