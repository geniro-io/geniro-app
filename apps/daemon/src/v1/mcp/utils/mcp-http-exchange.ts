import type { ServerResponse } from 'node:http';

import {
  createMcpHandler,
  isLegacyRequest,
  type McpHttpHandler,
  type Server,
  WebStandardStreamableHTTPServerTransport,
} from '@modelcontextprotocol/server';
import type { Logger } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { closeQuietly } from '../../teams/utils/close-quietly';

/** Builds the fresh per-request server; `gone` trips when the response's socket closes. */
export type McpServerBuilder = (gone: AbortSignal) => Server;

const HOP_BY_HOP = new Set([
  'connection',
  'content-length',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
]);

/**
 * Serves one stateless MCP POST from Fastify to a per-request SDK server, in
 * whichever protocol era the client speaks. A 2025-era request (no per-request
 * `_meta` envelope) is answered by a fresh server over a JSON-response
 * streamable transport, exactly as before 2026-07-28; anything else goes to the
 * SDK's modern handler, whose factory picks up the builder this request filed.
 *
 * Errors are answered in-protocol: the global ExceptionsFilter's Nest-shaped
 * body is one an MCP client cannot parse, so nothing may escape to it.
 */
export class McpHttpExchange {
  private readonly builders = new WeakMap<Request, () => Server>();
  private readonly modern: McpHttpHandler;

  constructor(private readonly logger: Logger) {
    this.modern = createMcpHandler(
      ({ requestInfo }) => {
        const build =
          requestInfo === undefined
            ? undefined
            : this.builders.get(requestInfo);
        if (build === undefined) {
          throw new Error('MCP request reached the handler without a server');
        }
        return build();
      },
      {
        legacy: 'reject',
        logger: {
          debug: (...parts: unknown[]) =>
            logger.debug(parts.map(String).join(' ')),
          warn: (...parts: unknown[]) =>
            logger.warn(parts.map(String).join(' ')),
        },
        onerror: (error) => logger.debug(`MCP exchange: ${error.message}`),
      },
    );
  }

  async serve(
    req: FastifyRequest,
    reply: FastifyReply,
    build: McpServerBuilder,
    describe: string,
  ): Promise<void> {
    reply.hijack();
    const res = reply.raw;
    // The ONE signal that says a reply can no longer be delivered. A client
    // that drops the connection never sends `notifications/cancelled`.
    const gone = new AbortController();
    const teardown: { close(): Promise<void> }[] = [];
    res.on('close', () => {
      // BEFORE the teardown: a handler still blocked on a callee has to learn
      // that its reader has gone while it can still decline what it waited for.
      gone.abort();
      teardown.forEach(closeQuietly);
    });
    try {
      const request = webRequest(req, gone.signal);
      let response: Response;
      if (await isLegacyRequest(request, req.body)) {
        const server = build(gone.signal);
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        teardown.push(transport, server);
        await server.connect(transport);
        response = await transport.handleRequest(request, {
          parsedBody: req.body,
        });
      } else {
        this.builders.set(request, () => build(gone.signal));
        response = await this.modern.fetch(request, { parsedBody: req.body });
      }
      await pipeResponse(response, res);
    } catch (err) {
      // The real message may carry internal paths: it stays in the daemon log.
      this.logger.error(
        `MCP request failed for ${describe}: ${err instanceof Error ? err.message : String(err)}`,
      );
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
      }
      if (!res.writableEnded) {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32603, message: 'internal error' },
            id: null,
          }),
        );
      }
    }
  }
}

function webRequest(req: FastifyRequest, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || HOP_BY_HOP.has(name)) {
      continue;
    }
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const method = req.raw.method ?? 'POST';
  return new Request(
    `http://${req.headers.host ?? '127.0.0.1'}${req.raw.url ?? '/'}`,
    {
      method,
      headers,
      signal,
      ...(req.body === undefined || method === 'GET' || method === 'HEAD'
        ? {}
        : { body: JSON.stringify(req.body) }),
    },
  );
}

async function pipeResponse(
  response: Response,
  res: ServerResponse,
): Promise<void> {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    headers[name] = value;
  });
  res.writeHead(response.status, headers);
  if (response.body === null) {
    res.end();
    return;
  }
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || res.destroyed) {
        break;
      }
      res.write(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    if (!res.writableEnded) {
      res.end();
    }
  }
}
