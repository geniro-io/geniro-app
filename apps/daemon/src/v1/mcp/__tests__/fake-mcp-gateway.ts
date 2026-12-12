import {
  Client,
  StreamableHTTPClientTransport,
  type Tool,
} from '@modelcontextprotocol/client';
import {
  InMemoryTransport,
  McpServer,
  ResourceTemplate,
} from '@modelcontextprotocol/server';
import { z } from 'zod';

import { mcpTasksExtension } from '../../mcp-registry/utils/mcp-task-call';

/** A tool whose gateway name, `mcp__geniro_linear__<tool>`, runs past the 64-character limit. */
export const LONG_TOOL =
  'create_issue_with_every_field_the_tracker_offers_today';

/** One tool call a tracker server received. */
export interface ReceivedCall {
  tool: string;
  args: Record<string, unknown>;
}

/**
 * A registry server's MCP side, in process: a plain tool, one whose name runs
 * past the limit, one with a dash in it, a prompt, a resource and a resource
 * template. Every tool call it receives is pushed onto `received`.
 */
export function trackerServer(received: ReceivedCall[] = []): McpServer {
  const server = new McpServer({ name: 'tracker', version: '1.0.0' });
  const text = (value: string) => ({
    content: [{ type: 'text' as const, text: value }],
  });
  server.registerTool(
    'create_issue',
    { description: 'Creates an issue.', inputSchema: { title: z.string() } },
    (args) => {
      received.push({ tool: 'create_issue', args });
      return text(`created ${args.title}`);
    },
  );
  server.registerTool(
    LONG_TOOL,
    { description: 'Creates an issue with every field.' },
    () => {
      received.push({ tool: LONG_TOOL, args: {} });
      return text('long tool ran');
    },
  );
  server.registerTool(
    'tool-with-dash',
    { description: 'Has a dash in its name.' },
    () => {
      received.push({ tool: 'tool-with-dash', args: {} });
      return text('dashed');
    },
  );
  server.registerPrompt('brief', { description: 'Writes a brief.' }, () => ({
    messages: [
      { role: 'user', content: { type: 'text', text: 'Write a brief.' } },
    ],
  }));
  server.registerResource(
    'readme',
    'x://y',
    { description: 'A note.', mimeType: 'text/plain' },
    (uri) => ({ contents: [{ uri: uri.href, text: 'hello' }] }),
  );
  server.registerResource(
    'doc',
    new ResourceTemplate('x://docs/{id}', { list: undefined }),
    { description: 'A doc.' },
    (uri, { id }) => ({
      contents: [{ uri: uri.href, text: `doc ${String(id)}` }],
    }),
  );
  return server;
}

/** A registry server in tests: built in process, or a real one listening at a URL. */
export type RegistryServerDouble = () => McpServer | URL;

/**
 * The gateway's side in tests: the servers a member is offered, each reached
 * through an SDK client, the way `McpGatewayService.use` reaches its own — an
 * in-process server directly, one at a URL as the client pool does.
 */
export class FakeMcpGateway {
  constructor(
    private readonly servers: ReadonlyMap<string, RegistryServerDouble>,
    private readonly cliCopiesOff: ReadonlyMap<string, string[]> = new Map(),
  ) {}

  offeredNames(_runId: string, _memberId: string): string[] {
    return [...this.servers.keys()];
  }

  copiesOff(_runId: string, _memberId: string): ReadonlyMap<string, string[]> {
    return this.cliCopiesOff;
  }

  /** The wait each start-up list asked for; undefined is the gateway's own default. */
  readonly listWaits: (number | undefined)[] = [];

  tools(
    runId: string,
    memberId: string,
    name: string,
    list: (client: Client) => Promise<Tool[]>,
    waitMs?: number,
  ): Promise<{ value: Tool[] } | null> {
    this.listWaits.push(waitMs);
    return this.use(runId, memberId, name, list);
  }

  list<T>(
    runId: string,
    memberId: string,
    name: string,
    _kind: string | null,
    list: (client: Client) => Promise<T>,
    _empty: T,
    waitMs?: number,
  ): Promise<{ value: T } | null> {
    this.listWaits.push(waitMs);
    return this.use(runId, memberId, name, list);
  }

  async use<T>(
    _runId: string,
    _memberId: string,
    name: string,
    work: (client: Client) => Promise<T>,
  ): Promise<{ value: T } | null> {
    const build = this.servers.get(name);
    if (build === undefined) {
      return null;
    }
    const served = build();
    const { client, close } =
      served instanceof URL ? await overHttp(served) : await inProcess(served);
    try {
      return { value: await work(client) };
    } finally {
      await close();
    }
  }
}

async function inProcess(
  server: McpServer,
): Promise<{ client: Client; close(): Promise<void> }> {
  const [serverEnd, clientEnd] = InMemoryTransport.createLinkedPair();
  await server.connect(serverEnd);
  const client = new Client({ name: 'geniro-test', version: '1.0.0' });
  await client.connect(clientEnd);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

async function overHttp(
  url: URL,
): Promise<{ client: Client; close(): Promise<void> }> {
  const client = new Client(
    { name: 'geniro-test', version: '1.0.0' },
    { extensions: [mcpTasksExtension], versionNegotiation: { mode: 'auto' } },
  );
  await client.connect(new StreamableHTTPClientTransport(url));
  return { client, close: () => client.close() };
}
