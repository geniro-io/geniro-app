import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  HISTORY_RESULT_PREFACE,
  RecommendationsReportSchema,
} from '../../agents/chat.types';
import { AgentFlagDao } from '../../agents/dao/agent-flag.dao';
import { GoalDao } from '../../agents/dao/goal.dao';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AnalysisBroker } from '../../agents/services/analysis.broker';
import { AnalysisReportsService } from '../../agents/services/analysis-reports.service';
import { ThreadReaderService } from '../../agents/services/thread-reader.service';
import { LessonProposalDao } from '../../lessons/dao/lesson-proposal.dao';
import { MetricLedgerDao } from '../../stats/dao/metric-ledger.dao';
import { ScriptTurnsService } from '../../stats/services/script-turns.service';
import type { ToolUsageService } from '../../stats/services/tool-usage.service';
import type {
  ToolUsageListWire,
  ToolUsageRowWire,
} from '../../stats/stats.types';
import {
  type SystemAnalysisDb,
  systemAnalysisDb,
} from '../../system-analysis/__tests__/system-analysis-db';
import { SystemDigestService } from '../../system-analysis/services/system-digest.service';
import {
  type DigestCandidate,
  digestToolUsage,
  foldSystemDigest,
} from '../../system-analysis/utils/system-digest.fold';
import { describeFunction } from '../code-mode/api-catalog';
import type { McpCallContext, McpTool } from '../mcp.types';
import { ProposeLessonsTool } from './propose-lessons/propose-lessons.tool';
import { ReadAnalyzedThreadTool } from './read-analyzed-thread/read-analyzed-thread.tool';
import { ReportRecommendationsTool } from './report-recommendations/report-recommendations.tool';

const CONTEXT = {
  runId: 'analysis',
  memberId: 'agent',
  conversationId: null,
  caller: 'agent',
  requestId: 1,
} as McpCallContext;

function describedAs(tool: McpTool): string {
  const listing = tool.list(CONTEXT)[0]!;
  return describeFunction(listing.name, { tool, listing });
}

/** The doc comment right above a key's line in a described TypeScript type. */
function docOf(described: string, key: string): string {
  const lines = described.split('\n');
  const at = lines.findIndex((line) =>
    new RegExp(`^\\s*${key}\\??:`).test(line),
  );
  const doc: string[] = [];
  for (let index = at - 1; index >= 0; index -= 1) {
    const line = lines[index]!.trim();
    if (!line.startsWith('/**') && !line.startsWith('*')) {
      break;
    }
    doc.unshift(line);
  }
  return doc.join(' ');
}

function lessonsTool(file = vi.fn()) {
  return new ProposeLessonsTool(
    {
      isReflection: () => true,
      turnOf: () =>
        Promise.resolve({
          analysisRunId: 'analysis',
          sourceRunId: 'source',
          snapshotSeq: 9,
          sourceWorking: false,
          purpose: 'lessons',
        }),
    } as unknown as AnalysisBroker,
    { file },
  );
}

const LESSON = {
  title: "WHEN a check fails → DON'T retry it unchanged",
  rule: 'Rerun a failing check only after changing what it exercises.',
  why: 'The same failing check was retried three times with no change.',
  signalKind: 'error_then_success',
  evidence: { seq: 6, quote: 'use pnpm not npm' },
  target: { kind: 'memory', scope: 'project', type: 'feedback' },
  dedup: { verdict: 'new', handle: null },
};

describe('a schema limit is shown before a call is sent', () => {
  const report = new ReportRecommendationsTool(
    { canReview: () => true } as unknown as AnalysisBroker,
    { enabled: false },
    {} as never,
    { agentsMayWrite: false },
    {} as never,
  );

  it('names confidence as an integer from 1 to 5 and the hotspot count', () => {
    const described = describedAs(report);

    expect(docOf(described, 'confidence')).toContain('integer, 1–5');
    expect(docOf(described, 'confidence')).toContain(
      '1 (a guess) to 5 (certain)',
    );
    expect(docOf(described, 'hotspots')).toContain('at most 6 items');
  });

  it('answers a fractional confidence with the scale it takes', () => {
    const parsed = RecommendationsReportSchema.safeParse({
      items: [{ impact: { confidence: 0.8 } }],
    });
    const problem = parsed.error?.issues.find(
      (issue) => issue.path.join('.') === 'items.0.impact.confidence',
    );

    expect(problem?.message).toContain('integer 1..5, not a percentage');
    expect(problem?.message).toContain('1 (a guess) to 5 (certain)');
  });

  it('spells out the signal kinds a lesson accepts', () => {
    const described = describedAs(lessonsTool());

    expect(described).toContain(
      'signalKind: "user_correction" | "approval_refused" | "error_then_success" | "outcome_failed" | "stage_reopened" | "review_finding" | "goal_unmet" | "pitfall_note";',
    );
  });
});

describe('propose_lessons answers every fixable field at once', () => {
  it('names a long title with its length and limit beside a bad signalKind, filing nothing', async () => {
    const file = vi.fn();

    const result = await lessonsTool(file).call(
      'propose_lessons',
      {
        lessons: [{ ...LESSON, signalKind: 'bogus', title: 'a'.repeat(174) }],
      },
      CONTEXT,
    );

    const text = (result.content[0] as { text: string }).text;
    expect(result.isError).toBe(true);
    expect(text).toContain('signalKind');
    expect(text).toContain(
      'lessons[0]: title is 174 characters, 14 over the 160 limit',
    );
    expect(file).not.toHaveBeenCalled();
  });

  it('gives an example in its description that the tool accepts', async () => {
    const file = vi.fn().mockResolvedValue({ status: 'recorded', count: 1 });
    const tool = lessonsTool(file);
    const example = /^Example: (\{.*\})$/m.exec(
      tool.list(CONTEXT)[0]!.description,
    );

    const result = await tool.call(
      'propose_lessons',
      JSON.parse(example![1]!) as Record<string, unknown>,
      CONTEXT,
    );

    expect(result.isError).toBe(false);
    expect(file).toHaveBeenCalledTimes(1);
  });
});

function toolUsageRow(subject: string, calls: number): ToolUsageRowWire {
  return {
    subjectKind: 'tool',
    subject,
    source: 'geniro',
    calls,
    subagentCalls: 0,
    scriptCalls: 0,
    cliScriptCalls: 0,
    agents: [],
    errors: 0,
    refused: 0,
    avgDurationMs: null,
    avgResultChars: null,
    firstAt: null,
    lastAt: null,
    firstKnownAt: null,
    offeredSessions: null,
    removalEligible: false,
  };
}

function usageList(tools: number): ToolUsageListWire {
  return {
    countingSince: null,
    liveSince: null,
    originsSince: null,
    rows: Array.from({ length: tools }, (_, i) =>
      toolUsageRow(`tool_${i}`, 1_000 - i),
    ),
    neverCalled: [],
  };
}

function candidate(runId: string): DigestCandidate {
  return {
    runId,
    title: runId,
    kind: 'chat',
    teamSlug: null,
    projectId: null,
    archived: false,
    lastActivityAt: new Date('2026-11-05T10:00:00.000Z'),
    snapshotSeq: 0,
    failedTools: [],
    outcome: null,
    unmetGoals: 0,
    refusedApprovals: 0,
    corrections: 0,
    analysisRefusals: 0,
  };
}

describe('read_analyzed_thread', () => {
  let db: SystemAnalysisDb;
  let reader: ThreadReaderService;

  beforeAll(async () => {
    db = await systemAnalysisDb();
    const em = db.em.fork();
    reader = new ThreadReaderService(
      db.em,
      new RunDao(em),
      new ItemDao(em),
      {} as never,
      { shortestToolCallDeadlineMs: () => 60_000 } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  });

  afterAll(async () => {
    await db.close();
  });

  function toolFor(turn: object) {
    const analysis = new AnalysisBroker();
    analysis.register('analysis', 'agent', {
      turn: {
        analysisRunId: 'analysis',
        sourceRunId: 'thread',
        snapshotSeq: 69,
        sourceWorking: false,
        ...turn,
      },
      report: () => Promise.reject(new Error('unused')),
      mark: () => Promise.reject(new Error('unused')),
    });
    return new ReadAnalyzedThreadTool(
      analysis,
      reader,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  }

  async function read(
    tool: ReadAnalyzedThreadTool,
    args: Record<string, unknown>,
  ): Promise<Record<string, any>> {
    const result = await tool.call('read_analyzed_thread', args, CONTEXT);
    const text = (result.content[0] as { text: string }).text;
    expect(text.startsWith(HISTORY_RESULT_PREFACE)).toBe(true);
    return JSON.parse(text.slice(text.indexOf('{'))) as Record<string, any>;
  }

  it('cuts an items page at limit and misses no row across pages', async () => {
    await db.seedRun('thread');
    for (let seq = 0; seq < 70; seq += 1) {
      await db.seedItem(
        'thread',
        seq,
        new Date(Date.UTC(2026, 10, 5, 10, seq)),
      );
    }
    const tool = toolFor({});

    for (const limit of [1, 60, 100]) {
      const seen: number[] = [];
      let afterSeq: number | undefined;
      for (let pages = 0; pages < 100; pages += 1) {
        const page = await read(tool, {
          view: 'items',
          limit,
          ...(afterSeq === undefined ? {} : { afterSeq }),
        });
        const seqs = (page.items as { seq: number }[]).map((row) => row.seq);
        expect(seqs.length).toBeLessThanOrEqual(limit);
        seen.push(...seqs);
        if (page.next === null) {
          break;
        }
        afterSeq = (page.next as { afterSeq: number }).afterSeq;
      }
      expect(seen).toEqual([...Array(70).keys()]);
    }
  });

  it('lists every tool past the digest page by section, down to leftOut 0, and every flag of the period', async () => {
    const usage = digestToolUsage(usageList(155), '2026-11-08T00:00:00.000Z');
    const candidates = Array.from({ length: 41 }, (_, i) =>
      candidate(`run-${String(i).padStart(2, '0')}`),
    );
    const flags = [...candidates.map((c) => c.runId), 'gone'].map(
      (runId, i) => ({
        handle: `F-${i}`,
        runId,
        seq: 0,
        occurredAt: '2026-11-05T10:00:00.000Z',
        memberId: null,
        callId: null,
        agentKind: null,
        model: null,
        teamSlug: null,
        projectId: null,
        runKind: 'chat' as const,
        runTitle: null,
        cost: 'work' as const,
        category: 'geniro_tool' as const,
        minutesLost: null,
        summary: 'x',
        detail: null,
        automatic: false,
      }),
    );
    const digest = await foldSystemDigest({
      period: {
        from: '2026-11-01T00:00:00.000Z',
        to: '2026-11-08T00:00:00.000Z',
        days: 7,
      },
      candidates,
      flags,
      goneRunIds: new Set(['gone']),
      maxThreads: 30,
    });
    digest.toolUsage = usage;
    await db.seedRun('analysis', { analysisDigest: JSON.stringify(digest) });
    const tool = toolFor({
      purpose: 'system',
      system: {
        runs: digest.threads.map((thread) => ({
          runId: thread.runId,
          snapshotSeq: 0,
          working: false,
        })),
      },
    });

    let text = '';
    let page = await read(tool, { view: 'digest' });
    while (typeof page.text === 'string') {
      text += page.text;
      if (page.next === null) {
        break;
      }
      const { offset } = page.next as { offset: number };
      page = await read(tool, { view: 'digest', offset });
    }
    const answer = text === '' ? page : (JSON.parse(text) as typeof page);

    expect(answer.toolUsage.rows).toHaveLength(150);
    expect(answer.toolUsage.leftOut).toBe(5);
    const listed = answer.flags as { handle: string; readable: boolean }[];
    expect(listed.filter((flag) => !flag.readable).length).toBeGreaterThan(0);
    expect(
      new Set(
        [...listed, ...(answer.goneFlags as { handle: string }[])].map(
          (flag) => flag.handle,
        ),
      ).size + (answer.excludedFlags ?? 0),
    ).toBe(answer.totals.flags);

    const rest = await read(tool, { view: 'digest', section: 'toolUsage' });
    expect((rest.records as { name: string }[]).map((row) => row.name)).toEqual(
      ['tool_150', 'tool_151', 'tool_152', 'tool_153', 'tool_154'],
    );
    expect(rest.leftOut).toBe(0);
    expect(rest.next).toBeNull();
  });
});

describe('report_recommendations', () => {
  let db: SystemAnalysisDb;

  beforeAll(async () => {
    db = await systemAnalysisDb();
  });

  afterAll(async () => {
    await db.close();
  });

  it('takes a tool past the 150th row of the digest the analysis froze, and refuses an invented one', async () => {
    const at = new Date('2026-11-05T10:00:00.000Z');
    await db.seedRun('thread', { updatedAt: at });
    await db.seedItem('thread', 4, at);
    await db.seedFlag('thread', 'work', at);
    const em = db.em.fork();
    const { digest, runs } = await new SystemDigestService(
      db.em,
      new RunDao(em),
      new ItemDao(em),
      new GoalDao(em),
      new AgentFlagDao(em),
      new MetricLedgerDao(em),
      new LessonProposalDao(em),
      {
        list: () => Promise.resolve(usageList(155)),
      } as unknown as ToolUsageService,
      new ScriptTurnsService(db.em, new MetricLedgerDao(em)),
    ).build(
      {
        from: new Date('2026-11-01T00:00:00.000Z'),
        to: new Date('2026-11-08T00:00:00.000Z'),
        days: 7,
      },
      30,
    );
    await db.seedRun('analysis', { analysisDigest: JSON.stringify(digest) });
    const written: Record<string, any>[] = [];
    const reports = new AnalysisReportsService(
      db.em,
      new RunDao(em),
      new ItemDao(em),
      {} as never,
      { enabled: true } as never,
      {} as never,
      {} as never,
    );
    const analysis = new AnalysisBroker();
    analysis.register(
      'analysis',
      'agent',
      reports.sinkFor(
        {
          analysisRunId: 'analysis',
          sourceRunId: 'thread',
          snapshotSeq: 4,
          sourceWorking: false,
          purpose: 'system',
          system: { runs },
        },
        (_kind, payload) => {
          written.push(payload);
          return Promise.resolve({ seq: 1 } as never);
        },
      ),
    );
    const tool = new ReportRecommendationsTool(
      analysis,
      { enabled: true },
      {} as never,
      { agentsMayWrite: false },
      {} as never,
    );
    const report = async (subject: string) => {
      const result = await tool.call(
        'report_recommendations',
        {
          hotspots: [],
          items: [
            {
              id: 'G-1',
              target: 'geniro',
              territory: 'process',
              kind: 'ADD',
              location: 'apps/daemon/src/v1/mcp',
              title: 'Say when the tool applies',
              change: 'Name the case the tool is for in its description',
              evidence: [{ runId: 'thread', seq: 4, quote: 'hi' }],
              rootCause: 'The description names no case',
              impact: {
                minutesSaved: 5,
                costSavedUsd: 0.1,
                basis: 'the cited turn',
                confidence: 3,
                outcome: 'fewer wrong calls',
              },
              risk: { level: 'low', note: 'none' },
              tool: {
                subjectKind: 'tool',
                subject,
                source: 'geniro',
                verdict: 'improve',
              },
            },
          ],
        },
        CONTEXT,
      );
      return {
        isError: result.isError,
        text: (result.content[0] as { text: string }).text,
      };
    };

    const invented = await report('tool_999');
    expect(invented.isError).toBe(true);
    expect(invented.text).toContain('UNKNOWN_TOOL_SUBJECT');
    expect(written).toEqual([]);

    const listed = await report('tool_152');
    expect(listed.isError, listed.text).toBe(false);
    expect(written[0]?.items[0].tool.figures).toMatchObject({
      name: 'tool_152',
      calls: 848,
    });
  });
});
