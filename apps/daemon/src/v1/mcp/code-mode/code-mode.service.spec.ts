import { afterAll, describe, expect, it } from 'vitest';

import type { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import {
  CodeModeBroker,
  type CodeModeSink,
} from '../../agents/services/code-mode.broker';
import type { FlagBroker } from '../../agents/services/flag.broker';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { ScriptWaits } from '../../agents/services/script-waits.registry';
import { UserQuestionBroker } from '../../agents/services/user-question.broker';
import type { ItemKind } from '../../runs/runs.types';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../mcp.types';
import { ToolFailureFlagsService } from '../services/tool-failure-flags.service';
import { AskUserQuestionTool } from '../tools/ask-user-question/ask-user-question.tool';
import { BaseMcpTool } from '../tools/base-mcp-tool';
import {
  NAMES_EVERY_PATH,
  noMcpServers,
  policyAdapter,
} from './__tests__/execute-harness';
import { CodeModeService } from './code-mode.service';
import { FilesCapability } from './files/files.capability';
import { ScriptSandbox } from './script-sandbox';
import { ShellCapability } from './shell/shell.capability';

const RUN = 'run-code-mode-1';
const MEMBER = 'agent';

class FakeTool extends BaseMcpTool {
  constructor(
    readonly name: string,
    private readonly answer: () => Promise<McpToolResult>,
  ) {
    super();
  }
  protected isOffered(): boolean {
    return true;
  }
  protected instructions(): string {
    return `${this.name}.`;
  }
  protected inputSchema(): Record<string, unknown> {
    return { type: 'object', properties: {} };
  }
  protected run(): Promise<McpToolResult> {
    return this.answer();
  }
}

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

function setup(
  sinkOverrides: Partial<CodeModeSink> = {},
  scriptWaits?: ScriptWaits,
  toolFailures = {
    threw: () => {},
    answered: () => {},
  } as unknown as ToolFailureFlagsService,
): {
  service: CodeModeService;
  approvals: ApprovalRegistry;
  rows: { kind: ItemKind; payload: Record<string, unknown> }[];
  delivered: string[];
  tools: string[];
} {
  const sinks = new CodeModeBroker();
  const approvals = new ApprovalRegistry();
  const rows: { kind: ItemKind; payload: Record<string, unknown> }[] = [];
  const delivered: string[] = [];
  const tools: string[] = [];
  sinks.register(RUN, MEMBER, {
    toolCallDeadlineMs: () => null,
    toolOutputLimitChars: () => 100_000,
    decide: () => true,
    persist: (_caller, kind, _role, payload) => {
      rows.push({ kind, payload });
      return Promise.resolve(rows.length);
    },
    announceAwaiting: () => {},
    openExecuteCall: () => 'tu-exec',
    awaitExecuteCall: () => Promise.resolve('tu-exec'),
    deliverLater: (_caller, text, tool) => {
      delivered.push(text);
      tools.push(tool);
      return Promise.resolve();
    },
    lateResultJoinsTurn: () => false,
    betweenTurns: () => false,
    turnOf: () => null,
    folder: () => null,
    scratchpad: () => null,
    policy: () => ({
      mode: 'ask',
      readOnly: false,
      adapter: policyAdapter({}),
      place: null,
    }),
    ...sinkOverrides,
  });
  const service = new CodeModeService(
    sandbox,
    sinks,
    approvals,
    toolFailures,
    { publishUsageSignal: () => {} } as unknown as AgentEventBus,
    NAMES_EVERY_PATH,
    new FilesCapability(new GeniroToolsModeService(), new ProcessRegistry()),
    noMcpServers(),
    new ShellCapability(new GeniroToolsModeService(), new ProcessRegistry()),
    new ProcessRegistry(),
    undefined,
    scriptWaits,
  );
  return { service, approvals, rows, delivered, tools };
}

function context(): McpCallContext {
  const list: McpListContext = {
    runId: RUN,
    memberId: MEMBER,
    conversationId: null,
  };
  return {
    ...list,
    caller: MEMBER,
    requestId: 7,
    remote: false,
    whileCancellable: (call) => call(new AbortController().signal),
  };
}

const ok = (text: string) => (): Promise<McpToolResult> =>
  Promise.resolve({ content: [{ type: 'text', text }], isError: false });

function answerOf(result: McpToolResult): Record<string, unknown> {
  return JSON.parse(result.content[0]!.text) as Record<string, unknown>;
}

describe('CodeModeService', () => {
  it('closes the row of a call that threw inside Geniro and throws it in the script', async () => {
    const { service, rows } = setup();
    const broken = new FakeTool('broken', () =>
      Promise.reject(new Error('disk is full at /secret/path')),
    );
    const result = await service.execute(
      'try { await geniro.broken({}); } catch (e) { return [e.kind, e.message]; }',
      context(),
      [broken],
    );

    expect(answerOf(result).result).toEqual([
      'tool',
      'geniro.broken failed inside Geniro',
    ]);
    expect(rows.map((row) => row.kind)).toEqual(['tool_call', 'tool_result']);
    expect(rows[1]!.payload).toMatchObject({ isError: true });
    expect(JSON.stringify(rows)).not.toContain('/secret/path');
  });

  it('hands back at the next call once the hand-back time passed while the script computed', async () => {
    const { service, delivered, tools } = setup({
      toolCallDeadlineMs: () => 500,
    });
    const chart = new FakeTool('show_chart', ok('drawn'));
    const result = await service.execute(
      'const end = Date.now() + 700; while (Date.now() < end) {} await geniro.show_chart({}); return "late";',
      context(),
      [chart],
    );

    expect(answerOf(result)).toMatchObject({
      error: { kind: 'waiting' },
      waiting: { tool: 'show_chart' },
    });
    await expect.poll(() => delivered).toHaveLength(1);
    expect(delivered[0]).toContain('geniro.show_chart');
    expect(delivered[0]).toContain('drawn');
    expect(tools).toEqual(['show_chart']);
  });

  it('holds the thread waiting on a handed-back call until its result has gone to the agent', async () => {
    const announced: (readonly string[] | undefined)[] = [];
    const waits = new ScriptWaits({
      publishRunStatus: (event: { scriptWaits?: string[] }) => {
        announced.push(event.scriptWaits);
      },
    } as unknown as AgentEventBus);
    let finish: (result: McpToolResult) => void = () => undefined;
    const { service, delivered } = setup(
      {
        toolCallDeadlineMs: () => 500,
        deliverLater: (_caller, text) => {
          delivered.push(text);
          expect(waits.toolsOf(RUN)).toEqual(['read_analyzed_thread']);
          return Promise.resolve();
        },
      },
      waits,
    );
    const read = new FakeTool(
      'read_analyzed_thread',
      () =>
        new Promise<McpToolResult>((resolve) => {
          finish = resolve;
        }),
    );
    const waiting = await service.execute(
      'await geniro.read_analyzed_thread({}); return "late";',
      context(),
      [read],
    );

    expect(answerOf(waiting)).toMatchObject({ error: { kind: 'waiting' } });
    expect(waits.toolsOf(RUN)).toEqual(['read_analyzed_thread']);
    finish({ content: [{ type: 'text', text: 'runs' }], isError: false });
    await expect.poll(() => waits.toolsOf(RUN)).toEqual([]);
    expect(delivered).toHaveLength(1);
    expect(announced).toEqual([['read_analyzed_thread'], []]);
  });

  it('does not tell the agent a handed-back call’s result again once its answer reaches the agent as a message of its own', async () => {
    const { service, delivered } = setup({ toolCallDeadlineMs: () => 500 });
    let answer: (result: McpToolResult) => void = () => undefined;
    const card = new FakeTool(
      'ask_user_question',
      () =>
        new Promise<McpToolResult>((resolve) => {
          answer = resolve;
        }),
    );
    const waiting = await service.execute(
      'const end = Date.now() + 700; while (Date.now() < end) {} await geniro.ask_user_question({}); return "late";',
      context(),
      [card],
    );
    expect(answerOf(waiting)).toMatchObject({
      error: { kind: 'waiting' },
    });
    answer({
      content: [{ type: 'text', text: 'the verdict is on its way' }],
      isError: false,
      answerFollows: true,
    });

    const chart = new FakeTool('show_chart', ok('drawn'));
    await service.execute(
      'const end = Date.now() + 700; while (Date.now() < end) {} await geniro.show_chart({}); return "late";',
      context(),
      [chart],
    );
    await expect.poll(() => delivered).toHaveLength(1);
    expect(delivered[0]).toContain('geniro.show_chart');
  });

  it('tells the agent nothing of a handed-back call the user’s Stop ended', async () => {
    const waits = new ScriptWaits({
      publishRunStatus: () => {},
    } as unknown as AgentEventBus);
    const { service, delivered } = setup(
      { toolCallDeadlineMs: () => 500 },
      waits,
    );
    let answer: (result: McpToolResult) => void = () => undefined;
    const wait = new FakeTool(
      'browser_wait_for',
      () =>
        new Promise<McpToolResult>((resolve) => {
          answer = resolve;
        }),
    );
    await service.execute(
      'const end = Date.now() + 700; while (Date.now() < end) {} await geniro.browser_wait_for({}); return "late";',
      context(),
      [wait],
    );
    answer({
      content: [{ type: 'text', text: 'The user stopped the turn.' }],
      isError: true,
      endedByStop: true,
    });

    await expect.poll(() => waits.toolsOf(RUN)).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it('keeps the logs it returns within the output limit', async () => {
    const { service } = setup({ toolOutputLimitChars: () => 1_000 });
    const result = await service.execute(
      "for (let i = 0; i < 500; i++) console.log(i + 'x'.repeat(100)); return 1;",
      context(),
      [new FakeTool('noop', ok('{}'))],
    );
    const text = result.content[0]!.text;

    expect(text.length).toBeLessThanOrEqual(1_000);
    expect(text).toContain('[logs truncated]');
  });

  it('closes the card of a call the script never awaited once the script ends', async () => {
    const { service, approvals, rows } = setup({ decide: () => null });
    const remove = new FakeTool('delete_task', ok('deleted'));
    const result = await service.execute(
      'geniro.delete_task({ task_id: "t1" }); return "done";',
      context(),
      [remove],
    );

    expect(answerOf(result).result).toBe('done');
    await expect
      .poll(() => rows.map((row) => row.kind))
      .toContain('unanswerable');
    expect(approvals.listByRun(RUN)).toEqual([]);
    expect(
      rows.find((row) => row.kind === 'tool_result')?.payload,
    ).toMatchObject({ isError: true });
  });
});

describe('CodeModeService — the answered question asked again by a script', () => {
  const QUESTION = JSON.stringify({
    questions: [
      { question: 'Apply the change?', options: [{ label: 'Apply' }] },
    ],
  });

  function asking() {
    const questions = new UserQuestionBroker();
    const asked: unknown[] = [];
    questions.register(RUN, MEMBER, (question) => {
      asked.push(question);
      return Promise.resolve({ status: 'answered', answer: 'Apply' });
    });
    return { tools: [new AskUserQuestionTool(questions)], asked };
  }

  it('gives a loop, or a second action, no fresh yes for the very same words', async () => {
    const { service } = setup();
    const { tools, asked } = asking();

    const result = await service.execute(
      `const applied = [];
      for (const target of ['A', 'B', 'C']) {
        try {
          const reply = await geniro.ask_user_question(${QUESTION});
          if (String(reply.answer ?? reply).includes('Apply')) applied.push(target);
        } catch (error) {
          applied.push('refused ' + target);
        }
      }
      return applied;`,
      context(),
      tools,
    );

    expect(answerOf(result).result).toEqual(['A', 'refused B', 'refused C']);
    expect(asked).toHaveLength(1);
  });

  it('raises no flag however often a script repeats, and names no repeat as a call to fix', async () => {
    const raised: unknown[] = [];
    const flags = new ToolFailureFlagsService({
      raiseAutomatic: async (_runId: string, input: unknown) => {
        raised.push(input);
        return 'F-000001';
      },
    } as unknown as FlagBroker);
    const { service } = setup({}, undefined, flags);
    const { tools } = asking();
    await service.execute(
      `await geniro.ask_user_question(${QUESTION});`,
      context(),
      tools,
    );

    for (let pass = 0; pass < 4; pass += 1) {
      const again = await service.execute(
        `return await geniro.ask_user_question(${QUESTION});`,
        context(),
        tools,
      );
      expect(answerOf(again)).not.toHaveProperty('started');
    }

    expect(raised).toEqual([]);
  });

  it('fails a script that lost its answer with the history of it, never a value', async () => {
    const { service } = setup();
    const { tools, asked } = asking();
    await service.execute(
      `await geniro.ask_user_question(${QUESTION});`,
      context(),
      tools,
    );

    const again = await service.execute(
      `return await geniro.ask_user_question(${QUESTION});`,
      context(),
      tools,
    );

    expect(again.isError).toBe(true);
    expect(answerOf(again)).not.toHaveProperty('result');
    expect(answerOf(again)).toMatchObject({
      error: {
        kind: 'tool',
        message: expect.stringMatching(/^ALREADY_ANSWERED:[\s\S]*«Apply»/),
      },
    });
    expect(asked).toHaveLength(1);
  });
});
