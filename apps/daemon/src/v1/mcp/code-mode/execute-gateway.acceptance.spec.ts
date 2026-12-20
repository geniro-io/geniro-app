import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type Client,
  SdkErrorCode,
  SdkHttpError,
} from '@modelcontextprotocol/client';
import {
  McpServer,
  ProtocolError,
  ProtocolErrorCode,
} from '@modelcontextprotocol/server';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { ChatGrants } from '../../agents/services/chat-grants';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import {
  freePort,
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  type LoopbackMcpTasks,
  startLoopbackMcpServer,
} from '../../mcp-registry/__tests__/loopback-mcp-server';
import type { McpSessionReading } from '../../mcp-registry/mcp-registry.types';
import type { McpGatewayService } from '../../mcp-registry/services/mcp-gateway.service';
import { RequestRefusedError } from '../../mcp-registry/utils/connection-problem';
import {
  FakeMcpGateway,
  LONG_TOOL,
  type ReceivedCall,
  type RegistryServerDouble,
  trackerServer,
} from '../__tests__/fake-mcp-gateway';
import type { McpToolResult } from '../mcp.types';
import { BaseMcpTool } from '../tools/base-mcp-tool';
import { listedToolName } from '../utils/gateway-tool-names';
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
import { MCP_SESSION_CHANGED_WARNING } from './code-mode.service';
import { SCRIPT_LIMITS, ScriptSandbox } from './script-sandbox';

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
  const grants = new ChatGrants();
  const built = buildExecuteServer(sandbox, modes, [], {
    service: gateway as unknown as McpGatewayService,
    grants,
  });
  return { ...built, grants };
}

/** A gateway whose command server reports the connection each call was served by, in order. */
class SessionGateway extends FakeMcpGateway {
  readonly readings: McpSessionReading[] = [];

  override async use<T>(
    runId: string,
    memberId: string,
    name: string,
    work: (client: Client) => Promise<T>,
  ): Promise<{ value: T; session?: McpSessionReading } | null> {
    const served = await super.use(runId, memberId, name, work);
    const session = this.readings.shift();
    return served === null || session === undefined
      ? served
      : { ...served, session };
  }
}

/** The verdict a run's own grants give, else a card (null). */
function askUnlessGranted(grants: ChatGrants) {
  return (name: string): boolean | null =>
    grants.allows(RUN_ID, name) ? true : null;
}

describe('execute — a command server started again between scripts', () => {
  it('names the connection in effects, and marks only the first script whose call found it started again', async () => {
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const gateway = new SessionGateway(
      new Map([['linear', () => trackerServer([])]]),
    );
    const { server, codeMode } = buildExecuteServer(sandbox, modes, [], {
      service: gateway as unknown as McpGatewayService,
      grants: new ChatGrants(),
    });
    lendSink(codeMode, { folder, decide: () => true });
    const twoCalls =
      "await mcp.linear.create_issue({ title: 'a' }); return await mcp.linear.create_issue({ title: 'b' });";

    gateway.readings.push(
      { generation: 1, changed: false },
      { generation: 1, changed: false },
    );
    const before = executeAnswerOf(await executeCall(server, twoCalls));
    gateway.readings.push(
      { generation: 2, changed: true },
      { generation: 2, changed: false },
    );
    const after = executeAnswerOf(await executeCall(server, twoCalls));
    gateway.readings.push(
      { generation: 2, changed: false },
      { generation: 2, changed: false },
    );
    const next = executeAnswerOf(await executeCall(server, twoCalls));

    expect(before.effects?.mcpSessions).toEqual([
      { server: 'linear', generation: 1 },
    ]);
    expect(after.effects?.mcpSessions).toEqual([
      {
        server: 'linear',
        generation: 2,
        sessionChanged: true,
        warning: MCP_SESSION_CHANGED_WARNING,
      },
    ]);
    expect(next.effects?.mcpSessions).toEqual([
      { server: 'linear', generation: 2 },
    ]);
    expect(MCP_SESSION_CHANGED_WARNING).toBe(
      'Previous page and refs may be gone. Inspect current state before resuming; do not replay actions',
    );
  });
});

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

  it('never sends a call the CLI denies under the name it lists the server by, and asks first when the CLI asks', async () => {
    const received: ReceivedCall[] = [];
    const { server, codeMode, approvals } = linearBuild(received);
    const { rows } = lendSink(codeMode, {
      folder,
      decide: () => true,
      rules: {
        deny: [
          { kind: 'mcp', server: 'geniro_linear', tool: 'create_issue' },
          {
            kind: 'mcp',
            server: 'geniro_linear',
            tool: listedToolName('geniro_linear', LONG_TOOL),
          },
        ],
        ask: [{ kind: 'mcp', server: 'geniro_linear', tool: 'tool-with-dash' }],
        allow: [],
      },
    });

    for (const script of [
      "return await mcp.linear.create_issue({ title: 'x' });",
      `return await mcp.linear.${LONG_TOOL}({});`,
    ]) {
      const denied = await executeCall(server, script);
      expect(executeAnswerOf(denied).error).toMatchObject({ kind: 'denied' });
    }
    expect(received).toEqual([]);

    const asked = executeCall(
      server,
      "return await mcp.call('linear', 'tool-with-dash', {});",
    );
    const card = await cardOf(rows);
    expect(received).toEqual([]);
    approvals.resolve(RUN_ID, String(card.payload.id), true);
    expect(executeAnswerOf(await asked).result).toBe('dashed');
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

/** `geniro.wait_arrived()` answers once `arrived` resolves, so a script can stand until another call of its own has got somewhere. */
class WaitTool extends BaseMcpTool {
  readonly name = 'wait_arrived';

  constructor(private readonly arrived: () => Promise<void>) {
    super();
  }

  protected isOffered(): boolean {
    return true;
  }

  protected instructions(): string {
    return 'Waits.';
  }

  protected inputSchema(): Record<string, unknown> {
    return { type: 'object', properties: {} };
  }

  protected async run(): Promise<McpToolResult> {
    await this.arrived();
    return { content: [{ type: 'text', text: 'arrived' }], isError: false };
  }
}

/** A server with one tool for each way a call can end without doing what was asked. */
function flakyServer(): McpServer {
  const never = (): Promise<never> => new Promise<never>(() => {});
  const mcp = new McpServer(
    { name: 'flaky', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );
  const text = (value: string) => ({
    content: [{ type: 'text' as const, text: value }],
  });
  const inputSchema = { type: 'object' as const };
  const names = ['hang', 'drop', 'unchecked', 'refuse', 'reject', 'huge'];
  mcp.server.setRequestHandler('tools/list', () => ({
    tools: names.map((name) => ({
      name,
      inputSchema,
      ...(name === 'unchecked'
        ? { outputSchema: { type: 'object' as const, required: ['count'] } }
        : {}),
    })),
  }));
  mcp.server.setRequestHandler('tools/call', ({ params }) => {
    switch (params.name) {
      case 'drop':
        void mcp.close();
        return never();
      case 'unchecked':
        return text('saved');
      case 'refuse':
        return { ...text('no such project'), isError: true };
      case 'reject':
        throw new ProtocolError(
          ProtocolErrorCode.InvalidParams,
          'a title is required',
        );
      case 'huge':
        return text('x'.repeat(SCRIPT_LIMITS.readBytes - 100));
      default:
        return never();
    }
  });
  return mcp;
}

/** The gateway with a client that waits 200 ms for a tool's answer and holds the tool list, as a pooled one does. */
class ImpatientGateway extends FakeMcpGateway {
  /** Runs once a server's client is connected and holds its list, before the script's call is made. */
  connected: (name: string) => Promise<void> = () => Promise.resolve();

  override use<T>(
    runId: string,
    memberId: string,
    name: string,
    work: (client: Client) => Promise<T>,
  ): Promise<{ value: T } | null> {
    return super.use(runId, memberId, name, async (client) => {
      await client.listTools();
      await this.connected(name);
      const callTool = client.callTool.bind(client);
      client.callTool = (params, options) =>
        callTool(params, {
          ...options,
          timeout: params.name === 'huge' ? 30_000 : 200,
        });
      return work(client);
    });
  }
}

describe('execute — a script that fails after calling a registry server', () => {
  const loopbacks: LoopbackMcpServer[] = [];

  afterEach(async () => {
    await Promise.all(loopbacks.splice(0).map((server) => server.close()));
  });

  async function startedStates(
    servers: [string, RegistryServerDouble][],
    code: string,
  ): Promise<string[]> {
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(sandbox, modes, [], {
      service: new ImpatientGateway(
        new Map(servers),
      ) as unknown as McpGatewayService,
      grants: new ChatGrants(),
    });
    lendSink(codeMode, { folder, mode: 'auto', decide: () => true });

    const reply = await executeCall(server, `${code}\nthrow new Error('x');`);

    return (executeAnswerOf(reply).started?.calls ?? []).map(
      ({ call, state }) => `${call.slice(0, call.indexOf('{'))}${state}`,
    );
  }

  it("lists a call the server never answered as unknown, and the server's own refusal as failed", async () => {
    const gone = new URL(`http://127.0.0.1:${await freePort()}/mcp`);

    const states = await startedStates(
      [
        ['flaky', flakyServer],
        ['gone', () => gone],
      ],
      `await Promise.allSettled([
        mcp.flaky.hang({}),
        mcp.flaky.drop({}),
        mcp.flaky.unchecked({}),
        mcp.flaky.refuse({}),
        mcp.flaky.reject({}),
        mcp.gone.save({}),
      ]);`,
    );

    expect(states).toEqual([
      'mcp.call("flaky","hang",unknown',
      'mcp.call("flaky","drop",unknown',
      'mcp.call("flaky","unchecked",unknown',
      'mcp.call("flaky","refuse",failed',
      'mcp.call("flaky","reject",failed',
      'mcp.call("gone","save",failed',
    ]);
  });

  it('lists a call the server refused to authorize as failed', async () => {
    const refusals: [string, LoopbackMcpOffers['refusesCalls']][] = [
      ['unauthorized', { status: 401 }],
      ['forbidden', { status: 403 }],
      [
        'scoped',
        {
          status: 403,
          wwwAuthenticate: 'Bearer error="insufficient_scope", scope="write"',
        },
      ],
    ];
    const servers: [string, RegistryServerDouble][] = [];
    for (const [name, refusesCalls] of refusals) {
      const loopback = await startLoopbackMcpServer({
        tools: ['save'],
        refusesCalls,
      });
      loopbacks.push(loopback);
      servers.push([name, () => new URL(loopback.url)]);
    }
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(sandbox, modes, [], {
      service: new FakeMcpGateway(
        new Map(servers),
      ) as unknown as McpGatewayService,
      grants: new ChatGrants(),
    });
    const { rows } = lendSink(codeMode, {
      folder,
      mode: 'auto',
      decide: () => true,
    });

    const reply = await executeCall(
      server,
      `await Promise.allSettled(
        ['unauthorized', 'forbidden', 'scoped'].map((name) => mcp[name].save({})),
      );
      throw new Error('x');`,
    );

    expect(
      executeAnswerOf(reply).started?.calls.map(({ state }) => state),
    ).toEqual(['failed', 'failed', 'failed']);
    const results = rows.filter((row) => row.kind === 'tool_result');
    expect(results.map((row) => row.payload.outcome)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(results.every((row) => row.payload.isError === true)).toBe(true);
  });

  it('tells the server’s 403 to one prompt or resource read from a server that cannot be reached', async () => {
    const refused = () =>
      Promise.reject(
        new SdkHttpError(SdkErrorCode.ClientHttpNotImplemented, 'refused', {
          status: 403,
        }),
      );
    const seen: unknown[] = [];
    const gateway = {
      offeredNames: () => ['linear'],
      copiesOff: () => new Map(),
      use: async (
        _runId: string,
        _memberId: string,
        _name: string,
        work: (client: Client) => Promise<unknown>,
      ) => ({
        value: await work({
          getPrompt: refused,
          readResource: refused,
        } as unknown as Client).catch((error: unknown) => {
          seen.push(error);
          throw error;
        }),
      }),
    };
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(sandbox, modes, [], {
      service: gateway as unknown as McpGatewayService,
      grants: new ChatGrants(),
    });
    lendSink(codeMode, { folder, decide: () => true });

    const reply = await executeCall(
      server,
      `const told = [];
      for (const ask of [
        () => mcp.linear.prompts.get('brief'),
        () => mcp.linear.resources.read('x://y'),
      ]) {
        try { await ask(); } catch (error) { told.push(error.message); }
      }
      return told;`,
    );

    expect(executeAnswerOf(reply).result).toEqual([
      expect.stringContaining('linear: Access refused (HTTP 403)'),
      expect.stringContaining('linear: Access refused (HTTP 403)'),
    ]);
    expect(seen).toEqual([
      expect.any(RequestRefusedError),
      expect.any(RequestRefusedError),
    ]);
  });

  it('lists a call refused a connection as it was sent as failed', async () => {
    const loopback = await startLoopbackMcpServer({
      tools: ['save'],
      noKeepAlive: true,
    });
    loopbacks.push(loopback);
    const gateway = new ImpatientGateway(
      new Map([['closing', () => new URL(loopback.url)]]),
    );
    gateway.connected = () => loopback.close();
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(sandbox, modes, [], {
      service: gateway as unknown as McpGatewayService,
      grants: new ChatGrants(),
    });
    lendSink(codeMode, { folder, mode: 'auto', decide: () => true });

    const reply = await executeCall(server, 'await mcp.closing.save({});');

    expect(executeAnswerOf(reply).started?.calls).toEqual([
      {
        call: 'mcp.call("closing","save",{})',
        state: 'failed',
        answer: expect.stringContaining('closing: fetch failed') as string,
      },
    ]);
  });

  it('lists a call to a server the turn was not given as failed, with a row of its own', async () => {
    const { server, codeMode } = linearBuild();
    const { rows } = lendSink(codeMode, { folder, decide: () => true });

    const reply = await executeCall(
      server,
      "await mcp.call('crm', 'save', { title: 'x' });",
    );

    const refusal = "crm is not one of this agent's Geniro MCP servers: linear";
    expect(executeAnswerOf(reply).calls).toBe(1);
    expect(executeAnswerOf(reply).started?.calls).toEqual([
      {
        call: 'mcp.call("crm","save",{"title":"x"})',
        state: 'failed',
        answer: refusal,
      },
    ]);
    expect(rows.map((row) => [row.kind, row.payload.name])).toEqual([
      ['tool_call', 'mcp__geniro_crm__save'],
      ['tool_result', 'mcp__geniro_crm__save'],
    ]);
    expect(rows[1]?.payload).toMatchObject({ isError: true, result: refusal });
    expect(rows[1]?.payload.outcome).toBeUndefined();
  });

  const NOT_SENT = 'not sent: the script stopped before this call went out';

  it('lists a call the script failed before sending as failed, and never sends it', async () => {
    const received: ReceivedCall[] = [];
    let connect!: () => void;
    const held = new Promise<void>((resolve) => {
      connect = resolve;
    });
    const gateway = new ImpatientGateway(
      new Map([['linear', () => trackerServer(received)]]),
    );
    gateway.connected = () => held;
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(sandbox, modes, [], {
      service: gateway as unknown as McpGatewayService,
      grants: new ChatGrants(),
    });
    const { rows } = lendSink(codeMode, {
      folder,
      mode: 'auto',
      decide: () => true,
    });

    const reply = await executeCall(
      server,
      "mcp.linear.create_issue({ title: 'x' }); throw new Error('boom');",
    );
    connect();

    expect(executeAnswerOf(reply).started?.calls).toEqual([
      {
        call: 'mcp.call("linear","create_issue",{"title":"x"})',
        state: 'failed',
        answer: NOT_SENT,
      },
    ]);
    const row = await waitFor(
      () => rows.find((entry) => entry.kind === 'tool_result'),
      'the result row',
    );
    expect(row.payload).toMatchObject({ isError: true, result: NOT_SENT });
    expect(row.payload.outcome).toBeUndefined();
    expect(received).toEqual([]);
  });

  it('closes a card the script stopped at as failed, not as denied', async () => {
    const received: ReceivedCall[] = [];
    let raised: Row[] = [];
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const gateway = new FakeMcpGateway(
      new Map([['linear', () => trackerServer(received)]]),
    );
    const { server, codeMode } = buildExecuteServer(
      sandbox,
      modes,
      [new WaitTool(async () => void (await cardOf(raised)))],
      {
        service: gateway as unknown as McpGatewayService,
        grants: new ChatGrants(),
      },
    );
    const { rows } = lendSink(codeMode, {
      folder,
      decide: (name) => (name.startsWith('mcp__geniro_linear__') ? null : true),
    });
    raised = rows;

    const reply = await executeCall(
      server,
      `mcp.linear.create_issue({ title: 'x' });
      await geniro.wait_arrived({});
      throw new Error('boom');`,
    );

    expect(
      executeAnswerOf(reply).started?.calls.map(({ state }) => state),
    ).toEqual(['failed', 'done']);
    const row = await waitFor(
      () =>
        rows.find(
          (entry) =>
            entry.kind === 'tool_result' &&
            entry.payload.name === 'mcp__geniro_linear__create_issue',
        ),
      'the result row',
    );
    expect(row.payload.result).toBe(NOT_SENT);
    expect(rows.map((entry) => entry.kind)).toContain('unanswerable');
    expect(received).toEqual([]);
  });

  it('lists a call sent and left unanswered as unknown, on its row too', async () => {
    let received!: () => void;
    const arrived = new Promise<void>((resolve) => {
      received = resolve;
    });
    const silent = (): McpServer => {
      const mcp = new McpServer(
        { name: 'silent', version: '1.0.0' },
        { capabilities: { tools: {} } },
      );
      mcp.server.setRequestHandler('tools/list', () => ({
        tools: [{ name: 'save', inputSchema: { type: 'object' as const } }],
      }));
      mcp.server.setRequestHandler('tools/call', () => {
        received();
        return new Promise<never>(() => {});
      });
      return mcp;
    };
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(
      sandbox,
      modes,
      [new WaitTool(() => arrived)],
      {
        service: new FakeMcpGateway(
          new Map([['silent', silent]]),
        ) as unknown as McpGatewayService,
        grants: new ChatGrants(),
      },
    );
    const { rows } = lendSink(codeMode, { folder, decide: () => true });

    const reply = await executeCall(
      server,
      `mcp.silent.save({});
      await geniro.wait_arrived({});
      throw new Error('boom');`,
    );

    expect(
      executeAnswerOf(reply).started?.calls.map(({ state }) => state),
    ).toEqual(['unknown', 'done']);
    const row = await waitFor(
      () =>
        rows.find(
          (entry) =>
            entry.kind === 'tool_result' &&
            entry.payload.name === 'mcp__geniro_silent__save',
        ),
      'the result row',
    );
    expect(row.payload).toMatchObject({ isError: true, outcome: 'unknown' });
  });

  it("lists a task stopped before it ended as unknown, and a task's own failure as failed", async () => {
    const tasks: [string, LoopbackMcpTasks][] = [
      ['cancelled', { end: 'cancelled' }],
      ['asks', { end: 'input_required' }],
      ['lost', { failsAtPoll: 1 }],
      ['broke', { end: 'failed' }],
    ];
    const servers: [string, RegistryServerDouble][] = [];
    for (const [name, offers] of tasks) {
      const loopback = await startLoopbackMcpServer({
        tools: ['report'],
        tasks: { pollIntervalMs: 250, ...offers },
      });
      loopbacks.push(loopback);
      servers.push([name, () => new URL(loopback.url)]);
    }

    const states = await startedStates(
      servers,
      `await Promise.allSettled(
        ['cancelled', 'asks', 'lost', 'broke'].map((name) => mcp[name].report({})),
      );`,
    );

    expect(states).toEqual([
      'mcp.call("cancelled","report",unknown',
      'mcp.call("asks","report",unknown',
      'mcp.call("lost","report",unknown',
      'mcp.call("broke","report",failed',
    ]);
  });

  it('lists a call or a command whose answer passed the read limit as unknown', async () => {
    const states = await startedStates(
      [['flaky', flakyServer]],
      `await mcp.flaky.huge({});
      await sh.run('printf %01000d 0').catch(() => {});
      await mcp.flaky.huge({}).catch(() => {});`,
    );

    expect(states).toEqual([
      'mcp.call("flaky","huge",done',
      'sh.run("printf %01000d 0"unknown',
      'mcp.call("flaky","huge",unknown',
    ]);
  });
});
