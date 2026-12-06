import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { FastifyReply, FastifyRequest } from 'fastify';
import { afterAll, describe, expect, it, vi } from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import type { GeniroToolsMode } from '../../agents/chat.types';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import {
  CodeModeBroker,
  type CodeModeSink,
} from '../../agents/services/code-mode.broker';
import { HostToolResultLedger } from '../../agents/services/host-tool-result.ledger';
import type { ItemKind } from '../../runs/runs.types';
import type { UsageRegistryService } from '../../stats/services/usage-registry.service';
import type { McpTool, McpToolResult } from '../mcp.types';
import { McpServerService } from '../services/mcp-server.service';
import type { ToolFailureFlagsService } from '../services/tool-failure-flags.service';
import { BaseMcpTool } from '../tools/base-mcp-tool';
import { ExecuteTool } from '../tools/execute/execute.tool';
import { gatedForToolsMode } from '../tools/tools-mode-gate';
import type { ExecuteAnswer } from './code-mode.service';
import { CodeModeService } from './code-mode.service';
import { SCRIPT_RESULT_FORMAT } from './script-result';
import { ScriptSandbox } from './script-sandbox';

const RUN_ID = '7f3a9c2e-4b1d-4e8a-9c3f-1a2b3c4d5e6f';
const MEMBER_ID = 'agent';
const EXECUTE_CALL = 'toolu_execute_1';

const toolName = (tool: string): string => `mcp__geniro-7f3a9c2e__${tool}`;

const TASKS = [
  { id: 't1', title: 'Write the spec' },
  { id: 't2', title: 'Review the pull request' },
  { id: 't3', title: 'Ship it' },
];

class FakeTool extends BaseMcpTool {
  constructor(
    readonly name: string,
    private readonly description: string,
    private readonly handler: (args: Record<string, unknown>) => McpToolResult,
  ) {
    super();
  }

  protected isOffered(): boolean {
    return true;
  }

  protected instructions(): string {
    return this.description;
  }

  protected inputSchema(): Record<string, unknown> {
    return { type: 'object', properties: {} };
  }

  protected run(args: Record<string, unknown>): Promise<McpToolResult> {
    return Promise.resolve(this.handler(args));
  }
}

const FAKE_TOOLS: BaseMcpTool[] = [
  new FakeTool('list_tasks', "Lists the board's tasks.", () => ({
    content: [
      {
        type: 'text',
        text: `${TASKS.length} cards match.\n\n${JSON.stringify(TASKS, null, 2)}`,
      },
    ],
    isError: false,
  })),
  new FakeTool('update_task', 'Changes one task on the board.', (args) => ({
    content: [{ type: 'text', text: JSON.stringify({ updated: args.id }) }],
    isError: false,
  })),
  new FakeTool('show_chart', 'Draws a chart in the chat.', () => ({
    content: [{ type: 'text', text: 'chart drawn' }],
    isError: false,
    images: [{ data: 'aGk=', mimeType: 'image/png' }],
  })),
];

function teamCallTools(): BaseMcpTool[] {
  return ['call_agent', 'await_agent', 'message_agent'].map(
    (name) =>
      new FakeTool(name, `Calls ${name}.`, () => ({
        content: [{ type: 'text', text: `${name} answered` }],
        isError: false,
      })),
  );
}

const NO_TOOL_FLAGS = {
  answered: () => undefined,
  threw: () => undefined,
} as unknown as ToolFailureFlagsService;

const NO_USAGE_REGISTRY = {
  registerGeniroTools: async () => undefined,
} as unknown as UsageRegistryService;

const RUNTIME = { version: '0.0.0-acceptance' } as RuntimeInfo;

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

type Reply = Record<string, unknown>;

interface RpcContent {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

interface Row {
  kind: ItemKind;
  payload: Record<string, unknown>;
}

async function post(
  server: McpServerService,
  payload: unknown,
): Promise<Reply> {
  const http = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body: unknown = chunks.length
        ? JSON.parse(Buffer.concat(chunks).toString('utf8'))
        : undefined;
      void server.handlePost(
        RUN_ID,
        MEMBER_ID,
        { raw: req, body, headers: req.headers } as unknown as FastifyRequest,
        { raw: res, hijack: () => {} } as unknown as FastifyReply,
      );
    });
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  try {
    const res = await fetch(
      `http://127.0.0.1:${port}/v1/mcp/${RUN_ID}/${MEMBER_ID}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(payload),
      },
    );
    return JSON.parse(await res.text()) as Reply;
  } finally {
    http.close();
  }
}

function rpc(method: string, params: unknown): Reply {
  return { jsonrpc: '2.0', id: 1, method, params };
}

function executeCall(server: McpServerService, code: string): Promise<Reply> {
  return post(
    server,
    rpc('tools/call', { name: 'execute', arguments: { code } }),
  );
}

function contentOf(reply: Reply): RpcContent[] {
  return (reply.result as { content: RpcContent[] }).content;
}

function executeAnswerOf(reply: Reply): ExecuteAnswer {
  const text = contentOf(reply).find((part) => part.type === 'text')?.text;
  return JSON.parse(text ?? 'null') as ExecuteAnswer;
}

function isErrorOf(reply: Reply): boolean {
  return (reply.result as { isError: boolean }).isError;
}

function listingOf(reply: Reply): { name: string; description: string }[] {
  return (reply.result as { tools: { name: string; description: string }[] })
    .tools;
}

async function waitFor<T>(read: () => T | undefined, what: string): Promise<T> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const found = read();
    if (found !== undefined) {
      return found;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });
  }
  throw new Error(`timed out waiting for ${what}`);
}

function cardOf(rows: Row[]): Promise<Row> {
  return waitFor(
    () => rows.find((row) => row.kind === 'approval_request'),
    'an approval card',
  );
}

function build(
  mode: GeniroToolsMode = 'code',
  extra: readonly BaseMcpTool[] = [],
) {
  const modes: { mode: GeniroToolsMode } = { mode };
  const approvals = new ApprovalRegistry();
  const bus = new AgentEventBus();
  const codeMode = new CodeModeBroker();
  const scripts = new CodeModeService(
    sandbox,
    codeMode,
    approvals,
    NO_TOOL_FLAGS,
    bus,
  );
  const listed: BaseMcpTool[] = [...FAKE_TOOLS, ...extra];
  const tools: McpTool[] = [
    new ExecuteTool(scripts, modes, () => listed),
    ...listed.map((tool) => gatedForToolsMode(tool, modes)),
  ];
  const server = new McpServerService(
    tools,
    RUNTIME,
    new HostToolResultLedger(),
    NO_TOOL_FLAGS,
    bus,
    NO_USAGE_REGISTRY,
  );
  return { server, codeMode, approvals };
}

interface SinkOptions {
  decide?: (toolName: string) => boolean | null;
  toolOutputLimitChars?: number;
  toolCallDeadlineMs?: number;
}

function lendSink(codeMode: CodeModeBroker, options: SinkOptions = {}) {
  const rows: Row[] = [];
  const deliverLater = vi.fn((_caller: string, _text: string) =>
    Promise.resolve(),
  );
  let seq = 0;
  const sink: CodeModeSink = {
    toolCallDeadlineMs: () => options.toolCallDeadlineMs ?? null,
    toolOutputLimitChars: () => options.toolOutputLimitChars ?? null,
    decide: (_caller, name) => (options.decide ?? (() => true))(name),
    persist: (_caller, kind, _role, payload) => {
      rows.push({ kind, payload });
      seq += 1;
      return Promise.resolve(seq);
    },
    announceAwaiting: () => {},
    openExecuteCall: () => EXECUTE_CALL,
    deliverLater,
  };
  codeMode.register(RUN_ID, MEMBER_ID, sink);
  return { rows, deliverLater };
}

describe('execute — a script of Geniro calls', () => {
  it('runs every call a script makes and answers its result, logs, call count and picture, each call resolving with its data', async () => {
    const { server, codeMode } = build();
    const { rows } = lendSink(codeMode);

    const reply = await executeCall(
      server,
      `
        const tasks = await geniro.list_tasks({});
        for (const task of tasks) {
          await geniro.update_task({ id: task.id, status: 'done' });
        }
        console.log('updated', tasks.length);
        await geniro.show_chart({ series: [1, 2, 3] });
        return tasks.map((task) => task.id);
      `,
    );

    expect(executeAnswerOf(reply)).toEqual({
      result: ['t1', 't2', 't3'],
      logs: ['geniro.list_tasks: 3 cards match.', 'updated 3'],
      calls: 5,
    });
    expect(contentOf(reply)).toContainEqual({
      type: 'image',
      data: 'aGk=',
      mimeType: 'image/png',
    });

    const calls = rows.filter((row) => row.kind === 'tool_call');
    const results = rows.filter((row) => row.kind === 'tool_result');
    expect(rows.map((row) => row.kind)).toEqual(
      [...Array(5)].flatMap(() => ['tool_call', 'tool_result']),
    );
    expect(calls.map((row) => row.payload.name)).toEqual([
      toolName('list_tasks'),
      toolName('update_task'),
      toolName('update_task'),
      toolName('update_task'),
      toolName('show_chart'),
    ]);
    expect(results.map((row) => row.payload.name)).toEqual(
      calls.map((row) => row.payload.name),
    );
    expect(results.map((row) => row.payload.id)).toEqual(
      calls.map((row) => row.payload.id),
    );
    expect(rows.every((row) => row.payload.parentCallId === EXECUTE_CALL)).toBe(
      true,
    );
    expect(results.every((row) => row.payload.isError === false)).toBe(true);
  });

  it('lists only execute in code mode, with one line per Geniro function', async () => {
    const { server } = build('code');
    const tools = listingOf(await post(server, rpc('tools/list', {})));

    expect(tools.map((tool) => tool.name)).toEqual(['execute']);
    expect(tools[0]?.description).toContain(SCRIPT_RESULT_FORMAT);
    for (const name of ['list_tasks', 'update_task', 'show_chart']) {
      expect(tools[0]?.description).toMatch(
        new RegExp(`^geniro\\.${name}\\(input\\) — .+$`, 'm'),
      );
    }
  });

  it('lists execute and the team call tools in code mode when the member has callees', async () => {
    const { server } = build('code', teamCallTools());
    const tools = listingOf(await post(server, rpc('tools/list', {})));

    expect(tools.map((tool) => tool.name)).toEqual([
      'execute',
      'call_agent',
      'await_agent',
      'message_agent',
    ]);
  });

  it('keeps the team call tools in the execute listing as geniro functions', async () => {
    const { server } = build('code', teamCallTools());
    const execute = listingOf(await post(server, rpc('tools/list', {}))).find(
      (tool) => tool.name === 'execute',
    );

    for (const name of ['call_agent', 'await_agent', 'message_agent']) {
      expect(execute?.description).toMatch(
        new RegExp(`^geniro\\.${name}\\(input\\) — .+$`, 'm'),
      );
    }
  });

  it('answers a team call tool called by name in code mode as in classic mode', async () => {
    const answer = async (mode: GeniroToolsMode) => {
      const { server } = build(mode, teamCallTools());
      return post(
        server,
        rpc('tools/call', { name: 'message_agent', arguments: {} }),
      );
    };
    const direct = await answer('code');

    expect(isErrorOf(direct)).toBe(false);
    expect(contentOf(direct)).toEqual([
      { type: 'text', text: 'message_agent answered' },
    ]);
    expect(direct).toEqual(await answer('classic'));
  });

  it('lists the classic tools and no execute in classic mode', async () => {
    const { server } = build('classic');
    const tools = listingOf(await post(server, rpc('tools/list', {})));

    expect(tools.map((tool) => tool.name)).toEqual([
      'list_tasks',
      'update_task',
      'show_chart',
    ]);
  });
});

describe('execute — the sandbox', () => {
  it('gives a script no fetch, require or process', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode);

    const reply = await executeCall(
      server,
      'return [typeof fetch, typeof require, typeof process];',
    );

    expect(executeAnswerOf(reply)).toEqual({
      result: ['undefined', 'undefined', 'undefined'],
      logs: [],
      calls: 0,
    });
  });

  it('stops a script that never ends with kind timeout', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode);

    const reply = await executeCall(server, 'while (true) {}');

    expect(executeAnswerOf(reply)).toMatchObject({
      error: { kind: 'timeout' },
    });
    expect(isErrorOf(reply)).toBe(true);
  }, 40_000);

  it('fails a call to a function not offered with a GeniroToolError', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode);

    const reply = await executeCall(
      server,
      `
        try {
          await geniro.delete_everything({});
          return 'ran';
        } catch (err) {
          return err.name;
        }
      `,
    );

    expect(executeAnswerOf(reply).result).toBe('GeniroToolError');
  });

  it('names the functions a script described on every kind of answer, and counts none of them as a call', async () => {
    const { server, codeMode, approvals } = build();
    const { rows, deliverLater } = lendSink(codeMode, {
      toolCallDeadlineMs: 1000,
      decide: (name) => (name === toolName('update_task') ? null : true),
    });

    const normal = await executeCall(
      server,
      "geniro.describe('list_tasks'); geniro.describe('update_task'); geniro.describe('list_tasks'); return 'ok';",
    );
    expect(executeAnswerOf(normal)).toEqual({
      result: 'ok',
      logs: [],
      calls: 0,
      described: ['list_tasks', 'update_task'],
    });

    const failed = await executeCall(
      server,
      "geniro.describe('list_tasks'); throw new Error('boom');",
    );
    expect(executeAnswerOf(failed)).toMatchObject({
      error: {
        kind: 'runtime',
        message:
          "boom — line 1: geniro.describe('list_tasks'); throw new Error('boom');",
      },
      described: ['list_tasks'],
    });

    const waiting = await executeCall(
      server,
      "geniro.describe('update_task'); return await geniro.update_task({ id: 't1' });",
    );
    const card = await cardOf(rows);
    expect(executeAnswerOf(waiting)).toMatchObject({
      error: { kind: 'waiting' },
      waiting: { tool: 'update_task', card: card.payload.id },
      described: ['update_task'],
    });
    expect(rows.filter((row) => row.kind === 'tool_call')).toHaveLength(1);

    expect(approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(true);
    await waitFor(() => deliverLater.mock.calls[0], 'the hand-back');
  });
});

describe('execute — approval', () => {
  it('holds a call the run asks about until its card is answered yes, then runs it', async () => {
    const { server, codeMode, approvals } = build();
    const { rows } = lendSink(codeMode, {
      decide: (name) => (name === toolName('update_task') ? null : true),
    });

    const reply = executeCall(
      server,
      "return await geniro.update_task({ id: 't1' });",
    );
    const card = await cardOf(rows);

    expect(card.payload.toolName).toBe(toolName('update_task'));
    expect(approvals.listByRun(RUN_ID).map((entry) => entry.standing)).toEqual([
      false,
    ]);
    expect(approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(true);
    expect(executeAnswerOf(await reply)).toEqual({
      result: { updated: 't1' },
      logs: [],
      calls: 1,
    });
    expect(
      rows
        .filter((row) => row.kind === 'approval_verdict')
        .map((row) => row.payload),
    ).toEqual([{ id: card.payload.id, allow: true }]);
  });

  it('throws a call the user denies inside the script with kind denied', async () => {
    const { server, codeMode, approvals } = build();
    const { rows } = lendSink(codeMode, {
      decide: (name) => (name === toolName('update_task') ? null : true),
    });

    const reply = executeCall(
      server,
      "try { await geniro.update_task({ id: 't1' }); return 'ran'; } catch (err) { return err.kind; }",
    );
    const card = await cardOf(rows);

    expect(approvals.resolve(RUN_ID, String(card.payload.id), false)).toBe(
      true,
    );
    expect(executeAnswerOf(await reply).result).toBe('denied');
    expect(
      rows
        .filter((row) => row.kind === 'approval_verdict')
        .map((row) => row.payload),
    ).toEqual([{ id: card.payload.id, allow: false }]);
    expect(
      rows.find((row) => row.kind === 'tool_result')?.payload.isError,
    ).toBe(true);
  });

  it('runs a call the run allows without asking', async () => {
    const { server, codeMode } = build();
    const { rows } = lendSink(codeMode, { decide: () => true });

    const reply = await executeCall(
      server,
      "return await geniro.update_task({ id: 't1' });",
    );

    expect(executeAnswerOf(reply)).toEqual({
      result: { updated: 't1' },
      logs: [],
      calls: 1,
    });
    expect(rows.some((row) => row.kind === 'approval_request')).toBe(false);
  });

  it('refuses a call the run forbids with kind denied and no card', async () => {
    const { server, codeMode } = build();
    const { rows } = lendSink(codeMode, { decide: () => false });

    const reply = await executeCall(
      server,
      "try { await geniro.update_task({ id: 't1' }); return 'ran'; } catch (err) { return err.kind; }",
    );

    expect(executeAnswerOf(reply).result).toBe('denied');
    expect(rows.some((row) => row.kind === 'approval_request')).toBe(false);
  });
});

describe('execute — the answer', () => {
  it('cuts an answer longer than the CLI keeps and says how much was cut', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode, { toolOutputLimitChars: 200 });

    const reply = await executeCall(server, "return 'x'.repeat(1000);");
    const text = contentOf(reply)[0]?.text ?? '';

    expect(text.length).toBeLessThanOrEqual(200);
    expect(text).toMatch(/\[truncated \d+ chars\]$/);
  });

  it('runs a script written with TypeScript annotations', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode);

    const reply = await executeCall(
      server,
      "const ids = (ts: {id: string}[]) => ts.map((t: {id: string}) => t.id); return ids([{id: 'a'}]);",
    );

    expect(executeAnswerOf(reply).result).toEqual(['a']);
  });

  it('answers a call still waiting at the deadline, then hands its result back as the next message', async () => {
    const { server, codeMode, approvals } = build();
    const { rows, deliverLater } = lendSink(codeMode, {
      toolCallDeadlineMs: 1000,
      decide: (name) => (name === toolName('update_task') ? null : true),
    });

    const started = Date.now();
    const reply = await executeCall(
      server,
      "return await geniro.update_task({ id: 't1' });",
    );
    const elapsed = Date.now() - started;
    const card = await cardOf(rows);

    expect(elapsed).toBeLessThan(1500);
    expect(executeAnswerOf(reply)).toMatchObject({
      error: { kind: 'waiting' },
      waiting: { tool: 'update_task', card: card.payload.id },
    });

    expect(approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(true);
    const delivered = await waitFor(
      () => deliverLater.mock.calls[0],
      'the hand-back',
    );
    expect(deliverLater).toHaveBeenCalledTimes(1);
    expect(delivered[1]).toContain('geniro.update_task({"id":"t1"})');
    expect(delivered[1]).toContain('{"updated":"t1"}');
  });

  it('keeps every card still waiting after the hand-back through the turn another answer starts', async () => {
    const { server, codeMode, approvals } = build();
    const { rows, deliverLater } = lendSink(codeMode, {
      toolCallDeadlineMs: 1000,
      decide: (name) => (name === toolName('update_task') ? null : true),
    });

    const reply = await executeCall(
      server,
      "return await Promise.all([geniro.update_task({ id: 't1' }), geniro.update_task({ id: 't2' })]);",
    );
    const cards = await waitFor(() => {
      const found = rows.filter((row) => row.kind === 'approval_request');
      return found.length === 2 ? found : undefined;
    }, 'two approval cards');

    expect(executeAnswerOf(reply).error?.kind).toBe('waiting');
    expect(approvals.listByRun(RUN_ID).map((entry) => entry.standing)).toEqual([
      true,
      true,
    ]);
    expect(
      approvals.sweepDeferred(RUN_ID, (entry) => entry.standing !== true),
    ).toEqual([]);

    const cardFor = (task: string): string =>
      String(
        cards.find((card) => (card.payload.input as { id: string }).id === task)
          ?.payload.id,
      );
    expect(approvals.resolve(RUN_ID, cardFor('t1'), false)).toBe(true);
    expect(approvals.resolve(RUN_ID, cardFor('t2'), true)).toBe(true);
    const delivered = await waitFor(
      () =>
        deliverLater.mock.calls.length === 2
          ? deliverLater.mock.calls.map((call) => call[1])
          : undefined,
      'both hand-backs',
    );

    expect(delivered).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^geniro\.update_task\(\{"id":"t1"\}\), which your execute script was waiting on, did not run: the user denied/,
        ),
        expect.stringMatching(
          /^The geniro\.update_task\(\{"id":"t2"\}\) call your execute script was waiting on has finished: \{"updated":"t2"\}/,
        ),
      ]),
    );
  });
});

function executeWith(
  server: McpServerService,
  args: Record<string, unknown>,
): Promise<Reply> {
  return post(server, rpc('tools/call', { name: 'execute', arguments: args }));
}

describe('execute — the script description', () => {
  it('runs a script given a description, and answers it as one without', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode);

    const reply = await executeWith(server, {
      code: "return await geniro.update_task({ id: 't1' });",
      description: 'Mark the first task done',
    });

    expect(isErrorOf(reply)).toBe(false);
    expect(executeAnswerOf(reply)).toEqual({
      result: { updated: 't1' },
      logs: [],
      calls: 1,
    });
  });

  it('runs a script whose description is 200 characters long', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode);

    const reply = await executeWith(server, {
      code: "return await geniro.update_task({ id: 't1' });",
      description: 'd'.repeat(200),
    });

    expect(isErrorOf(reply)).toBe(false);
    expect(executeAnswerOf(reply).calls).toBe(1);
  });

  it('refuses a description of 201 characters as invalid arguments, running nothing', async () => {
    const { server, codeMode } = build();
    const { rows } = lendSink(codeMode);

    const reply = await executeWith(server, {
      code: "return await geniro.update_task({ id: 't1' });",
      description: 'd'.repeat(201),
    });

    expect(isErrorOf(reply)).toBe(true);
    expect(contentOf(reply)[0]?.text).toMatch(/^INVALID_ARGS: /);
    expect(rows).toEqual([]);
  });

  it('still runs a script sent with only its code', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode);

    const reply = await executeCall(
      server,
      "return await geniro.update_task({ id: 't1' });",
    );

    expect(isErrorOf(reply)).toBe(false);
    expect(executeAnswerOf(reply).calls).toBe(1);
  });

  it('tells the agent in the execute listing to always fill in description', async () => {
    const { server } = build('code');
    const execute = listingOf(await post(server, rpc('tools/list', {}))).find(
      (tool) => tool.name === 'execute',
    );

    expect(execute?.description).toMatch(
      /\balways\b[^.]{0,120}\bdescription\b|\bdescription\b[^.]{0,120}\balways\b/i,
    );
  });

  it('stamps the approval card of a call the script makes with the description as scriptPurpose', async () => {
    const { server, codeMode, approvals } = build();
    const { rows } = lendSink(codeMode, {
      decide: (name) => (name === toolName('update_task') ? null : true),
    });

    const reply = executeWith(server, {
      code: "return await geniro.update_task({ id: 't1' });",
      description: 'Mark the first task done',
    });
    const card = await cardOf(rows);

    expect(card.payload.scriptPurpose).toBe('Mark the first task done');
    expect(approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(true);
    expect(executeAnswerOf(await reply).calls).toBe(1);
  });

  it('leaves scriptPurpose off the approval card of a script sent without a description', async () => {
    const { server, codeMode, approvals } = build();
    const { rows } = lendSink(codeMode, {
      decide: (name) => (name === toolName('update_task') ? null : true),
    });

    const reply = executeCall(
      server,
      "return await geniro.update_task({ id: 't1' });",
    );
    const card = await cardOf(rows);

    expect(card.payload).not.toHaveProperty('scriptPurpose');
    expect(approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(true);
    expect(executeAnswerOf(await reply).calls).toBe(1);
  });
});
