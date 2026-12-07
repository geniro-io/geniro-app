import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

export interface LoopbackMcpOffers {
  /** Each tool answers with its own name as text. */
  tools?: readonly string[];
  prompts?: readonly string[];
  /** The port to listen on; 0 picks a free one. */
  port?: number;
  /** Each answer waits this long; read at every request, so a test can slow a live server down. */
  delayMs?: number;
  /** A request without `Authorization: Bearer <key>` answers 401. */
  key?: string;
}

export interface LoopbackMcpServer {
  url: string;
  /** Sessions opened so far: an initialize request, or an SSE stream for the older transport. */
  initializes(): number;
  close(): Promise<void>;
}

/**
 * A real Streamable HTTP MCP server on 127.0.0.1 offering what it is given.
 * Stateless: every request gets its own server and transport, so a client
 * can connect again to the same address.
 */
export async function startLoopbackMcpServer(
  offers: LoopbackMcpOffers = {},
): Promise<LoopbackMcpServer> {
  let initializes = 0;
  const http = createServer((request, response) => {
    if (
      offers.key !== undefined &&
      request.headers.authorization !== `Bearer ${offers.key}`
    ) {
      response.writeHead(401).end();
      return;
    }
    void bodyOf(request)
      .then((body) => {
        if (isInitialize(body)) {
          initializes += 1;
        }
        return later(offers.delayMs ?? 0).then(() => body);
      })
      .then((body) => {
        const mcp = offeredServer(offers);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
        });
        response.on('close', () => {
          void transport.close();
          void mcp.close();
        });
        return mcp
          .connect(transport)
          .then(() => transport.handleRequest(request, response, body));
      })
      .catch(() => {
        response.writeHead(400).end();
      });
  });
  await new Promise<void>((resolve) => {
    http.listen(offers.port ?? 0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    initializes: () => initializes,
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}

/**
 * An SSE-only MCP server on 127.0.0.1, the older transport: GET /sse opens the
 * stream and names where to POST, and every other request, a Streamable HTTP
 * one included, answers 404.
 */
export async function startLoopbackSseMcpServer(
  offers: LoopbackMcpOffers = {},
): Promise<LoopbackMcpServer> {
  const streams = new Map<string, SSEServerTransport>();
  let opened = 0;
  const http = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method === 'GET' && url.pathname === '/sse') {
      opened += 1;
      const mcp = offeredServer(offers);
      const transport = new SSEServerTransport('/messages', response);
      streams.set(transport.sessionId, transport);
      response.on('close', () => {
        streams.delete(transport.sessionId);
        void mcp.close();
      });
      void mcp.connect(transport);
      return;
    }
    const stream =
      request.method === 'POST' && url.pathname === '/messages'
        ? streams.get(url.searchParams.get('sessionId') ?? '')
        : undefined;
    if (stream === undefined) {
      response.writeHead(404).end();
      return;
    }
    void stream.handlePostMessage(request, response);
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/sse`,
    initializes: () => opened,
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  if (request.method !== 'POST') {
    return undefined;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function isInitialize(body: unknown): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { method?: unknown }).method === 'initialize'
  );
}

export interface SilentServer {
  url: string;
  /** The requests it took, by method: `POST`, `GET`. */
  requests(): string[];
  close(): Promise<void>;
}

/** An HTTP server on 127.0.0.1 that takes every request and never answers one. */
export async function startSilentServer(): Promise<SilentServer> {
  const seen: string[] = [];
  const http = createServer((request) => {
    seen.push(request.method ?? '');
    request.resume();
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    requests: () => [...seen],
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}

function later(ms: number): Promise<void> {
  return ms <= 0
    ? Promise.resolve()
    : new Promise((resolve) => {
        setTimeout(resolve, ms);
      });
}

/** A loopback port nothing listens on: bound, read and released. */
export async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => {
    probe.listen(0, '127.0.0.1', resolve);
  });
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => {
    probe.close(() => resolve());
  });
  return port;
}

function offeredServer(offers: LoopbackMcpOffers): McpServer {
  const mcp = new McpServer({ name: 'loopback', version: '1.0.0' });
  for (const name of offers.tools ?? []) {
    mcp.registerTool(name, { description: `${name} tool` }, () => ({
      content: [{ type: 'text', text: name }],
    }));
  }
  for (const name of offers.prompts ?? []) {
    mcp.registerPrompt(name, {}, () => ({ messages: [] }));
  }
  return mcp;
}
