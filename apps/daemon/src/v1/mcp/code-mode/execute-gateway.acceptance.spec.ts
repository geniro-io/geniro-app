import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { McpGatewayGrants } from '../../agents/services/mcp-gateway-grants';
import type { McpGatewayService } from '../../mcp-registry/services/mcp-gateway.service';
import {
  FakeMcpGateway,
  type ReceivedCall,
  trackerServer,
} from '../__tests__/fake-mcp-gateway';
import {
  buildExecuteServer,
  cardOf,
  EXECUTE_CALL,
  executeAnswerOf,
  executeCall,
  lendSink,
  listingOf,
  post,
  type Row,
  rpc,
  RUN_ID,
  waitFor,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
/** The chat's folder: a script reads it through a capability, so it must exist. */
const folder = mkdtempSync(join(tmpdir(), 'execute-gateway-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
  return sandbox.onModuleDestroy();
});

const GRANT_TOOL = {
  id: 'geniro:mcp-tool',
  label: 'Allow this tool in this chat',
  allow: true,
  scope: 'session',
};
const GRANT_SERVER = {
  id: 'geniro:mcp-server',
  label: 'Allow linear in this chat',
  allow: true,
  scope: 'session',
};

function linearBuild(received: ReceivedCall[] = []) {
  const modes = new GeniroToolsModeService();
  modes.set('code');
  const gateway = new FakeMcpGateway(
    new Map([['linear', () => trackerServer(received)]]),
  );
  const grants = new McpGatewayGrants();
  const built = buildExecuteServer(sandbox, modes, [], {
    service: gateway as unknown as McpGatewayService,
    grants,
  });
  return { ...built, grants };
}

/** The verdict a run's own grants give, else a card (null). */
function askUnlessGranted(grants: McpGatewayGrants) {
  return (name: string): boolean | null =>
    grants.allows(RUN_ID, name) ? true : null;
}

describe('execute — a registry server in a script', () => {
  it('runs a call through mcp.linear on the gateway, its row named as the CLI names it and parented by the execute call', async () => {
    const received: ReceivedCall[] = [];
    const { server, codeMode } = linearBuild(received);
    const { rows } = lendSink(codeMode, {
      folder,
      decide: () => true,
    });

    const reply = await executeCall(
      server,
      "return await mcp.linear.create_issue({ title: 'x' });",
    );

    expect(executeAnswerOf(reply).result).toBe('created x');
    expect(received).toEqual([{ tool: 'create_issue', args: { title: 'x' } }]);
    const calls = rows.filter((row) => row.kind === 'tool_call');
    expect(calls.map((row) => row.payload.name)).toEqual([
      'mcp__geniro_linear__create_issue',
    ]);
    expect(calls[0]?.payload.parentCallId).toBe(EXECUTE_CALL);
  });

  it('holds a gateway call for a card with the two grants, runs it on yes, then runs the next identical call without a card', async () => {
    const { server, codeMode, approvals, grants } = linearBuild();
    const { rows } = lendSink(codeMode, {
      folder,
      decide: askUnlessGranted(grants),
    });

    const first = executeCall(
      server,
      "return await mcp.linear.create_issue({ title: 'x' });",
    );
    const card = await cardOf(rows);

    expect(card.payload).toMatchObject({
      toolName: 'mcp__geniro_linear__create_issue',
      options: [GRANT_TOOL, GRANT_SERVER],
    });
    expect(
      approvals.resolve(
        RUN_ID,
        String(card.payload.id),
        true,
        undefined,
        GRANT_TOOL.id,
      ),
    ).toBe(true);
    expect(executeAnswerOf(await first).result).toBe('created x');

    const cardsBefore = rows.filter((row) => row.kind === 'approval_request');
    const second = await executeCall(
      server,
      "return await mcp.linear.create_issue({ title: 'y' });",
    );
    expect(executeAnswerOf(second).result).toBe('created y');
    expect(rows.filter((row) => row.kind === 'approval_request')).toHaveLength(
      cardsBefore.length,
    );
  });

  it('keeps asking for another tool of the same server after a grant for one tool', async () => {
    const { server, codeMode, approvals, grants } = linearBuild();
    const { rows } = lendSink(codeMode, {
      folder,
      decide: askUnlessGranted(grants),
    });
    const granting = executeCall(
      server,
      "return await mcp.linear.create_issue({ title: 'x' });",
    );
    approvals.resolve(
      RUN_ID,
      String((await cardOf(rows)).payload.id),
      true,
      undefined,
      GRANT_TOOL.id,
    );
    await granting;

    const other = executeCall(
      server,
      "return await mcp.call('linear', 'tool-with-dash', {});",
    );
    const card: Row = await waitFor(
      () => rows.filter((row) => row.kind === 'approval_request')[1],
      'a second card',
    );
    expect(card.payload.toolName).toBe('mcp__geniro_linear__tool-with-dash');
    approvals.resolve(RUN_ID, String(card.payload.id), false);
    expect(executeAnswerOf(await other).error).toMatchObject({
      kind: 'denied',
    });
  });

  it('reads prompts and resources without a card, even in a run that asks about everything', async () => {
    const { server, codeMode } = linearBuild();
    const { rows } = lendSink(codeMode, {
      folder,
      decide: () => null,
      toolCallDeadlineMs: 1000,
    });

    const reply = await executeCall(
      server,
      "return [await mcp.linear.prompts.list(), await mcp.linear.resources.read('x://y')];",
    );

    const [prompts, resource] = executeAnswerOf(reply).result as [
      { prompts: { name: string }[] },
      { contents: { text: string }[] },
    ];
    expect(prompts.prompts.map((prompt) => prompt.name)).toEqual(['brief']);
    expect(resource.contents[0]?.text).toBe('hello');
    expect(rows.filter((row) => row.kind === 'approval_request')).toEqual([]);
  });

  it('names the servers it was offered, and each server’s tools', async () => {
    const { server, codeMode } = linearBuild();
    lendSink(codeMode, {
      folder,
      decide: () => true,
    });

    const reply = await executeCall(
      server,
      "return [await mcp.describe(), await mcp.describe('linear')];",
    );

    const [names, tools] = executeAnswerOf(reply).result as [string, string];
    expect(names).toBe('linear');
    expect(tools).toContain('create_issue — Creates an issue.');
    expect(tools).toContain('tool-with-dash — Has a dash in its name.');
  });

  it('names the servers it is given in execute’s description, and how to find their tools', async () => {
    const { server } = linearBuild();

    const execute = listingOf(await post(server, rpc('tools/list', {}))).find(
      (tool) => tool.name === 'execute',
    );

    expect(execute?.description).toContain(
      'MCP servers kept in Geniro that this agent is given: `linear`.',
    );
    expect(execute?.description).toContain('`mcp.describe(server)` lists');
  });

  it('calls a tool whose name is not a plain identifier through mcp.call', async () => {
    const { server, codeMode } = linearBuild();
    const { rows } = lendSink(codeMode, {
      folder,
      decide: () => true,
    });

    const reply = await executeCall(
      server,
      "return await mcp.call('linear', 'tool-with-dash', {});",
    );

    expect(executeAnswerOf(reply).result).toBe('dashed');
    expect(
      rows
        .filter((row) => row.kind === 'tool_call')
        .map((row) => row.payload.name),
    ).toEqual(['mcp__geniro_linear__tool-with-dash']);
  });

  it('gives a member offered no registry server no mcp namespace at all', async () => {
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(sandbox, modes);
    lendSink(codeMode, {
      folder,
      decide: () => true,
    });

    const reply = await executeCall(server, 'return typeof mcp;');

    expect(executeAnswerOf(reply).result).toBe('undefined');
  });
});
