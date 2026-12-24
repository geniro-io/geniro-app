import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { McpServer } from '@modelcontextprotocol/server';
import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ChatGrants } from '../../agents/services/chat-grants';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type { McpGatewayService } from '../../mcp-registry/services/mcp-gateway.service';
import { FakeMcpGateway } from '../__tests__/fake-mcp-gateway';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  lendSink,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
const folder = mkdtempSync(join(tmpdir(), 'execute-mcp-refusals-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
  return sandbox.onModuleDestroy();
});

/** A Linear that renamed its tools: nothing is called `get_issue` or `list_comments` any more. */
function renamedLinear(): McpServer {
  const server = new McpServer({ name: 'linear', version: '1.0.0' });
  const answer = (text: string) => ({
    content: [{ type: 'text' as const, text }],
  });
  server.registerTool(
    'RetrieveEntities',
    {
      description: 'Retrieve entities by ID, such as an issue or a comment.',
      inputSchema: { ids: z.array(z.string()) },
    },
    () => answer('entities'),
  );
  server.registerTool(
    'ListIssues',
    { description: 'List issues.\nPaginated.', inputSchema: {} },
    () => answer('issues'),
  );
  server.registerTool(
    'SearchEntities',
    {
      description: 'Search entities.',
      inputSchema: {
        queries: z.array(z.string()),
        entityType: z.enum(['issue', 'project']),
      },
    },
    () => answer('found'),
  );
  server.registerTool(
    'UpdateIssue',
    { description: 'Update an issue.', inputSchema: { id: z.string() } },
    () => ({ ...answer('Issue ABC-1 was not found'), isError: true }),
  );
  return server;
}

function run(code: string) {
  const modes = new GeniroToolsModeService();
  modes.set('code');
  const { server, codeMode } = buildExecuteServer(sandbox, modes, [], {
    service: new FakeMcpGateway(
      new Map([['linear', renamedLinear]]),
    ) as unknown as McpGatewayService,
    grants: new ChatGrants(),
  });
  lendSink(codeMode, { folder, decide: () => true });
  return executeCall(server, code).then(executeAnswerOf);
}

/** The text each call was refused with, one per call, in order. */
const caught = (calls: string[]): string =>
  `const out = []; for (const call of [${calls
    .map((call) => `() => ${call}`)
    .join(
      ', ',
    )}]) { try { await call(); out.push('answered'); } catch (error) { out.push(error.message); } } return out;`;

describe('execute — a tool name a server does not have', () => {
  it('is refused by describe with the closest tools and their first lines', async () => {
    const answer = await run(caught(["mcp.describe('linear', 'get_issue')"]));

    const [refusal] = answer.result as string[];
    expect(refusal).toContain('linear has no tool get_issue. Closest:');
    expect(refusal).toContain('- ListIssues — List issues.');
    expect(refusal).toContain('- RetrieveEntities — Retrieve entities by ID');
    expect(refusal).not.toContain('Paginated');
  });

  it('is told the same when it is called, after what the server said', async () => {
    const answer = await run(caught(['mcp.linear.ListComments({})']));

    const [refusal] = answer.result as string[];
    expect(refusal).toContain('ListComments not found');
    expect(refusal).toContain('linear has no tool ListComments. Closest:');
    expect(refusal).toContain('- RetrieveEntities');
  });
});

describe('execute — arguments a server refuses', () => {
  it("are told with the tool's signature, once per tool in a script", async () => {
    const answer = await run(
      caught([
        "mcp.linear.SearchEntities({ query: 'x' })",
        "mcp.linear.SearchEntities({ query: 'y' })",
        'mcp.linear.RetrieveEntities({})',
      ]),
    );

    const [first, second, other] = answer.result as string[];
    expect(first).toContain('Invalid arguments for tool SearchEntities');
    expect(first).toContain(
      'Its signature:\nmcp.linear.SearchEntities(input: {',
    );
    expect(first).toContain('queries: string[];');
    expect(first).toContain('entityType: "issue" | "project";');
    expect(second).toContain('Invalid arguments for tool SearchEntities');
    expect(second).not.toContain('Its signature');
    expect(other).toContain('Its signature:\nmcp.linear.RetrieveEntities(');
  });

  it('that end the script are told in full by its error alone', async () => {
    const answer = await run(
      "return await mcp.linear.SearchEntities({ query: 'x' });",
    );

    expect(answer.error?.message).toContain('Its signature:');
    const [call] = answer.started?.calls ?? [];
    expect(call?.answer).toContain('Invalid arguments for tool SearchEntities');
    expect(call?.answer).not.toContain('Its signature');
  });

  it('leaves a failure that is not about the arguments as the server said it', async () => {
    const answer = await run(
      caught(["mcp.linear.UpdateIssue({ id: 'ABC-1' })"]),
    );

    expect(answer.result).toEqual(['Issue ABC-1 was not found']);
  });
});
