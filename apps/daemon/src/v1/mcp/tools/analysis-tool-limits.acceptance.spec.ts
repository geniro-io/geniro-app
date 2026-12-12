import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { HISTORY_RESULT_PREFACE } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AnalysisBroker } from '../../agents/services/analysis.broker';
import { ThreadReaderService } from '../../agents/services/thread-reader.service';
import type { ToolUsageRowWire } from '../../stats/stats.types';
import {
  type SystemAnalysisDb,
  systemAnalysisDb,
} from '../../system-analysis/__tests__/system-analysis-db';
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
  );

  it('names confidence as an integer from 1 to 5 and the hotspot count', () => {
    const described = describedAs(report);

    expect(docOf(described, 'confidence')).toContain('integer, 1–5');
    expect(docOf(described, 'hotspots')).toContain('at most 6 items');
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
        lessons: [{ ...LESSON, signalKind: 'bogus', title: 'a'.repeat(134) }],
      },
      CONTEXT,
    );

    const text = (result.content[0] as { text: string }).text;
    expect(result.isError).toBe(true);
    expect(text).toContain('signalKind');
    expect(text).toContain(
      'lessons[0]: title is 134 characters, 14 over the 120 limit',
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
      {} as never,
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
    const usage = digestToolUsage(
      {
        countingSince: null,
        liveSince: null,
        originsSince: null,
        rows: Array.from({ length: 155 }, (_, i) =>
          toolUsageRow(`tool_${i}`, 1_000 - i),
        ),
        neverCalled: [],
      },
      '2026-11-08T00:00:00.000Z',
    );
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
    const digest = foldSystemDigest({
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
