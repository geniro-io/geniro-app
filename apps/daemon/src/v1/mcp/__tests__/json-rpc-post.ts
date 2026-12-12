import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * One JSON-RPC request to an MCP route, through a real HTTP server, as a CLI
 * sends it. `serve` gets the request and reply the way the Fastify route
 * hands them to its handler.
 */
export interface ServedRoute {
  url: URL;
  close(): Promise<void>;
}

/**
 * An MCP route served on a real loopback HTTP server for as long as a test
 * needs it, so an SDK client can connect and send several requests.
 */
export async function serveRoute(
  path: string,
  serve: (req: FastifyRequest, reply: FastifyReply) => Promise<void>,
): Promise<ServedRoute> {
  const http = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body: unknown = chunks.length
        ? JSON.parse(Buffer.concat(chunks).toString('utf8'))
        : undefined;
      void serve(
        {
          raw: req,
          url: req.url ?? path,
          body,
          headers: req.headers,
        } as unknown as FastifyRequest,
        { raw: res, hijack: () => {} } as unknown as FastifyReply,
      );
    });
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  return {
    url: new URL(`http://127.0.0.1:${port}${path}`),
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}

export async function postJsonRpc(
  path: string,
  payload: unknown,
  serve: (req: FastifyRequest, reply: FastifyReply) => Promise<void>,
): Promise<Record<string, unknown>> {
  const http = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body: unknown = chunks.length
        ? JSON.parse(Buffer.concat(chunks).toString('utf8'))
        : undefined;
      void serve(
        {
          raw: req,
          url: req.url ?? path,
          body,
          headers: req.headers,
        } as unknown as FastifyRequest,
        { raw: res, hijack: () => {} } as unknown as FastifyReply,
      );
    });
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(payload),
    });
    return JSON.parse(await res.text()) as Record<string, unknown>;
  } finally {
    http.close();
  }
}
