import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { recordSentStatements } from '../../../db/__tests__/sent-statements';
import { tempDir } from '../../agents/__tests__/temp-dir';
import { AgentFlagDao } from '../../agents/dao/agent-flag.dao';
import { GoalDao } from '../../agents/dao/goal.dao';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { LessonProposalDao } from '../../lessons/dao/lesson-proposal.dao';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { MetricLedgerDao } from '../../stats/dao/metric-ledger.dao';
import { UsageCounterDao } from '../../stats/dao/usage-counter.dao';
import { ToolCallEvent } from '../../stats/entity/tool-call-event.entity';
import { UsageEvent } from '../../stats/entity/usage-event.entity';
import { ScriptTurnsService } from '../../stats/services/script-turns.service';
import { ToolUsageService } from '../../stats/services/tool-usage.service';
import { UsageCounterService } from '../../stats/services/usage-counter.service';
import { UsageCounterBackfillService } from '../../stats/services/usage-counter-backfill.service';
import { UsageOriginRecountService } from '../../stats/services/usage-origin-recount.service';
import { UsageRegistryService } from '../../stats/services/usage-registry.service';
import { emptyDelta } from '../../stats/utils/usage-counter-delta';
import {
  type SystemAnalysisDb,
  systemAnalysisDb,
} from '../__tests__/system-analysis-db';
import { SYSTEM_DIGEST_PAYLOAD_CANDIDATES } from '../system-analysis.types';
import { SystemDigestService } from './system-digest.service';

const USER_THREADS = 30;

const PERIOD = {
  from: new Date('2026-11-01T00:00:00.000Z'),
  to: new Date('2026-11-08T00:00:00.000Z'),
  days: 7,
};
const AT = new Date('2026-11-05T10:00:00.000Z');
const LATER = new Date('2026-11-05T11:00:00.000Z');

function runRow(id: string, extra: Partial<Run> = {}): Run {
  return Object.assign(new Run(), {
    id,
    status: 'completed',
    title: id,
    updatedAt: AT,
    ...extra,
  });
}

function itemRow(runId: string, seq: number, extra: Partial<Item> = {}): Item {
  return Object.assign(new Item(), {
    runId,
    seq,
    kind: 'message',
    role: 'assistant',
    payload: JSON.stringify({ text: 'hi' }),
    createdAt: AT,
    updatedAt: AT,
    ...extra,
  });
}

function failedCallRow(
  runId: string,
  seq: number,
  tool: string,
  mcpServer: string | null,
): ToolCallEvent {
  return Object.assign(new ToolCallEvent(), {
    runId,
    seq,
    occurredAt: AT,
    tool,
    mcpServer,
    ok: false,
  });
}

describe('SystemDigestService.build (in-memory sqlite)', () => {
  let db: SystemAnalysisDb;
  let digests: SystemDigestService;
  let counterDao: UsageCounterDao;
  let registry: UsageRegistryService;

  async function open(dbName?: string): Promise<void> {
    db = await systemAnalysisDb(dbName);
    const em = db.em.fork();
    counterDao = new UsageCounterDao(db.em);
    registry = new UsageRegistryService(counterDao);
    const backfill = new UsageCounterBackfillService(
      db.em,
      counterDao,
      new RunDao(em),
    );
    digests = new SystemDigestService(
      db.em,
      new RunDao(em),
      new ItemDao(em),
      new GoalDao(em),
      new AgentFlagDao(em),
      new MetricLedgerDao(em),
      new LessonProposalDao(em),
      new ToolUsageService(
        db.em,
        counterDao,
        new UsageCounterService(counterDao),
        registry,
        backfill,
        new UsageOriginRecountService(
          db.em,
          counterDao,
          new RunDao(em),
          { all: () => new Map() } as unknown as AgentAdapterRegistry,
          backfill,
        ),
        new ProjectDao(db.em),
      ),
      new ScriptTurnsService(db.em, new MetricLedgerDao(em)),
    );
  }

  beforeEach(() => open());

  it('freezes aggregate instruction health even for an empty period', async () => {
    const { digest } = await digests.build(PERIOD, USER_THREADS);
    expect(digest.instructionHealth).toMatchObject({
      sampledRuns: 0,
      comparedScopes: 0,
      largestIncreases: [],
      lessons: { sampled: 0, truncated: false },
    });
  });
  it('freezes the usage counters into the digest, with the most called first and every never-called subject, and their line in the totals', async () => {
    await registry.registerGeniroTools(['note_thread', 'memory_read']);
    await counterDao.add([
      {
        subjectKind: 'tool',
        subject: 'memory_read',
        source: 'geniro',
        agentKind: 'claude',
        origin: 'direct',
        projectId: '',
        ...emptyDelta(),
        calls: 7,
        errors: 2,
        refused: 1,
      },
      {
        subjectKind: 'tool',
        subject: 'Bash',
        source: '',
        agentKind: 'claude',
        origin: 'subagent',
        projectId: '',
        ...emptyDelta(),
        calls: 3,
      },
    ]);

    const { digest } = await digests.build(PERIOD, USER_THREADS);

    expect(digest.toolUsage).toMatchObject({
      asOf: PERIOD.to.toISOString(),
      subjects: 2,
      calls: 10,
      leftOut: 0,
    });
    expect(
      digest.toolUsage?.rows.map((row) => [row.name, row.calls, row.subagent]),
    ).toEqual([
      ['memory_read', 7, 0],
      ['Bash', 3, 3],
    ]);
    expect(digest.toolUsage?.neverCalled.map((row) => row.name)).toContain(
      'note_thread',
    );
    expect(digest.totals.toolUsage).toEqual({
      subjects: 2,
      calls: 10,
      neverCalled: digest.toolUsage?.neverCalled.length,
    });
  });

  it("freezes the period's turns with and without scripts, read over the digest's own period", async () => {
    const fork = db.em.fork();
    fork.persist([
      Object.assign(new ToolCallEvent(), {
        runId: 'older-chat',
        seq: 1,
        occurredAt: new Date('2026-10-01T00:00:00.000Z'),
        tool: 'Read',
        mcpServer: null,
        ok: true,
      }),
      Object.assign(new ToolCallEvent(), {
        runId: 'script-chat',
        seq: 4,
        occurredAt: AT,
        tool: 'Bash',
        mcpServer: null,
        ok: true,
        origin: 'script',
      }),
      Object.assign(new UsageEvent(), {
        runId: 'script-chat',
        seq: 5,
        occurredAt: AT,
        agentKind: 'claude',
        model: 'claude-test',
        numTurns: 2,
      }),
      Object.assign(new UsageEvent(), {
        runId: 'script-chat',
        seq: 9,
        occurredAt: LATER,
        agentKind: 'claude',
        model: 'claude-test',
        numTurns: 3,
      }),
    ]);
    await fork.flush();

    const { digest } = await digests.build(PERIOD, USER_THREADS);

    expect(digest.scriptTurns).toMatchObject({
      days: 7,
      to: PERIOD.to.toISOString(),
      coveredFrom: null,
    });
    expect(
      digest.scriptTurns?.groups.map((group) => [
        group.group,
        group.turns,
        group.actions,
      ]),
    ).toEqual([
      ['none', 1, 0],
      ['script', 1, 1],
    ]);
  });

  afterEach(async () => {
    await db.close();
  });

  it('ranks the chat with two work flags, an earlier system analysis with one and the reflection with a dropped lesson, and leaves out a clean thread and a deleted thread’s flag from the threads', async () => {
    await db.seedRun('busy-chat', { updatedAt: AT });
    await db.seedItem('busy-chat', 0, AT);
    await db.seedFlag('busy-chat', 'work', AT, { handle: 'F-b1' });
    await db.seedFlag('busy-chat', 'work', AT, { handle: 'F-b2' });

    await db.seedRun('lesson-run', {
      analysisPurpose: 'lessons',
      updatedAt: new Date('2026-11-05T11:00:00.000Z'),
    });
    await db.seedItem('lesson-run', 0, AT);
    await db.seedDroppedLesson('lesson-run', 0);

    await db.seedRun('clean-chat', { updatedAt: AT });
    await db.seedItem('clean-chat', 0, AT);

    await db.seedRun('system-run', {
      analysisPurpose: 'system',
      updatedAt: AT,
    });
    await db.seedItem('system-run', 0, AT);
    await db.seedFlag('system-run', 'work', AT, { handle: 'F-sys' });

    await db.seedFlag('gone-run', 'work', AT, { handle: 'F-gone' });

    const { digest, runs } = await digests.build(PERIOD, USER_THREADS);

    expect(digest.threads.map((thread) => thread.runId)).toEqual([
      'busy-chat',
      'system-run',
      'lesson-run',
    ]);
    expect(digest.threads[1]?.kind).toBe('system_analysis');
    expect(digest.threads[2]?.signals.analysisRefusals).toBe(1);
    expect(digest.totals).toEqual({
      threadsInPeriod: 4,
      threadsWithSignals: 3,
      flags: 4,
      failedToolCalls: 0,
      failedToolCallsByKind: { geniro: 0, otherMcp: 0, shell: 0 },
      geniroToolErrorGroups: 0,
      systemThreads: 2,
      toolUsage: { subjects: 0, calls: 0, neverCalled: 0 },
    });
    expect(digest.flags.map((flag) => flag.handle)).toEqual([
      'F-b1',
      'F-b2',
      'F-sys',
    ]);
    expect(digest.goneFlags.map((flag) => flag.handle)).toEqual(['F-gone']);
    expect(runs.map((run) => run.runId)).toEqual([
      'busy-chat',
      'system-run',
      'lesson-run',
    ]);
    expect(runs.map((run) => run.snapshotSeq)).toEqual(
      digest.threads.map((thread) => thread.snapshotSeq),
    );
  });

  it("reads the error text of geniro's own failed calls off their result rows and only counts the rest", async () => {
    await db.seedRun('tools-chat', { updatedAt: AT });
    await db.seedItem('tools-chat', 0, AT);
    for (const [seq, code] of [
      [11, 1],
      [12, 137],
    ] as const) {
      await db.seedItem('tools-chat', seq, AT, {
        kind: 'tool_result',
        role: 'tool',
        payload: JSON.stringify({
          result: `INVALID_ARGS: already ended: exit code ${code}`,
          isError: true,
        }),
      });
      await db.seedToolCall('tools-chat', AT, 'stop_monitor', 'geniro', seq);
    }
    await db.seedItem('tools-chat', 13, AT, {
      kind: 'tool_result',
      role: 'tool',
      payload: JSON.stringify({ result: 'Exit code 2', isError: true }),
    });
    await db.seedToolCall('tools-chat', AT, 'Bash', null, 13);
    await db.seedToolCall('tools-chat', AT, 'search', 'docs', 14);

    await db.seedRun('shell-chat', { updatedAt: AT });
    await db.seedItem('shell-chat', 0, AT);
    await db.seedToolCall('shell-chat', AT, 'Bash', null, 1);
    await db.seedToolCall('shell-chat', AT, 'Read', null, 2);

    const { digest } = await digests.build(PERIOD, USER_THREADS);

    expect(digest.threads.map((thread) => thread.runId)).toEqual([
      'tools-chat',
    ]);
    expect(digest.threads[0]?.signals.failedToolCallsByKind).toEqual({
      geniro: 2,
      otherMcp: 1,
      shell: 1,
    });
    expect(digest.threads[0]?.score).toBe(3);
    expect(digest.totals.failedToolCallsByKind).toEqual({
      geniro: 2,
      otherMcp: 1,
      shell: 3,
    });
    expect(digest.geniroToolErrors).toEqual([
      {
        tool: 'stop_monitor',
        signature: 'INVALID_ARGS: already ended: exit code #',
        count: 2,
        threads: 1,
        readable: true,
        example: { runId: 'tools-chat', seq: 11 },
        error: 'INVALID_ARGS: already ended: exit code 1',
      },
    ]);
  });

  it('counts a refusal inside a script once as an incident from the rows the ledger and the transcript hold, and keeps the script’s own error apart', async () => {
    const refusal = 'a pointer needs `subject`: what it is about';
    const resultRow = (id: string, result: string, extra: object = {}) =>
      JSON.stringify({ id, result, isError: true, ...extra });
    const executeAnswer = (kind: string, message: string) =>
      JSON.stringify({ logs: [], calls: 1, error: { kind, message } });
    await db.seedRun('c0cdd2ef', { updatedAt: AT });
    await db.seedItem('c0cdd2ef', 9537, AT, {
      kind: 'tool_result',
      role: 'tool',
      payload: resultRow('toolu_a#1', refusal, { parentCallId: 'toolu_a' }),
    });
    await db.seedItem('c0cdd2ef', 9538, AT, {
      kind: 'tool_result',
      role: 'tool',
      payload: resultRow('toolu_a', executeAnswer('tool', refusal)),
    });
    await db.seedToolCall('c0cdd2ef', AT, 'pointer', 'geniro', 9537);
    await db.seedToolCall('c0cdd2ef', AT, 'execute', 'geniro', 9538);
    await db.seedRun('6e0eaeae', { updatedAt: AT });
    await db.seedItem('6e0eaeae', 1685, AT, {
      kind: 'tool_result',
      role: 'tool',
      payload: resultRow(
        'toolu_b',
        executeAnswer('calls', 'the script made more than 200 calls'),
      ),
    });
    await db.seedToolCall('6e0eaeae', AT, 'execute', 'geniro', 1685);

    const { digest } = await digests.build(PERIOD, USER_THREADS);

    expect(digest.totals.failedToolCalls).toBe(3);
    expect(digest.geniroIncidents).toEqual({
      rawFailedCalls: 3,
      incidents: 2,
      groups: 2,
      rows: [
        {
          rootTool: 'pointer',
          errorCode: null,
          signature: 'a pointer needs <q>: what it is about',
          incidents: 1,
          calls: 2,
          threads: 1,
          readable: true,
          example: { runId: 'c0cdd2ef', seq: 9537 },
          wrapperSeq: 9538,
          error: refusal,
        },
        {
          rootTool: 'execute',
          errorCode: 'calls',
          signature: 'the script made more than # calls',
          incidents: 1,
          calls: 1,
          threads: 1,
          readable: true,
          example: { runId: '6e0eaeae', seq: 1685 },
          wrapperSeq: null,
          error: 'the script made more than 200 calls',
        },
      ],
    });
    expect(
      digest.geniroToolErrors?.map((error) => [error.tool, error.count]),
    ).toEqual([
      ['execute', 1],
      ['execute', 1],
      ['pointer', 1],
    ]);
  });

  it("pins geniro's own threads beside the 30 user threads, though every user thread has more failed calls than the cap", async () => {
    const rows: object[] = [];
    for (let index = 0; index <= USER_THREADS; index++) {
      const runId = `user-${index}`;
      rows.push(runRow(runId), itemRow(runId, 0));
      for (let call = 0; call < 10; call++) {
        rows.push(failedCallRow(runId, call, 'search', 'docs'));
      }
    }
    rows.push(
      runRow('lessons-run', { analysisPurpose: 'lessons' }),
      itemRow('lessons-run', 0),
      failedCallRow('lessons-run', 0, 'propose_lessons', 'geniro'),
      failedCallRow('lessons-run', 1, 'propose_lessons', 'geniro'),
      runRow('analysis-run', { analysisSourceRunId: 'user-0' }),
      itemRow('analysis-run', 0),
      failedCallRow('analysis-run', 0, 'report_recommendations', 'geniro'),
      failedCallRow('analysis-run', 1, 'report_recommendations', 'geniro'),
    );
    await db.persistAll(rows);

    const { digest, runs } = await digests.build(PERIOD, USER_THREADS);

    const kindOf = (runId: string) =>
      digest.threads.find((thread) => thread.runId === runId)?.kind;
    expect(kindOf('lessons-run')).toBe('lessons');
    expect(kindOf('analysis-run')).toBe('thread_analysis');
    expect(
      digest.threads.filter((thread) => thread.runId.startsWith('user-')),
    ).toHaveLength(USER_THREADS);
    expect(digest.totals.systemThreads).toBe(2);
    expect(runs.map((run) => run.runId)).toEqual(
      expect.arrayContaining(['lessons-run', 'analysis-run']),
    );
  });

  it('reads the transcript of a system thread though 200 user threads rank above it in the ledgers', async () => {
    const rows: object[] = [];
    for (let index = 0; index < SYSTEM_DIGEST_PAYLOAD_CANDIDATES; index++) {
      const runId = `user-${index}`;
      rows.push(
        runRow(runId, { updatedAt: LATER }),
        itemRow(runId, 0),
        failedCallRow(runId, 0, 'Bash', null),
        failedCallRow(runId, 1, 'Bash', null),
      );
    }
    rows.push(
      runRow('lessons-run', { analysisPurpose: 'lessons' }),
      itemRow('lessons-run', 0, { kind: 'turn_complete', payload: '{}' }),
      itemRow('lessons-run', 1, {
        role: 'user',
        payload: JSON.stringify({ text: 'no, that is wrong' }),
      }),
    );
    await db.persistAll(rows);
    await db.seedDroppedLesson('lessons-run', 1);

    const { digest } = await digests.build(PERIOD, USER_THREADS);

    expect(
      digest.threads.find((thread) => thread.runId === 'lessons-run')?.signals
        .corrections,
    ).toBe(1);
  });

  it('counts no correction in a command center thread, whose user messages are new requests, and still counts its refused approvals', async () => {
    const request = 'Создай карточку, но не запускай её';
    for (const [runId, commandCenter] of [
      ['command-center', true],
      ['plain-chat', null],
    ] as const) {
      await db.seedRun(runId, { commandCenter, updatedAt: AT });
      await db.seedItem(runId, 0, AT, {
        kind: 'turn_complete',
        role: null,
        payload: '{}',
      });
      await db.seedItem(runId, 1, AT, {
        kind: 'message',
        role: 'user',
        payload: JSON.stringify({ text: request }),
      });
      await db.seedItem(runId, 2, AT, {
        kind: 'approval_verdict',
        role: null,
        payload: JSON.stringify({ allow: false }),
      });
    }

    const { digest } = await digests.build(PERIOD, USER_THREADS);

    const signalsOf = (runId: string) =>
      digest.threads.find((thread) => thread.runId === runId)?.signals;
    expect(signalsOf('plain-chat')).toMatchObject({
      corrections: 1,
      refusedApprovals: 1,
    });
    expect(signalsOf('command-center')).toMatchObject({
      corrections: 0,
      refusedApprovals: 1,
    });
  });

  it('counts push-back and declined approvals without reading a tool row or an agent message', async () => {
    await db.seedRun('busy', { updatedAt: AT });
    await db.seedFlag('busy', 'work', AT);
    const rows: Partial<Item>[] = [
      { kind: 'turn_complete', role: null, payload: '{}' },
      {
        kind: 'tool_call',
        payload: JSON.stringify({ id: 't1', name: 'Bash' }),
      },
      {
        kind: 'tool_result',
        role: null,
        payload: JSON.stringify({ id: 't1', isError: true, result: 'boom' }),
      },
      { role: 'assistant', payload: JSON.stringify({ text: 'Done.' }) },
      { role: 'user', payload: JSON.stringify({ text: 'no, that is wrong' }) },
      {
        kind: 'approval_verdict',
        role: null,
        payload: JSON.stringify({ allow: false }),
      },
    ];
    for (const [seq, extra] of rows.entries()) {
      await db.seedItem('busy', seq, AT, extra);
    }
    const { sent, stop } = await recordSentStatements(db.orm);

    const { digest } = await digests.build(PERIOD, USER_THREADS);
    stop();

    expect(
      digest.threads.find((thread) => thread.runId === 'busy')?.signals,
    ).toMatchObject({ corrections: 1, refusedApprovals: 1 });
    const itemReads = sent.filter((statement) =>
      /from [`"]items[`"]/.test(statement.sql),
    );
    expect(itemReads.length).toBeGreaterThan(0);
    expect(
      itemReads.filter((statement) =>
        statement.params.some(
          (param) => param === 'tool_call' || param === 'tool_result',
        ),
      ),
    ).toEqual([]);
    expect(
      itemReads.filter(
        (statement) =>
          statement.params.includes('message') &&
          !statement.params.includes('user'),
      ),
    ).toEqual([]);
  });

  it("reads a period's threads without one transcript statement on the daemon's own connection", async () => {
    await db.close();
    await open(join(tempDir('system-digest-'), 'geniro.db'));
    for (const runId of ['r1', 'r2', 'r3']) {
      await db.seedRun(runId, { updatedAt: AT });
      const rows: Partial<Item>[] = [
        { kind: 'turn_complete', role: null, payload: '{}' },
        {
          role: 'user',
          payload: JSON.stringify({ text: 'no, that is wrong' }),
        },
        {
          kind: 'approval_verdict',
          role: null,
          payload: JSON.stringify({ allow: false }),
        },
        {
          kind: 'tool_result',
          role: null,
          payload: JSON.stringify({ id: 't1', isError: true, result: runId }),
        },
      ];
      for (const [seq, extra] of rows.entries()) {
        await db.seedItem(runId, seq, AT, extra);
      }
      await db.seedToolCall(runId, AT, 'call_agent', 'geniro', 3);
    }
    const { sent, stop } = await recordSentStatements(db.orm);

    const gathered = await digests.gather(PERIOD);
    stop();

    expect(
      gathered.candidates.map(({ runId, corrections, refusedApprovals }) => ({
        runId,
        corrections,
        refusedApprovals,
      })),
    ).toEqual(
      ['r1', 'r2', 'r3'].map((runId) => ({
        runId,
        corrections: 1,
        refusedApprovals: 1,
      })),
    );
    expect(
      gathered.candidates.map(({ failedTools }) => failedTools[0]?.error),
    ).toEqual(['r1', 'r2', 'r3']);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter(({ sql }) => /[`"]items[`"]/.test(sql))).toEqual([]);
  });
});
