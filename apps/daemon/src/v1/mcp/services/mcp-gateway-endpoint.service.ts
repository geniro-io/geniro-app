import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  CallToolRequestSchema,
  type CallToolResult,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  type ListPromptsResult,
  ListResourcesRequestSchema,
  type ListResourcesResult,
  ListResourceTemplatesRequestSchema,
  type ListResourceTemplatesResult,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { RUNTIME_TOKEN, type RuntimeInfo } from '../../../auth/runtime';
import {
  MCP_GATEWAY_SERVER_PREFIX,
  MCP_GATEWAY_TOOLS_HIDDEN_QUERY,
} from '../../agents/utils/mcp-gateway';
import {
  McpGatewayService,
  McpServerUnreachableError,
} from '../../mcp-registry/services/mcp-gateway.service';
import type { McpListKind } from '../../mcp-registry/services/mcp-server-lists.store';
import { closeQuietly } from '../../teams/utils/close-quietly';
import { gatewayServerInstructions } from '../code-mode/mcp/mcp.capability';
import {
  allTools,
  listedToolName,
  originalToolName,
} from '../utils/gateway-tool-names';

/** A gateway tool call's own deadline; the CLI's tool timeout is the one it lives by. */
const GATEWAY_CALL_TIMEOUT_MS = 24 * 60 * 60 * 1000;

/**
 * One registry server served to a member as an MCP server of its own
 * (`POST /v1/mcp/<runId>/<memberId>/servers/geniro_<name>`): every request is
 * passed to Geniro's client of that server — tools (none listed in code mode,
 * where `execute` reaches them), prompts and resources. Stateless, like
 * `McpServerService`: a fresh SDK server per POST.
 */
@Injectable()
export class McpGatewayEndpointService {
  private readonly logger = new Logger(McpGatewayEndpointService.name);

  constructor(
    private readonly gateway: McpGatewayService,
    @Inject(RUNTIME_TOKEN) private readonly runtime: RuntimeInfo,
  ) {}

  async handlePost(
    runId: string,
    memberId: string,
    serverName: string,
    req: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    reply.hijack();
    const res = reply.raw;
    try {
      const listsTools = !(req.url.split('?')[1] ?? '')
        .split('&')
        .includes(MCP_GATEWAY_TOOLS_HIDDEN_QUERY);
      const server = this.buildServer(runId, memberId, serverName, listsTools);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on('close', () => {
        closeQuietly(transport);
        closeQuietly(server);
      });
      await server.connect(transport);
      await transport.handleRequest(req.raw, res, req.body);
    } catch (err) {
      this.logger.error(
        `MCP gateway request failed for run ${runId}/${memberId} (${serverName}): ${err instanceof Error ? err.message : String(err)}`,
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

  private buildServer(
    runId: string,
    memberId: string,
    serverName: string,
    listsTools: boolean,
  ): Server {
    const name = serverName.startsWith(MCP_GATEWAY_SERVER_PREFIX)
      ? serverName.slice(MCP_GATEWAY_SERVER_PREFIX.length)
      : '';
    const instructions =
      name === ''
        ? null
        : gatewayServerInstructions(
            name,
            this.gateway.copiesOff(runId, memberId).get(name) ?? [],
            !listsTools,
          );
    const server = new Server(
      { name: serverName, version: this.runtime.version },
      {
        capabilities: { tools: {}, prompts: {}, resources: {} },
        ...(instructions === null ? {} : { instructions }),
      },
    );
    const via = async <T>(
      work: (client: Client) => Promise<T>,
      serve: (
        work: (client: Client) => Promise<T>,
      ) => Promise<{ value: T } | null> = (work) =>
        this.gateway.use(runId, memberId, name, (client) => work(client)),
    ): Promise<T> => {
      let served: { value: T } | null;
      try {
        served = await serve(work);
      } catch (err) {
        if (
          err instanceof McpError ||
          err instanceof McpServerUnreachableError
        ) {
          throw err;
        }
        throw new McpError(
          ErrorCode.InternalError,
          `${name}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      if (served === null) {
        throw new McpError(
          ErrorCode.InvalidRequest,
          `${serverName} is not offered to this agent`,
        );
      }
      return served.value;
    };
    const offers = (
      client: Client,
      what: 'tools' | 'prompts' | 'resources',
    ): boolean => client.getServerCapabilities()?.[what] !== undefined;

    const waitMs = listsTools ? undefined : 0;
    const quick =
      <T>(kind: McpListKind, cursor: string | undefined, empty: T) =>
      (work: (client: Client) => Promise<T>) =>
        this.gateway.list(
          runId,
          memberId,
          name,
          cursor === undefined ? kind : null,
          work,
          empty,
          waitMs,
        );
    server.setRequestHandler(ListToolsRequestSchema, async () => {
      // In code mode the list is hidden, so the CLI gets its empty answer at
      // once; the listing still runs behind it and records the server as
      // reached (its CLI copy goes off from then on).
      const tools = await via(
        async (client) => (offers(client, 'tools') ? allTools(client) : []),
        (work) => this.gateway.tools(runId, memberId, name, work, waitMs),
      );
      return {
        tools: listsTools
          ? tools.map((tool) => ({
              ...tool,
              name: listedToolName(serverName, tool.name),
            }))
          : [],
      };
    });
    server.setRequestHandler(CallToolRequestSchema, (request, extra) =>
      unreachableAsResult(name, () =>
        via(async (client) => {
          const tools = await allTools(client);
          const tool = originalToolName(
            serverName,
            request.params.name,
            tools.map((entry) => entry.name),
          );
          if (tool === null) {
            throw new McpError(
              ErrorCode.InvalidParams,
              `${name} has no tool ${request.params.name}`,
            );
          }
          return client.callTool(
            { name: tool, arguments: request.params.arguments ?? {} },
            undefined,
            {
              signal: extra.signal,
              timeout: GATEWAY_CALL_TIMEOUT_MS,
              resetTimeoutOnProgress: true,
            },
          );
        }),
      ),
    );
    server.setRequestHandler(ListPromptsRequestSchema, (request) =>
      via(
        async (client) =>
          offers(client, 'prompts')
            ? client.listPrompts(request.params)
            : { prompts: [] },
        quick<ListPromptsResult>('prompts', request.params?.cursor, {
          prompts: [],
        }),
      ),
    );
    server.setRequestHandler(GetPromptRequestSchema, (request) =>
      via((client) => client.getPrompt(request.params)),
    );
    server.setRequestHandler(ListResourcesRequestSchema, (request) =>
      via(
        async (client) =>
          offers(client, 'resources')
            ? client.listResources(request.params)
            : { resources: [] },
        quick<ListResourcesResult>('resources', request.params?.cursor, {
          resources: [],
        }),
      ),
    );
    server.setRequestHandler(ListResourceTemplatesRequestSchema, (request) =>
      via(
        async (client) =>
          offers(client, 'resources')
            ? client.listResourceTemplates(request.params)
            : { resourceTemplates: [] },
        quick<ListResourceTemplatesResult>(
          'resourceTemplates',
          request.params?.cursor,
          { resourceTemplates: [] },
        ),
      ),
    );
    server.setRequestHandler(ReadResourceRequestSchema, (request) =>
      via((client) => client.readResource(request.params)),
    );
    return server;
  }
}

/**
 * A call to a server that stopped answering is the tool's failure, told to the
 * agent with the reason — never a protocol error the CLI words as a missing
 * tool.
 */
async function unreachableAsResult<T>(
  name: string,
  call: () => Promise<T>,
): Promise<T | CallToolResult> {
  try {
    return await call();
  } catch (err) {
    if (!(err instanceof McpServerUnreachableError)) {
      throw err;
    }
    return {
      isError: true,
      content: [
        { type: 'text', text: `${name} is not answering: ${err.message}` },
      ],
    };
  }
}
