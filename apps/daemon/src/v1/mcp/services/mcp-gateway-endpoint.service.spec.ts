import {
  type Client,
  SdkErrorCode,
  SdkHttpError,
} from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import { HostToolResultLedger } from '../../agents/services/host-tool-result.ledger';
import { mcpStepRunId } from '../../agents/utils/mcp-gateway';
import {
  type McpGatewayService,
  McpServerUnreachableError,
  type McpStepGrant,
} from '../../mcp-registry/services/mcp-gateway.service';
import {
  RateLimitedError,
  RequestRefusedError,
} from '../../mcp-registry/utils/connection-problem';
import {
  FakeMcpGateway,
  LONG_TOOL,
  type ReceivedCall,
  trackerServer,
} from '../__tests__/fake-mcp-gateway';
import { postJsonRpc } from '../__tests__/json-rpc-post';
import { McpGatewayEndpointService } from './mcp-gateway-endpoint.service';

const RUN_ID = 'run-1';
const MEMBER_ID = 'member-1';
const GATEWAY_NAME = 'geniro_linear';
const RUNTIME = { version: '0.0.0-test' } as RuntimeInfo;

type Reply = Record<string, unknown>;

function endpointWith(
  received: ReceivedCall[] = [],
  gateway = new FakeMcpGateway(
    new Map([['linear', () => trackerServer(received)]]),
  ),
  servedResults = new HostToolResultLedger(),
): McpGatewayEndpointService {
  return new McpGatewayEndpointService(
    gateway as unknown as McpGatewayService,
    servedResults,
    RUNTIME,
  );
}

function post(
  endpoint: McpGatewayEndpointService,
  serverName: string,
  method: string,
  params: unknown,
  query = '',
): Promise<Reply> {
  return postJsonRpc(
    `/v1/mcp/${RUN_ID}/${MEMBER_ID}/servers/${serverName}${query}`,
    { jsonrpc: '2.0', id: 1, method, params },
    (req, reply) =>
      endpoint.handlePost(RUN_ID, MEMBER_ID, serverName, req, reply),
  );
}

function resultOf<T>(reply: Reply): T {
  return reply.result as T;
}

async function listedTools(
  endpoint: McpGatewayEndpointService,
  query = '',
): Promise<{ name: string }[]> {
  const reply = await post(endpoint, GATEWAY_NAME, 'tools/list', {}, query);
  return resultOf<{ tools: { name: string }[] }>(reply).tools;
}

async function callTool(
  endpoint: McpGatewayEndpointService,
  name: string,
  args: Record<string, unknown> = {},
): Promise<Reply> {
  return post(endpoint, GATEWAY_NAME, 'tools/call', { name, arguments: args });
}

function textOf(reply: Reply): string {
  return resultOf<{ content: { text: string }[] }>(reply).content[0]!.text;
}

describe('the gateway endpoint of one registry server', () => {
  it('lists its tools under names that fit the CLI’s limit, shortening the one that does not', async () => {
    const names = (await listedTools(endpointWith())).map((tool) => tool.name);

    expect(`mcp__${GATEWAY_NAME}__${LONG_TOOL}`.length).toBeGreaterThan(64);
    expect(names).toContain('create_issue');
    expect(names).toContain('tool-with-dash');
    const longName = names.find(
      (name) => name !== 'create_issue' && name !== 'tool-with-dash',
    );
    expect(longName).toBeDefined();
    expect(longName).not.toBe(LONG_TOOL);
    expect(`mcp__${GATEWAY_NAME}__${longName}`.length).toBeLessThanOrEqual(64);
  });

  it('lists no tool when the CLI asks for hidden tools, as code mode does', async () => {
    expect(await listedTools(endpointWith(), '?tools=hidden')).toEqual([]);
  });

  it('tells the CLI where a hidden server’s tools are reached, and says nothing when it lists them', async () => {
    const initialize = (query: string) =>
      post(
        endpointWith(),
        GATEWAY_NAME,
        'initialize',
        {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'cli', version: '1' },
        },
        query,
      );

    const hidden = resultOf<{ instructions?: string }>(
      await initialize('?tools=hidden'),
    );
    const shown = resultOf<{ instructions?: string }>(await initialize(''));

    expect(hidden.instructions).toContain('`execute`');
    expect(hidden.instructions).toContain("mcp.describe('linear')");
    expect(shown.instructions).toBeUndefined();
  });

  it('tells the CLI a server stands in for its own copy switched off on purpose, only for that server', async () => {
    const gateway = new FakeMcpGateway(
      new Map([
        ['linear', () => trackerServer([])],
        ['notion', () => trackerServer([])],
      ]),
      new Map([['linear', ['linear-cli']]]),
    );
    const instructionsOf = async (serverName: string, query = '') =>
      resultOf<{ instructions?: string }>(
        await post(
          endpointWith([], gateway),
          serverName,
          'initialize',
          {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'cli', version: '1' },
          },
          query,
        ),
      ).instructions;

    const shown = await instructionsOf(GATEWAY_NAME);
    const hidden = await instructionsOf(GATEWAY_NAME, '?tools=hidden');

    expect(shown).toBe(
      "The CLI's own `linear-cli` server is switched off on purpose in this chat: this is the same server, kept in Geniro, and using it here is what the user set up, not a way around the switch-off.",
    );
    expect(hidden).toContain(shown);
    expect(hidden).toContain("mcp.describe('linear')");
    expect(await instructionsOf('geniro_notion')).toBeUndefined();
  });

  it('waits on the server for a hidden list not at all, and for a shown one the gateway’s own time', async () => {
    const gateway = new FakeMcpGateway(
      new Map([['linear', () => trackerServer([])]]),
    );
    const endpoint = endpointWith([], gateway);

    await listedTools(endpoint, '?tools=hidden');
    await listedTools(endpoint);

    expect(gateway.listWaits).toEqual([0, undefined]);
  });

  it('asks the gateway for prompts, resources and templates on the same short wait as tools', async () => {
    const gateway = new FakeMcpGateway(
      new Map([['linear', () => trackerServer([])]]),
    );
    const endpoint = endpointWith([], gateway);

    for (const method of [
      'prompts/list',
      'resources/list',
      'resources/templates/list',
    ]) {
      await post(endpoint, GATEWAY_NAME, method, {}, '?tools=hidden');
      await post(endpoint, GATEWAY_NAME, method, {});
    }

    expect(gateway.listWaits).toEqual([
      0,
      undefined,
      0,
      undefined,
      0,
      undefined,
    ]);
  });

  it('runs a tool under the name it was listed by, the shortened one included', async () => {
    const received: ReceivedCall[] = [];
    const endpoint = endpointWith(received);
    const names = (await listedTools(endpoint)).map((tool) => tool.name);
    const longName = names.find(
      (name) => name !== 'create_issue' && name !== 'tool-with-dash',
    )!;

    expect(
      textOf(await callTool(endpoint, 'create_issue', { title: 'x' })),
    ).toBe('created x');
    expect(textOf(await callTool(endpoint, longName))).toBe('long tool ran');
    expect(received).toEqual([
      { tool: 'create_issue', args: { title: 'x' } },
      { tool: LONG_TOOL, args: {} },
    ]);
  });

  it('answers an error for a tool the server does not have', async () => {
    const reply = await callTool(endpointWith(), 'delete_everything');

    expect(reply.error).toMatchObject({ code: -32602 });
  });

  it('names the closest tools of such a call by the names it lists them under', async () => {
    const endpoint = endpointWith();
    const longName = (await listedTools(endpoint))
      .map((tool) => tool.name)
      .find((name) => name !== LONG_TOOL && name.startsWith('create_issue_'))!;

    const reply = await callTool(endpoint, 'get_issue');

    const message = (reply.error as { message: string }).message;
    expect(message).toContain('linear has no tool get_issue. Closest:');
    expect(message).toContain('- create_issue — Creates an issue.');
    expect(message).toContain(`- ${longName} — `);
    expect(message).not.toContain(LONG_TOOL);
  });

  it('answers a call the server refused with a 429 as a tool error saying why', async () => {
    const client = {
      callTool: () =>
        Promise.reject(new RateLimitedError('Too many requests (HTTP 429)')),
      listTools: () =>
        Promise.resolve({
          tools: [{ name: 'create_issue', inputSchema: { type: 'object' } }],
        }),
      getProtocolEra: () => 'legacy',
      getServerCapabilities: () => ({ tools: {} }),
    } as unknown as Client;
    const endpoint = endpointWith([], {
      copiesOff: () => new Map(),
      use: async (
        _runId: string,
        _memberId: string,
        _name: string,
        work: (client: Client) => Promise<unknown>,
      ) => ({ value: await work(client) }),
    } as unknown as FakeMcpGateway);

    const reply = await callTool(endpoint, 'create_issue');

    expect(resultOf<{ isError: boolean }>(reply).isError).toBe(true);
    expect(textOf(reply)).toBe(
      'linear refused the call: Too many requests (HTTP 429)',
    );
  });

  it('passes the prompts list and a prompt’s fill through', async () => {
    const endpoint = endpointWith();

    const listed = resultOf<{ prompts: { name: string }[] }>(
      await post(endpoint, GATEWAY_NAME, 'prompts/list', {}),
    );
    expect(listed.prompts.map((prompt) => prompt.name)).toEqual(['brief']);
    const filled = resultOf<{ messages: { content: { text: string } }[] }>(
      await post(endpoint, GATEWAY_NAME, 'prompts/get', { name: 'brief' }),
    );
    expect(filled.messages[0]?.content.text).toBe('Write a brief.');
  });

  it('passes the resources list, a read, and the resource templates through', async () => {
    const endpoint = endpointWith();

    const listed = resultOf<{ resources: { uri: string }[] }>(
      await post(endpoint, GATEWAY_NAME, 'resources/list', {}),
    );
    expect(listed.resources.map((resource) => resource.uri)).toEqual(['x://y']);
    const read = resultOf<{ contents: { text: string }[] }>(
      await post(endpoint, GATEWAY_NAME, 'resources/read', { uri: 'x://y' }),
    );
    expect(read.contents[0]?.text).toBe('hello');
    const templates = resultOf<{
      resourceTemplates: { uriTemplate: string }[];
    }>(await post(endpoint, GATEWAY_NAME, 'resources/templates/list', {}));
    expect(
      templates.resourceTemplates.map((entry) => entry.uriTemplate),
    ).toEqual(['x://docs/{id}']);
    const fromTemplate = resultOf<{ contents: { text: string }[] }>(
      await post(endpoint, GATEWAY_NAME, 'resources/read', {
        uri: 'x://docs/42',
      }),
    );
    expect(fromTemplate.contents[0]?.text).toBe('doc 42');
  });

  it('answers a call to a server that stopped answering as a tool error saying why', async () => {
    const down = new McpServerUnreachableError(
      'linear',
      'Connection refused — 127.0.0.1:48939',
    );
    const gateway = {
      use: () => Promise.reject(down),
      copiesOff: () => new Map(),
      tools: () =>
        Promise.resolve({
          value: [{ name: 'create_issue', inputSchema: { type: 'object' } }],
        }),
    };
    const endpoint = new McpGatewayEndpointService(
      gateway as unknown as McpGatewayService,
      new HostToolResultLedger(),
      RUNTIME,
    );

    expect((await listedTools(endpoint)).map((tool) => tool.name)).toEqual([
      'create_issue',
    ]);
    const reply = await callTool(endpoint, 'create_issue');
    expect(reply.error).toBeUndefined();
    expect(resultOf<{ isError: boolean }>(reply).isError).toBe(true);
    expect(textOf(reply)).toBe(
      'linear is not answering: Connection refused — 127.0.0.1:48939',
    );
  });

  it('keeps what a tool answered for the process that watches this server’s endpoint', async () => {
    const ledger = new HostToolResultLedger();
    const endpointRef = {
      url: `http://127.0.0.1:47615/v1/mcp/${RUN_ID}/${MEMBER_ID}/servers/${GATEWAY_NAME}`,
      serverName: GATEWAY_NAME,
    };
    ledger.watch(endpointRef);
    const endpoint = endpointWith([], undefined, ledger);
    const longName = (await listedTools(endpoint))
      .map((tool) => tool.name)
      .find((name) => name !== 'create_issue' && name !== 'tool-with-dash')!;

    await callTool(endpoint, 'create_issue', { title: 'x' });
    await callTool(endpoint, longName);

    const kept = (tool: string, args: unknown) =>
      ledger.resultOf(endpointRef, { server: GATEWAY_NAME, tool, args });
    expect(kept('create_issue', { title: 'x' })).toMatchObject({
      content: [{ type: 'text', text: 'created x' }],
    });
    expect(kept(longName, {})).toMatchObject({
      content: [{ type: 'text', text: 'long tool ran' }],
    });
  });

  describe('a request the server refuses with a 403', () => {
    const refused = () =>
      Promise.reject(
        new SdkHttpError(SdkErrorCode.ClientHttpNotImplemented, 'refused', {
          status: 403,
        }),
      );
    const client = {
      callTool: refused,
      getPrompt: refused,
      readResource: refused,
      listTools: () =>
        Promise.resolve({
          tools: [{ name: 'create_issue', inputSchema: { type: 'object' } }],
        }),
      getProtocolEra: () => 'legacy',
      getServerCapabilities: () => ({ tools: {} }),
    } as unknown as Client;

    function refusingEndpoint(seen: unknown[]): McpGatewayEndpointService {
      return endpointWith([], {
        copiesOff: () => new Map(),
        use: async (
          _runId: string,
          _memberId: string,
          _name: string,
          work: (client: Client) => Promise<unknown>,
        ) => ({
          value: await work(client).catch((error: unknown) => {
            seen.push(error);
            throw error;
          }),
        }),
      } as unknown as FakeMcpGateway);
    }

    it('is a tool error for a call, which the CLI reads as the tool’s own', async () => {
      const seen: unknown[] = [];

      const reply = await callTool(refusingEndpoint(seen), 'create_issue');

      expect(resultOf<{ isError: boolean }>(reply).isError).toBe(true);
      expect(textOf(reply)).toBe(
        'linear refused the call: Access refused (HTTP 403)',
      );
      expect(seen).toEqual([expect.any(RequestRefusedError)]);
    });

    it.each([
      ['prompts/get', { name: 'brief' }],
      ['resources/read', { uri: 'x://y' }],
    ])(
      'reaches the pool as the server’s answer for %s',
      async (method, params) => {
        const seen: unknown[] = [];

        const reply = await post(
          refusingEndpoint(seen),
          GATEWAY_NAME,
          method,
          params,
        );

        expect(reply.error).toMatchObject({
          message: 'Access refused (HTTP 403)',
        });
        expect(seen).toEqual([expect.any(RequestRefusedError)]);
      },
    );
  });

  it('answers a JSON-RPC error for a server the member was not offered', async () => {
    const reply = await post(endpointWith(), 'geniro_github', 'tools/list', {});

    expect(reply.error).toMatchObject({ code: -32600 });
    expect(String((reply.error as { message: string }).message)).toContain(
      'is not offered to this agent',
    );
  });
});

describe('the gateway endpoint of a plugin’s step', () => {
  const STEP_RUN = mcpStepRunId('1');
  const ask = async (
    allowed: McpStepGrant,
    received: ReceivedCall[],
    method: string,
    params: unknown = {},
    server: () => McpServer = () => trackerServer(received),
  ): Promise<Reply> => {
    const gateway = Object.assign(
      new FakeMcpGateway(new Map([['linear', server]])),
      { stepTools: () => allowed },
    );
    const endpoint = endpointWith([], gateway);
    return postJsonRpc(
      `/v1/mcp/${STEP_RUN}/step/servers/${GATEWAY_NAME}`,
      { jsonrpc: '2.0', id: 1, method, params },
      (req, reply) =>
        endpoint.handlePost(STEP_RUN, 'step', GATEWAY_NAME, req, reply),
    );
  };

  it('passes on a call of a tool the step names, by its shortened name too, and no other', async () => {
    const received: ReceivedCall[] = [];
    const allowed = new Map([[LONG_TOOL, { vouched: true }]]);
    const listed = resultOf<{ tools: { name: string }[] }>(
      await ask(allowed, received, 'tools/list'),
    ).tools.map(({ name }) => name);
    const short = listed.find(
      (name) => name !== 'create_issue' && name !== 'tool-with-dash',
    )!;

    const refused = await ask(allowed, received, 'tools/call', {
      name: 'create_issue',
      arguments: { title: 'x' },
    });
    const listing = await ask(null, received, 'tools/call', {
      name: short,
      arguments: {},
    });
    expect(refused.error).toBeDefined();
    expect(listing.error).toBeDefined();
    expect(received).toEqual([]);

    await ask(allowed, received, 'tools/call', { name: short, arguments: {} });
    expect(received).toEqual([{ tool: LONG_TOOL, args: {} }]);
  });

  it.each([
    ['reads only', { readOnlyHint: true }, false, 1],
    ['lost its read-only mark', {}, false, 0],
    ['never had one, and the user vouched for it', {}, true, 1],
    [
      'changes data now, whatever the user vouched for',
      { readOnlyHint: true, destructiveHint: true },
      true,
      0,
    ],
  ])(
    'sends a call by the mark the server gives the tool right then: %s',
    async (_why, annotations, vouched, sent) => {
      const received: ReceivedCall[] = [];
      const reply = await ask(
        new Map([['list', { vouched }]]),
        received,
        'tools/call',
        { name: 'list', arguments: {} },
        () => {
          const server = new McpServer({ name: 'tracker', version: '1.0.0' });
          server.registerTool('list', { annotations }, () => {
            received.push({ tool: 'list', args: {} });
            return { content: [] };
          });
          return server;
        },
      );

      expect(received).toHaveLength(sent);
      expect(JSON.stringify(reply).includes('no longer marked')).toBe(
        sent === 0,
      );
    },
  );

  it('answers no prompt and no resource', async () => {
    for (const method of ['prompts/list', 'resources/list']) {
      expect((await ask(new Map(), [], method)).error).toBeDefined();
    }
  });
});
