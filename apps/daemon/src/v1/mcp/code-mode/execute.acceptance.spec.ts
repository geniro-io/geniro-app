import { afterAll, describe, expect, it, vi } from 'vitest';

import { withHeartbeatLimit } from '../../../../../../vitest.test-limit';
import {
  frozenClock,
  heldTimer,
  releasedBy,
} from '../../../__tests__/frozen-clock';
import type {
  AutomaticFlagInput,
  GeniroToolsMode,
} from '../../agents/chat.types';
import type { FlagBroker } from '../../agents/services/flag.broker';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import {
  PAGE_BYTES,
  pagedAnswer,
} from '../../agents/services/thread-reader.service';
import { toolCallHandBackMs } from '../../agents/utils/tool-call-hand-back';
import type { McpToolResult } from '../mcp.types';
import type { McpServerService } from '../services/mcp-server.service';
import { ToolFailureFlagsService } from '../services/tool-failure-flags.service';
import { BaseMcpTool } from '../tools/base-mcp-tool';
import {
  analyzedThreadResultText,
  historyAnswer,
} from '../tools/read-analyzed-thread/read-analyzed-thread.reader';
import {
  buildExecuteServer,
  contentOf,
  EXECUTE_CALL,
  executeAnswerOf,
  executeCall,
  FakeTool,
  isErrorOf,
  lendSink,
  listingOf,
  post,
  postOnRun,
  type Reply,
  type Row,
  rpc,
  RUN_ID,
} from './__tests__/execute-harness';
import { SCRIPT_RESULT_FORMAT } from './script-result';
import { ScriptSandbox } from './script-sandbox';

const toolName = (tool: string): string => `mcp__geniro__${tool}`;

function teamCallTools(): BaseMcpTool[] {
  return ['call_agent', 'await_agent', 'message_agent'].map(
    (name) =>
      new FakeTool(name, `Calls ${name}.`, () => ({
        content: [{ type: 'text', text: `${name} answered` }],
        isError: false,
      })),
  );
}

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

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
  const modes = new GeniroToolsModeService();
  modes.set(mode);
  return buildExecuteServer(sandbox, modes, extra);
}

describe('execute — geniro.readAnalyzedValue', () => {
  it('reads every part of one long analysed-thread answer through the real tool text and answers it parsed', async () => {
    const digest = {
      totals: { flags: 3 },
      threads: Array.from({ length: 400 }, (_, index) => ({
        runId: `run-${index}`,
        note: 'n'.repeat(200),
      })),
    };
    const asked: Record<string, unknown>[] = [];
    const reader = new FakeTool(
      'read_analyzed_thread',
      'Reads the analysed thread.',
      (args) => {
        asked.push(args);
        return {
          content: [
            {
              type: 'text',
              text: analyzedThreadResultText(
                pagedAnswer(
                  digest,
                  typeof args.offset === 'number' ? args.offset : 0,
                ),
              ),
            },
          ],
          isError: false,
          noteThenJson: true,
        };
      },
    );
    const { server, codeMode } = build('code', [reader]);
    lendSink(codeMode);

    const reply = await executeCall(
      server,
      `
        const whole = await geniro.readAnalyzedValue({ view: 'digest' });
        return { flags: whole.totals.flags, threads: whole.threads.length };
      `,
    );

    expect(executeAnswerOf(reply)).toMatchObject({
      result: { flags: 3, threads: 400 },
    });
    expect(asked.length).toBeGreaterThan(2);
    expect(asked[0]).toEqual({ view: 'digest' });
  });

  it('answers a refusal on the first page through the real tool text with its section and cursor', async () => {
    const reader = new FakeTool(
      'read_analyzed_thread',
      'Reads the analysed thread.',
      () => ({
        content: [
          {
            type: 'text',
            text: analyzedThreadResultText({
              error: 'NOT_A_TEAM',
              message: 'The analysed thread is a plain chat: it has no team.',
            }),
          },
        ],
        isError: false,
        noteThenJson: true,
      }),
    );
    const { server, codeMode } = build('code', [reader]);
    lendSink(codeMode);

    const reply = await executeCall(
      server,
      "return geniro.readAnalyzedValue({ view: 'history', section: 'versions', offset: 0 });",
    );

    expect(executeAnswerOf(reply).result).toEqual({
      error: 'NOT_A_TEAM',
      message: 'The analysed thread is a plain chat: it has no team.',
      section: 'versions',
      cursor: { view: 'history', section: 'versions', offset: 0 },
    });
  });

  it('joins a history record longer than a page from the real section pages, and leaves the next record to the next read', async () => {
    const big = {
      version: { version: 'hash-2', number: 2, current: false },
      note: 'b'.repeat(PAGE_BYTES * 2),
    };
    const history = {
      team: 'dev-team',
      versions: [
        { version: { version: 'hash-1', number: 1, current: false } },
        big,
        { version: { version: 'hash-3', number: 3, current: true } },
      ],
      changeLog: [],
      recommendations: [],
      members: [],
    };
    const asked: Record<string, unknown>[] = [];
    const reader = new FakeTool(
      'read_analyzed_thread',
      'Reads the analysed thread.',
      (args) => {
        asked.push(args);
        return {
          content: [
            {
              type: 'text',
              text: analyzedThreadResultText(
                historyAnswer(
                  history,
                  args as Parameters<typeof historyAnswer>[1],
                ),
              ),
            },
          ],
          isError: false,
          noteThenJson: true,
        };
      },
    );
    const { server, codeMode } = build('code', [reader]);
    lendSink(codeMode);

    const reply = await executeCall(
      server,
      "return geniro.readAnalyzedValue({ view: 'history', section: 'versions', offset: 1, part: 0 });",
    );

    expect(executeAnswerOf(reply).result).toEqual(big);
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.every((query) => query.offset === 1)).toBe(true);
  });
});

describe('execute — the error a script hands on', () => {
  it('names the call whose error answer the script handed on, not an earlier one it caught with the same words', async () => {
    const refusal = 'a pointer needs `subject`';
    const failing = (name: string) =>
      new FakeTool(name, `Fails ${name}.`, () => ({
        content: [{ type: 'text', text: refusal }],
        isError: true,
      }));
    const { server, codeMode } = build('code', [
      failing('first_tool'),
      failing('second_tool'),
    ]);
    const { rows } = lendSink(codeMode);

    const reply = await executeCall(
      server,
      `
        try { await geniro.first_tool({}); } catch {}
        await geniro.second_tool({});
      `,
    );

    const idOf = (name: string) =>
      rows.find(
        (row) =>
          row.kind === 'tool_call' && String(row.payload.name).endsWith(name),
      )?.payload.id;
    expect(idOf('second_tool')).toBeDefined();
    expect(executeAnswerOf(reply).error).toMatchObject({
      kind: 'tool',
      message: refusal,
      callId: idOf('second_tool'),
    });
    expect(idOf('first_tool')).not.toBe(idOf('second_tool'));
  });
});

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
        new RegExp(`^${name}\\(\\{…\\}\\)$`, 'm'),
      );
    }
  });

  it.each(['code', 'classic'] as const)(
    'lists the same tools, word for word, in every run (%s)',
    async (mode) => {
      const other = '0b9d4e17-2c3a-4f5b-8d6e-7a8b9c0d1e2f';
      const { server } = build(mode, teamCallTools());
      const first = listingOf(await post(server, rpc('tools/list', {})));
      const second = listingOf(
        await postOnRun(server, other, rpc('tools/list', {})),
      );

      expect(first.length).toBeGreaterThan(0);
      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      for (const runId of [RUN_ID, other]) {
        expect(JSON.stringify(first)).not.toContain(runId.slice(0, 8));
      }
    },
  );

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
        new RegExp(`^${name}\\(\\{…\\}\\)$`, 'm'),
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
  it('asks for the execute call that sent this script’s own code', async () => {
    const { server, codeMode } = build();
    const { openExecuteCall } = lendSink(codeMode);

    await executeCall(server, 'return 2;');

    expect(openExecuteCall).toHaveBeenCalledWith(
      expect.any(String),
      'return 2;',
    );
  });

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

  it(
    'stops a script that never ends with kind timeout',
    withHeartbeatLimit(40_000, async () => {
      const { server, codeMode } = build();
      lendSink(codeMode);

      const reply = await executeCall(server, 'while (true) {}');

      expect(executeAnswerOf(reply)).toMatchObject({
        error: { kind: 'timeout' },
      });
      expect(isErrorOf(reply)).toBe(true);
    }),
    Infinity,
  );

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

  it.each([
    [
      'says a tool is back on the next turn while the CLI works by itself',
      true,
    ],
    ['says nothing of turns to an agent inside one', false],
  ])('%s', async (_title, betweenTurns) => {
    const { server, codeMode } = build();
    lendSink(codeMode, { betweenTurns });

    const reply = await executeCall(
      server,
      `
        const refused = await geniro.save_project_instructions({}).catch((err) => err.message);
        return [refused, geniro.describe('save_project_instructions')];
      `,
    );

    for (const text of executeAnswerOf(reply).result as string[]) {
      expect(text).toContain('is not offered to this agent');
      expect(text.includes('publish_action')).toBe(betweenTurns);
    }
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
      toolCallDeadlineMs: 4_321,
      decide: (name) => (name === toolName('update_task') ? null : true),
    });

    const wait = toolCallHandBackMs(4_321);
    const clock = frozenClock([wait]);
    const reply = await releasedBy(
      clock,
      executeCall(server, "return await geniro.update_task({ id: 't1' });"),
      1,
      wait,
    );
    vi.restoreAllMocks();
    const card = await cardOf(rows);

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

  it.each([
    [
      true,
      'Its result reaches you as a message while you keep working, or as your next message if your turn has ended by then.',
    ],
    [
      false,
      'Its result arrives as your next message once your turn has ended, so end your turn only when nothing is left that does not need it.',
    ],
  ])(
    'lets the agent go on with other work at the hand-back, saying how the result reaches it (joins its turn: %s)',
    async (joins, arrives) => {
      const { server, codeMode, approvals } = build();
      const { rows, deliverLater } = lendSink(codeMode, {
        toolCallDeadlineMs: 1000,
        lateResultJoinsTurn: joins,
        decide: (name) => (name === toolName('update_task') ? null : true),
      });

      const reply = await executeCall(
        server,
        "return await geniro.update_task({ id: 't1' });",
      );
      const card = await cardOf(rows);
      const message = String(executeAnswerOf(reply).error?.message);

      expect(message).toContain(
        'Meanwhile, go on with any work that does not need its result.',
      );
      expect(message).toContain(arrives);
      expect(message).not.toContain('end your turn now');
      expect(approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(
        true,
      );
      await waitFor(() => deliverLater.mock.calls[0], 'the hand-back');
    },
  );

  it('keeps every card still waiting after the hand-back through the turn another answer starts', async () => {
    const { server, codeMode, approvals } = build();
    const { rows, deliverLater } = lendSink(codeMode, {
      toolCallDeadlineMs: 1000,
      decide: (name) => (name === toolName('update_task') ? null : true),
    });

    const handBack = heldTimer(toolCallHandBackMs(1000));
    const run = executeCall(
      server,
      "return await Promise.all([geniro.update_task({ id: 't1' }), geniro.update_task({ id: 't2' })]);",
    );
    const cards = await waitFor(() => {
      const found = rows.filter((row) => row.kind === 'approval_request');
      return found.length === 2 ? found : undefined;
    }, 'two approval cards');
    handBack();
    const reply = await run;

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

const refusing = (name: string, text: string): BaseMcpTool =>
  new FakeTool(name, `Refuses every ${name} call.`, () => ({
    content: [{ type: 'text', text }],
    isError: true,
  }));

class SlowTool extends BaseMcpTool {
  readonly name = 'slow_save';

  protected isOffered(): boolean {
    return true;
  }

  protected instructions(): string {
    return 'Saves something, slowly.';
  }

  protected inputSchema(): Record<string, unknown> {
    return { type: 'object', properties: {} };
  }

  protected run(): Promise<McpToolResult> {
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve({
          content: [{ type: 'text', text: 'saved late' }],
          isError: false,
        });
      }, 300);
    });
  }
}

function flagged() {
  const causes: string[] = [];
  const flags = new ToolFailureFlagsService({
    raiseAutomatic: (_runId: string, input: AutomaticFlagInput) => {
      causes.push(input.cause);
      return Promise.resolve('F-000001');
    },
  } as unknown as FlagBroker);
  return { causes, flags };
}

describe('execute — a script that fails partway', () => {
  it('lists every call it started, in start order, with what each came to', async () => {
    const { server, codeMode } = build('code', [
      refusing('memory_save', 'INVALID_ENTRY: the title is 124 characters'),
      new SlowTool(),
    ]);
    lendSink(codeMode);

    const reply = await executeCall(
      server,
      `
        await geniro.update_task({ id: 't1' });
        await Promise.all([
          geniro.memory_save({ title: 'x' }),
          geniro.slow_save({}),
        ]);
      `,
    );

    const answer = executeAnswerOf(reply);
    expect(answer.error).toMatchObject({
      kind: 'tool',
      message: 'INVALID_ENTRY: the title is 124 characters',
    });
    expect(answer.started?.calls).toEqual([
      {
        call: 'geniro.update_task({"id":"t1"})',
        state: 'done',
        answer: '{"updated":"t1"}',
      },
      {
        call: 'geniro.memory_save({"title":"x"})',
        state: 'failed',
        answer: 'INVALID_ENTRY: the title is 124 characters',
      },
      { call: 'geniro.slow_save({})', state: 'unknown' },
    ]);
    expect(answer.started?.note).toContain('do not make it again');
  });

  it('marks a call that failed inside geniro as unknown, with its answer', async () => {
    const { server, codeMode } = build('code', [
      new FakeTool('memory_save', 'Saves a memory.', () => ({
        content: [{ type: 'text', text: 'the database is locked' }],
        isError: true,
        failure: 'internal',
      })),
    ]);
    lendSink(codeMode);

    const reply = await executeCall(
      server,
      "await geniro.memory_save({ title: 'x' });",
    );

    expect(executeAnswerOf(reply).started?.calls).toEqual([
      {
        call: 'geniro.memory_save({"title":"x"})',
        state: 'unknown',
        answer: 'the database is locked',
      },
    ]);
  });

  it('marks a call the run forbids as refused', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode, { decide: (tool) => tool !== toolName('update_task') });

    const reply = await executeCall(
      server,
      "await geniro.show_chart({ series: [1] }); await geniro.update_task({ id: 't1' });",
    );

    expect(
      executeAnswerOf(reply).started?.calls.map(({ call, state }) => [
        call,
        state,
      ]),
    ).toEqual([
      ['geniro.show_chart({"series":[1]})', 'done'],
      ['geniro.update_task({"id":"t1"})', 'refused'],
    ]);
  });

  it.each([
    {
      name: 'a navigate, then an executor that returns a value',
      code: "await geniro.browser_navigate({ url: 'https://geniro.io' });\nawait new Promise((r) => 0);",
      line: 2,
      calls: ['geniro.browser_navigate({"url":"https://geniro.io"})'],
      clicks: 0,
    },
    {
      name: 'two clicks, then an executor that never calls its resolve',
      code: "await geniro.browser_click({ ref: 'e33' });\nawait geniro.browser_click({ ref: 'e34' });\nawait new Promise((r) => r);",
      line: 3,
      calls: [
        'geniro.browser_click({"ref":"e33"})',
        'geniro.browser_click({"ref":"e34"})',
      ],
      clicks: 2,
    },
  ])(
    'ends a script left waiting on nothing after $name as unsettled, naming the line and the calls that ran, each made once',
    async ({ code, line, calls, clicks }) => {
      const made: string[] = [];
      const browser = (name: string) =>
        new FakeTool(name, `Drives the browser: ${name}.`, (args) => {
          made.push(name);
          return {
            content: [{ type: 'text', text: JSON.stringify({ done: args }) }],
            isError: false,
          };
        });
      const { server, codeMode } = build('code', [
        browser('browser_navigate'),
        browser('browser_click'),
      ]);
      lendSink(codeMode);

      const answer = executeAnswerOf(await executeCall(server, code));

      expect(answer.error).toMatchObject({ kind: 'unsettled', line });
      expect(answer.error?.message).toMatch(/^SCRIPT_UNSETTLED: /);
      expect(answer.error?.message).toContain(
        `line ${line}: await new Promise`,
      );
      expect(
        answer.started?.calls.map((started) => [started.call, started.state]),
      ).toEqual(calls.map((call) => [call, 'done']));
      expect(made.filter((name) => name === 'browser_click')).toHaveLength(
        clicks,
      );
      expect(made).toHaveLength(calls.length);
    },
  );

  it('adds no list to a script that succeeds or fails before starting any call', async () => {
    const { server, codeMode } = build();
    lendSink(codeMode);

    const succeeded = await executeCall(
      server,
      "return await geniro.update_task({ id: 't1' });",
    );
    const threw = await executeCall(server, "throw new Error('boom');");

    expect(executeAnswerOf(succeeded).started).toBeUndefined();
    expect(executeAnswerOf(threw).started).toBeUndefined();
  });
});

describe('execute — failure flags', () => {
  function buildFlagged(extra: readonly BaseMcpTool[]) {
    const { causes, flags } = flagged();
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const built = buildExecuteServer(sandbox, modes, extra, undefined, flags);
    lendSink(built.codeMode);
    return { causes, server: built.server };
  }

  it("raises one flag, the inner tool's, when scripts fail on that tool's refusal", async () => {
    const { causes, server } = buildFlagged([
      refusing('report_recommendations', 'Not recorded: remove names hotspot'),
    ]);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const reply = await executeCall(
        server,
        'await geniro.report_recommendations({});',
      );
      expect(isErrorOf(reply)).toBe(true);
    }

    expect(causes).toEqual(['tool_refused:report_recommendations']);
  });

  it('counts each inner tool on its own and never execute, across different refusals in one series', async () => {
    const { causes, server } = buildFlagged([
      refusing(
        'call_agent',
        "INVALID_ARGS: 'title' must be a non-empty string",
      ),
      refusing('team_note', 'INVALID_ARGS: kind is required'),
    ]);

    for (const tool of [
      'call_agent',
      'team_note',
      'call_agent',
      'team_note',
      'call_agent',
    ]) {
      await executeCall(server, `await geniro.${tool}({});`);
    }

    expect(causes).toEqual(['tool_refused:call_agent']);
  });

  it("still flags execute for the script's own errors", async () => {
    const { causes, server } = buildFlagged([]);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await executeCall(server, "throw new Error('boom');");
    }

    expect(causes).toEqual(['tool_refused:execute']);
  });

  it('flags execute when the script turns an inner refusal into an error of its own', async () => {
    const { causes, server } = buildFlagged([
      refusing('team_note', 'INVALID_ARGS: kind is required'),
    ]);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await executeCall(
        server,
        "try { await geniro.team_note({}); } catch { throw new Error('note failed'); }",
      );
    }

    expect(causes).toEqual(['tool_refused:team_note', 'tool_refused:execute']);
  });
});
