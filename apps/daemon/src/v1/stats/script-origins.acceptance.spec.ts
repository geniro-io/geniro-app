import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HOST_MCP_SERVER_NAME } from '../agents/utils/host-question';
import { Item } from '../runs/entity/item.entity';
import type { AgentKind } from '../runs/runs.types';
import { metricLedgerDb } from './__tests__/metric-ledger-db';
import { ToolCallEvent } from './entity/tool-call-event.entity';
import { UsageEvent } from './entity/usage-event.entity';
import { ScriptTurnsService } from './services/script-turns.service';
import { PROMPT_CACHE_WARMUP_SEQ, type ToolUsageRowWire } from './stats.types';

type Db = Awaited<ReturnType<typeof metricLedgerDb>>;

const RUN = 'run-00000001';
const EXEC = 'abc123';
const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 10, 1, 10, 0, 0);

const at = (seconds: number): string =>
  new Date(T0 + seconds * SECOND).toISOString();

function geniroTool(run: string, tool: string): string {
  return 'mcp__' + HOST_MCP_SERVER_NAME + '__' + tool;
}

function rowOf(
  rows: ToolUsageRowWire[],
  subject: string,
  source: string,
): ToolUsageRowWire | undefined {
  return rows.find((row) => row.subject === subject && row.source === source);
}

async function journal(db: Db): Promise<ToolCallEvent[]> {
  return db.em
    .fork()
    .find(ToolCallEvent, {}, { orderBy: { occurredAt: 'asc' } });
}

async function feedScriptRead(db: Db): Promise<void> {
  await db.feed(
    RUN,
    'tool_call',
    { id: EXEC, name: geniroTool(RUN, 'execute') },
    at(0),
    'dev',
  );
  await db.feed(
    RUN,
    'tool_call',
    { id: EXEC + '#0', name: 'Read', parentCallId: EXEC },
    at(1),
    'dev',
  );
  await db.feed(
    RUN,
    'tool_result',
    { id: EXEC + '#0', name: null, isError: false, parentCallId: EXEC },
    at(2),
    'dev',
  );
}

describe('tool-call origin — calls a Geniro script makes', () => {
  let db: Db;

  beforeEach(async () => {
    db = await metricLedgerDb();
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  it('counts the Read and the geniro call a script makes as script calls, and the execute call itself as direct', async () => {
    await db.seedRun(RUN);
    await db.seedMember(RUN, 'dev', 'claude');
    await feedScriptRead(db);
    await db.feed(
      RUN,
      'tool_call',
      {
        id: EXEC + '#1',
        name: geniroTool(RUN, 'list_tasks'),
        parentCallId: EXEC,
      },
      at(3),
      'dev',
    );
    await db.feed(
      RUN,
      'tool_result',
      { id: EXEC + '#1', name: null, isError: false, parentCallId: EXEC },
      at(4),
      'dev',
    );
    await db.feed(
      RUN,
      'tool_result',
      { id: EXEC, name: null, isError: false },
      at(5),
      'dev',
    );

    const rows = (await db.toolUsage.list()).rows;
    expect(rowOf(rows, 'Read', '')).toMatchObject({
      calls: 1,
      scriptCalls: 1,
      cliScriptCalls: 0,
    });
    expect(rowOf(rows, 'list_tasks', 'geniro')).toMatchObject({
      calls: 1,
      scriptCalls: 1,
      cliScriptCalls: 0,
    });
    expect(rowOf(rows, 'execute', 'geniro')).toMatchObject({
      calls: 1,
      scriptCalls: 0,
    });
    expect((await journal(db)).map((row) => [row.tool, row.origin])).toEqual([
      ['Read', 'script'],
      ['list_tasks', 'script'],
      ['execute', null],
    ]);
  });

  it('keeps a direct Read of the same thread out of the script count and out of the journal origin', async () => {
    await db.seedRun(RUN);
    await db.seedMember(RUN, 'dev', 'claude');
    await feedScriptRead(db);
    await db.feed(
      RUN,
      'tool_call',
      { id: 'toolu_01DIRECT', name: 'Read' },
      at(6),
      'dev',
    );
    await db.feed(
      RUN,
      'tool_result',
      { id: 'toolu_01DIRECT', name: null, isError: false },
      at(7),
      'dev',
    );

    const rows = (await db.toolUsage.list()).rows;
    expect(rowOf(rows, 'Read', '')).toMatchObject({
      calls: 2,
      scriptCalls: 1,
      cliScriptCalls: 0,
    });
    const reads = (await journal(db)).filter((row) => row.tool === 'Read');
    expect(reads.map((row) => row.origin)).toEqual(['script', null]);
  });
});

describe('tool-call origin — a CLI’s own code mode', () => {
  let db: Db;

  beforeEach(async () => {
    db = await metricLedgerDb();
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  it('counts a claude Bash with a toolu_cc_ id and no parent as a cliScript call', async () => {
    await db.seedRun(RUN);
    await db.seedMember(RUN, 'dev', 'claude');
    await db.feed(
      RUN,
      'tool_call',
      { id: 'toolu_cc_a1', name: 'Bash' },
      at(0),
      'dev',
    );
    await db.feed(
      RUN,
      'tool_result',
      { id: 'toolu_cc_a1', name: null, isError: false },
      at(1),
      'dev',
    );

    const rows = (await db.toolUsage.list()).rows;
    expect(rowOf(rows, 'Bash', '')).toMatchObject({
      calls: 1,
      cliScriptCalls: 1,
      scriptCalls: 0,
    });
    expect((await journal(db)).map((row) => row.origin)).toEqual(['cliScript']);
  });

  it('counts a codex call its code mode made as cliScript, and a direct model’s as direct', async () => {
    await db.seedRun(RUN);
    await db.seedMember(RUN, 'dev', 'codex');
    // Item ids as codex 0.177.4 reports them: one made inside its code mode,
    // one a model without it made itself.
    const ids = ['exec-f95df645-5374-455b-96de-0d60c39550bb', 'call_Xy12'];
    for (const [index, id] of ids.entries()) {
      await db.feed(
        RUN,
        'tool_call',
        { id, name: 'shell' },
        at(index * 2),
        'dev',
      );
      await db.feed(
        RUN,
        'tool_result',
        { id, name: null, isError: false },
        at(index * 2 + 1),
        'dev',
      );
    }

    const rows = (await db.toolUsage.list()).rows;
    expect(rowOf(rows, 'shell', '')).toMatchObject({
      calls: 2,
      cliScriptCalls: 1,
      scriptCalls: 0,
    });
    expect((await journal(db)).map((row) => row.origin)).toEqual([
      'cliScript',
      null,
    ]);
  });

  it('counts a claude call made under a sub-agent as subagent and journals nothing for it', async () => {
    await db.seedRun(RUN);
    await db.seedMember(RUN, 'dev', 'claude');
    await db.feed(
      RUN,
      'tool_call',
      { id: 'toolu_cc_a2', name: 'Bash', parentToolUseId: 'toolu_task_1' },
      at(0),
      'dev',
    );
    await db.feed(
      RUN,
      'tool_result',
      {
        id: 'toolu_cc_a2',
        name: null,
        isError: false,
        parentToolUseId: 'toolu_task_1',
      },
      at(1),
      'dev',
    );

    const rows = (await db.toolUsage.list()).rows;
    expect(rowOf(rows, 'Bash', '')).toMatchObject({
      calls: 1,
      subagentCalls: 1,
      cliScriptCalls: 0,
    });
    expect(await journal(db)).toEqual([]);
  });

  it('keeps a codex call with a toolu_cc_ id direct, because the prefix is claude’s alone', async () => {
    await db.seedRun(RUN);
    await db.seedMember(RUN, 'dev', 'codex');
    await db.feed(
      RUN,
      'tool_call',
      { id: 'toolu_cc_c1', name: 'shell', toolKind: 'execute' },
      at(0),
      'dev',
    );
    await db.feed(
      RUN,
      'tool_result',
      { id: 'toolu_cc_c1', name: null, isError: false },
      at(1),
      'dev',
    );

    const rows = (await db.toolUsage.list()).rows;
    expect(rowOf(rows, 'shell', '')).toMatchObject({
      calls: 1,
      cliScriptCalls: 0,
      scriptCalls: 0,
    });
    expect((await journal(db)).map((row) => row.origin)).toEqual([null]);
  });
});

describe('UsageOriginRecountService', () => {
  const RUN_A = 'run-recount-a';
  const RUN_GONE = 'run-recount-gone';
  let db: Db;

  beforeEach(async () => {
    db = await metricLedgerDb();
    await db.seedRun(RUN_A);
    await db.seedMember(RUN_A, 'dev', 'claude');
    const occurred = new Date(Date.now() - DAY);
    const fork = db.em.fork();
    const journalRow = (runId: string, seq: number, tool: string) =>
      fork.create(ToolCallEvent, {
        runId,
        seq,
        occurredAt: occurred,
        teamSlug: null,
        memberId: 'dev',
        agentKind: 'claude',
        tool,
        mcpServer: null,
        ok: true,
        durationMs: null,
      } as ToolCallEvent);
    fork.persist([
      journalRow(RUN_A, 3, 'Read'),
      journalRow(RUN_A, 4, 'Bash'),
      journalRow(RUN_A, 5, 'Read'),
      journalRow(RUN_GONE, 1, 'Grep'),
    ]);
    for (const [seq, payloadId] of [
      [3, 'p#3'],
      [4, 'toolu_cc_x'],
      [5, 'toolu_01'],
    ] as const) {
      fork.persist(
        fork.create(Item, {
          runId: RUN_A,
          seq,
          kind: 'tool_result',
          role: null,
          memberId: 'dev',
          payload: JSON.stringify({ id: payloadId, isError: false }),
          createdAt: occurred,
          inCall: null,
          payloadId,
        } as Item),
      );
    }
    await fork.flush();
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  it('moves past direct calls into script and cliScript from the items each journal row names', async () => {
    await db.backfill.runQuietly();
    expect(db.backfill.done).toBe(true);
    await db.recount.runQuietly();

    const list = await db.toolUsage.list();
    expect(rowOf(list.rows, 'Read', '')).toMatchObject({
      calls: 2,
      scriptCalls: 1,
      cliScriptCalls: 0,
    });
    expect(rowOf(list.rows, 'Bash', '')).toMatchObject({
      calls: 1,
      scriptCalls: 0,
      cliScriptCalls: 1,
    });
    expect(rowOf(list.rows, 'Grep', '')).toMatchObject({
      calls: 1,
      scriptCalls: 0,
      cliScriptCalls: 0,
    });
    expect(
      (await journal(db))
        .sort((a, b) => a.seq - b.seq)
        .map((row) => [row.seq, row.origin]),
    ).toEqual([
      [1, null],
      [3, 'script'],
      [4, 'cliScript'],
      [5, null],
    ]);
  });

  it('changes nothing on a second run', async () => {
    await db.backfill.runQuietly();
    const recount = db.recount;
    await recount.runQuietly();
    const before = await db.toolUsage.list();
    const originsBefore = (await journal(db)).map((row) => row.origin);

    await recount.runQuietly();

    expect((await db.toolUsage.list()).rows).toEqual(before.rows);
    expect((await journal(db)).map((row) => row.origin)).toEqual(originsBefore);
  });

  it('reports the oldest journal row as originsSince', async () => {
    await db.backfill.runQuietly();
    await db.recount.runQuietly();

    const oldest = (await journal(db))[0];
    expect((await db.toolUsage.list()).originsSince).toBe(
      oldest?.occurredAt.toISOString(),
    );
  });

  it('waits for the backfill: leaves the journal alone until it is done', async () => {
    await db.recount.runQuietly();

    expect((await journal(db)).map((row) => row.origin)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('ScriptTurnsService', () => {
  const MODEL = 'claude-test';
  let db: Db;
  let now: number;

  beforeEach(async () => {
    db = await metricLedgerDb();
    now = Date.now();
    await journalStart();
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  /** The tool log of another thread, kept for 30 days: every turn of the tests falls inside it. */
  async function journalStart(): Promise<void> {
    const fork = db.em.fork();
    fork.persist(
      fork.create(ToolCallEvent, {
        runId: 'run-older',
        seq: 1,
        occurredAt: new Date(now - 30 * DAY),
        teamSlug: null,
        memberId: null,
        agentKind: 'claude',
        tool: 'Grep',
        mcpServer: null,
        ok: true,
        durationMs: null,
        origin: null,
      } as ToolCallEvent),
    );
    await fork.flush();
  }

  async function turn(o: {
    seq: number;
    hoursAgo: number;
    agentKind?: AgentKind;
    model?: string;
    numTurns?: number | null;
    purpose?: string | null;
  }): Promise<void> {
    const fork = db.em.fork();
    fork.persist(
      fork.create(UsageEvent, {
        runId: 'run-turns',
        seq: o.seq,
        memberId: 'dev',
        occurredAt: new Date(now - o.hoursAgo * HOUR),
        agentKind: o.agentKind ?? 'claude',
        model: o.model ?? MODEL,
        numTurns: o.numTurns === undefined ? 4 : o.numTurns,
        purpose: o.purpose ?? null,
        inputTokens: 1000,
        outputTokens: 200,
        costUsd: 0.5,
        durationMs: 60000,
        heldMs: 0,
      } as UsageEvent),
    );
    await fork.flush();
  }

  async function action(o: {
    seq: number;
    hoursAgo: number;
    tool: string;
    mcpServer?: string | null;
    origin: string | null;
    ok: boolean;
    agentKind?: AgentKind;
  }): Promise<void> {
    const fork = db.em.fork();
    fork.persist(
      fork.create(ToolCallEvent, {
        runId: 'run-turns',
        seq: o.seq,
        occurredAt: new Date(now - o.hoursAgo * HOUR),
        teamSlug: null,
        memberId: 'dev',
        agentKind: o.agentKind ?? 'claude',
        tool: o.tool,
        mcpServer: o.mcpServer ?? null,
        ok: o.ok,
        durationMs: null,
        origin: o.origin,
      } as ToolCallEvent),
    );
    await fork.flush();
  }

  async function read(days: number) {
    return new ScriptTurnsService(db.em, db.ledger).read(days);
  }

  it('groups turns by what their actions were, and states the figures of each group', async () => {
    await turn({ seq: 10, hoursAgo: 30 });
    await turn({ seq: 20, hoursAgo: 10 });
    await action({
      seq: 21,
      hoursAgo: 8,
      tool: 'Read',
      origin: 'script',
      ok: true,
    });
    await action({
      seq: 22,
      hoursAgo: 7,
      tool: 'list_tasks',
      mcpServer: 'geniro',
      origin: 'script',
      ok: false,
    });
    await action({
      seq: 23,
      hoursAgo: 7.5,
      tool: 'execute',
      mcpServer: 'geniro',
      origin: null,
      ok: true,
    });
    await turn({ seq: 30, hoursAgo: 5 });
    await action({
      seq: 31,
      hoursAgo: 3,
      tool: 'Bash',
      origin: 'cliScript',
      ok: true,
    });
    await turn({ seq: 40, hoursAgo: 1 });

    const turns = await read(7);
    expect(Date.parse(turns.to) - Date.parse(turns.from)).toBe(7 * DAY);
    expect(turns.minComparedTurns).toBe(20);
    const group = (kind: string) =>
      turns.groups.find(
        (g) =>
          g.agentKind === 'claude' && g.model === MODEL && g.group === kind,
      );
    expect(group('none')).toMatchObject({
      turns: 2,
      tooFew: true,
      actions: 0,
      failedActions: 0,
      modelCallsPerTurn: 4,
      actionsPerModelCall: 0,
      tokensPerTurn: 1200,
      costPerTurnUsd: 0.5,
      workedMsPerTurn: 60000,
      failedShare: null,
    });
    expect(group('script')).toMatchObject({
      turns: 1,
      actions: 2,
      failedActions: 1,
      modelCallsPerTurn: 4,
      actionsPerModelCall: 0.5,
      failedShare: 0.5,
    });
    expect(group('cliScript')).toMatchObject({
      turns: 1,
      actions: 1,
      failedActions: 0,
      actionsPerModelCall: 0.25,
      failedShare: 0,
    });
  });

  it('marks a group under 20 turns as too few and not for comparison, and not a group of 20', async () => {
    for (let i = 0; i < 20; i += 1) {
      await turn({ seq: 300 + i, hoursAgo: 2 * i + 1, model: 'model-20' });
    }
    for (let i = 0; i < 19; i += 1) {
      await turn({ seq: 400 + i, hoursAgo: 2 * i + 1, model: 'model-19' });
    }

    const turns = await read(7);
    expect(turns.groups.find((g) => g.model === 'model-20')).toMatchObject({
      turns: 20,
      tooFew: false,
    });
    expect(turns.groups.find((g) => g.model === 'model-19')).toMatchObject({
      turns: 19,
      tooFew: true,
    });
  });

  it('gives a codex group no model-call or action-per-call figure, since codex reports no turn count', async () => {
    await turn({
      seq: 500,
      hoursAgo: 4,
      agentKind: 'codex',
      model: 'codex-test',
      numTurns: null,
    });
    await action({
      seq: 150,
      hoursAgo: 2,
      tool: 'shell',
      origin: null,
      ok: true,
      agentKind: 'codex',
    });
    await turn({
      seq: 501,
      hoursAgo: 1,
      agentKind: 'codex',
      model: 'codex-test',
      numTurns: null,
    });

    const turns = await read(7);
    expect(turns.groups.find((g) => g.agentKind === 'codex')).toMatchObject({
      group: 'none',
      turns: 2,
      actions: 1,
      modelCallsPerTurn: null,
      actionsPerModelCall: null,
      tokensPerTurn: 1200,
    });
  });

  it('does not count a cache warm-up as a turn, though it is spend', async () => {
    await turn({
      seq: PROMPT_CACHE_WARMUP_SEQ - 1,
      hoursAgo: 1,
      numTurns: null,
      purpose: 'cache_warmup',
    });
    await turn({ seq: 601, hoursAgo: 2 });

    const turns = await read(7);
    expect(
      turns.groups.find((g) => g.model === MODEL && g.group === 'none'),
    ).toMatchObject({ turns: 1, costPerTurnUsd: 0.5 });
  });

  it('reports the day the journal starts as coveredFrom when the window reaches before it, and none when it does not', async () => {
    await turn({ seq: 1, hoursAgo: 2 });
    await turn({ seq: 2, hoursAgo: 1 });

    expect((await read(90)).coveredFrom).toBe(
      new Date(now - 30 * DAY).toISOString(),
    );
    expect((await read(7)).coveredFrom).toBeNull();
  });

  it('counts a turn whose actions lie outside the page window, from the turn before it', async () => {
    await turn({ seq: 1, hoursAgo: 25 * 24 });
    await turn({ seq: 200, hoursAgo: 2 * 24 });
    await action({
      seq: 105,
      hoursAgo: 20 * 24,
      tool: 'Read',
      origin: 'script',
      ok: true,
    });

    const turns = await read(7);
    expect(
      turns.groups.find((g) => g.model === MODEL && g.group === 'script'),
    ).toMatchObject({ turns: 1, actions: 1 });
  });
});
