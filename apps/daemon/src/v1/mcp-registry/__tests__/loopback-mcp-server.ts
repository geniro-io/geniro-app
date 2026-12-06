import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

export interface LoopbackMcpOffers {
  /** Each tool answers with its own name as text. */
  tools?: readonly string[];
  prompts?: readonly string[];
  /** The port to listen on; 0 picks a free one. */
  port?: number;
}

export interface LoopbackMcpServer {
  url: string;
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
  const http = createServer((request, response) => {
    const mcp = offeredServer(offers);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    response.on('close', () => {
      void transport.close();
      void mcp.close();
    });
    void mcp
      .connect(transport)
      .then(() => transport.handleRequest(request, response));
  });
  await new Promise<void>((resolve) => {
    http.listen(offers.port ?? 0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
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
