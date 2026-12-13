import type { Client } from '@modelcontextprotocol/client';
import {
  type CallToolResult,
  type ListPromptsResult,
  type ListResourcesResult,
  type ListResourceTemplatesResult,
  ProtocolError,
  ProtocolErrorCode,
  Server,
} from '@modelcontextprotocol/server';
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
import { authRefusal } from '../../mcp-registry/utils/connection-problem';
import { callRegistryTool } from '../../mcp-registry/utils/mcp-task-call';
import { gatewayServerInstructions } from '../code-mode/mcp/mcp.capability';
import {
  allTools,
  listedToolName,
  originalToolName,
} from '../utils/gateway-tool-names';
import { McpHttpExchange } from '../utils/mcp-http-exchange';

/** A gateway tool call's own deadline; the CLI's tool timeout is the one it lives by. */
const GATEWAY_CALL_TIMEOUT_MS = 24 * 60 * 60 * 1000;

/**
 * One registry server served to a member as an MCP server of its own
 * (`POST /v1/mcp/<runId>/<memberId>/servers/geniro_<name>`): every request is
 * passed to Geniro's client of that server — tools (none listed in code mode,
 * where `execute` reaches them), prompts and resources. Stateless, like
 * `McpServerService`: a fresh SDK server per POST, in either protocol era. A
 * registry server that answers a call with an McpTask is followed to its end
 * here, so the CLI always gets an ordinary tool result.
 */
@Injectable()
export class McpGatewayEndpointService {
  private readonly logger = new Logger(McpGatewayEndpointService.name);
  private readonly exchange = new McpHttpExchange(this.logger);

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
    const listsTools = !(req.url.split('?')[1] ?? '')
      .split('&')
      .includes(MCP_GATEWAY_TOOLS_HIDDEN_QUERY);
    await this.exchange.serve(
      req,
      reply,
      () => this.buildServer(runId, memberId, serverName, listsTools),
      `gateway run ${runId}/${memberId} (${serverName})`,
    );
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
          err instanceof ProtocolError ||
          err instanceof McpServerUnreachableError
        ) {
          throw err;
        }
        throw new ProtocolError(
          ProtocolErrorCode.InternalError,
          `${name}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      if (served === null) {
        throw new ProtocolError(
          ProtocolErrorCode.InvalidRequest,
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
    server.setRequestHandler('tools/list', async () => {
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
    server.setRequestHandler('tools/call', (request, ctx) =>
      unreachableAsResult(name, () =>
        via(async (client) => {
          const tools = await allTools(client);
          const tool = originalToolName(
            serverName,
            request.params.name,
            tools.map((entry) => entry.name),
          );
          if (tool === null) {
            throw new ProtocolError(
              ProtocolErrorCode.InvalidParams,
              `${name} has no tool ${request.params.name}`,
            );
          }
          return callRegistryTool(
            client,
            { name: tool, arguments: request.params.arguments ?? {} },
            { signal: ctx.mcpReq.signal, timeout: GATEWAY_CALL_TIMEOUT_MS },
          );
        }),
      ),
    );
    server.setRequestHandler('prompts/list', (request) =>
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
    server.setRequestHandler('prompts/get', (request) =>
      via((client) => client.getPrompt(request.params)),
    );
    server.setRequestHandler('resources/list', (request) =>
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
    server.setRequestHandler('resources/templates/list', (request) =>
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
    server.setRequestHandler('resources/read', (request) =>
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
    const what =
      authRefusal(err.cause) === null ? 'is not answering' : 'refused the call';
    return {
      isError: true,
      content: [{ type: 'text', text: `${name} ${what}: ${err.message}` }],
    };
  }
}
