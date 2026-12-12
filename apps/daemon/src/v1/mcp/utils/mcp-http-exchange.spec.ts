import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';

import { type ServedRoute, serveRoute } from '../__tests__/json-rpc-post';
import { McpHttpExchange } from './mcp-http-exchange';

const routes: ServedRoute[] = [];

afterEach(async () => {
  await Promise.all(routes.splice(0).map((route) => route.close()));
});

const initialize = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'cli', version: '1.0.0' },
  },
};

describe('McpHttpExchange', () => {
  it('answers a request whose server cannot be built with a bare JSON-RPC error, its reason kept out', async () => {
    const exchange = new McpHttpExchange(new Logger('test'));
    const route = await serveRoute('/v1/mcp/run-1/agent', (req, reply) =>
      exchange.serve(
        req,
        reply,
        () => {
          throw new Error('/Users/someone/secret/path is missing');
        },
        'run run-1/agent',
      ),
    );
    routes.push(route);

    const response = await fetch(route.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(initialize),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      jsonrpc: '2.0',
      error: { code: -32603, message: 'internal error' },
      id: null,
    });
  });
});
