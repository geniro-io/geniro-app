import type {
  AgentFlagRunKind,
  AgentFlagWire,
  DigestToolUsage,
  ToolUsageFigures,
} from '../../agents/chat.types';
import {
  eventLoopSlicer,
  mapInSlices,
} from '../../agents/utils/event-loop-slices';
import { groupFailures } from '../../agents/utils/failure-groups';
import {
  groupIncidents,
  type IncidentCall,
  type ScriptFailure,
} from '../../agents/utils/failure-incidents';
import { HOST_MCP_SERVER_NAME } from '../../agents/utils/host-question';
import type {
  ToolUsageListWire,
  ToolUsageRowWire,
} from '../../stats/stats.types';
import {
  type DigestSignals,
  type DigestThread,
  type DigestToolError,
  type FailedToolCallsByKind,
  type PeriodToolError,
  SYSTEM_DIGEST_GONE_FLAGS,
  SYSTEM_DIGEST_SYSTEM_THREADS,
  SYSTEM_DIGEST_TOOL_ERROR_CHARS,
  SYSTEM_DIGEST_TOOL_ERRORS,
  SYSTEM_DIGEST_TOOL_ERRORS_PER_THREAD,
  SYSTEM_DIGEST_TOOLS_PER_THREAD,
  SYSTEM_DIGEST_WEIGHTS,
  type SystemDigest,
  type SystemPeriod,
} from '../system-analysis.types';

/** One brief row as the digest freezes it. */
function usageFiguresOf(row: ToolUsageRowWire): ToolUsageFigures {
  return {
    kind: row.subjectKind,
    name: row.subject,
    source: row.source,
    calls: row.calls,
    subagent: row.subagentCalls,
    script: row.scriptCalls,
    cliScript: row.cliScriptCalls,
    errors: row.errors,
    refused: row.refused,
    avgMs: row.avgDurationMs,
    avgChars: row.avgResultChars,
    firstAt: row.firstAt,
    lastAt: row.lastAt,
    knownSince: row.firstKnownAt,
    offered: row.offeredSessions,
    removable: row.removalEligible,
  };
}

/**
 * The usage counters a system analysis freezes: every subject with a call, the
 * most called first, and every subject this build has that was never used.
 */
export function digestToolUsage(
  list: ToolUsageListWire,
  asOf: string,
): DigestToolUsage {
  return {
    asOf,
    countingSince: list.countingSince,
    liveSince: list.liveSince,
    originsSince: list.originsSince,
    subjects: list.rows.length,
    calls: list.rows.reduce((sum, row) => sum + row.calls, 0),
    leftOut: 0,
    rows: list.rows.map(usageFiguresOf),
    neverCalled: list.neverCalled.map(usageFiguresOf),
  };
}

/** One failed call as the digest counts it. */
export interface DigestFailedCall {
  /** Its result row. */
  seq: number;
  tool: string;
  mcpServer: string | null;
  /** What it answered; read only for geniro's own tools. */
  error: string | null;
  /** The call's id as its result row names it; read only for geniro's own tools. */
  callId?: string | null;
  /** The `execute` call a script made it in. */
  parentCallId?: string | null;
  /** What an `execute` answer ended in; null for any other call. */
  scriptFailure?: ScriptFailure | null;
}

/** One thread active in the period, with everything the score reads. */
export interface DigestCandidate {
  runId: string;
  title: string | null;
  kind: AgentFlagRunKind;
  teamSlug: string | null;
  projectId: string | null;
  archived: boolean;
  lastActivityAt: Date;
  snapshotSeq: number;
  /** One entry per failed call in the period. */
  failedTools: readonly DigestFailedCall[];
  outcome: 'failed' | 'partial' | null;
  unmetGoals: number;
  refusedApprovals: number;
  corrections: number;
  analysisRefusals: number;
}

/** A score's signals, with the failed tool calls split by where the tool came from. */
export type DigestScoreSignals = DigestSignals & {
  failedToolCallsByKind: FailedToolCallsByKind;
};

/** geniro's own threads: what a system analysis reads that no other analysis can. */
const SYSTEM_KINDS: ReadonlySet<AgentFlagRunKind> = new Set([
  'thread_analysis',
  'team_analysis',
  'lessons',
  'lessons_check',
  'system_analysis',
]);

/** What a failed geniro call is signed by when its error text could not be read. */
const NO_ERROR_TEXT = '(no error text)';

/** Shell and file tool failures are mostly ordinary command exits, so only MCP failures are weighed. */
export function digestScore(signals: DigestScoreSignals): number {
  const w = SYSTEM_DIGEST_WEIGHTS;
  const byKind = signals.failedToolCallsByKind;
  return (
    w.workFlag * signals.workFlags +
    w.disagreementFlag * signals.disagreementFlags +
    w.failedOutcome * (signals.outcome === null ? 0 : 1) +
    w.unmetGoal * signals.unmetGoals +
    w.refusal *
      (signals.refusedApprovals +
        signals.corrections +
        signals.analysisRefusals) +
    Math.min(byKind.geniro + byKind.otherMcp, w.failedToolCallsCap)
  );
}

export function failedToolCallsByKind(
  calls: readonly Pick<DigestFailedCall, 'mcpServer'>[],
): FailedToolCallsByKind {
  const byKind = { geniro: 0, otherMcp: 0, shell: 0 };
  for (const call of calls) {
    if (call.mcpServer === null) {
      byKind.shell += 1;
    } else if (call.mcpServer === HOST_MCP_SERVER_NAME) {
      byKind.geniro += 1;
    } else {
      byKind.otherMcp += 1;
    }
  }
  return byKind;
}

/**
 * Keeps the items of a ranked list in order, each group only while it holds
 * fewer than its cap: geniro's own threads and the user's are capped apart, so
 * a full group never takes the other's place.
 */
export function withSystemSlots<T>(
  ranked: readonly T[],
  kindOf: (item: T) => AgentFlagRunKind,
  caps: { user: number; system: number },
): T[] {
  const taken = { user: 0, system: 0 };
  return ranked.filter((item) => {
    const group = SYSTEM_KINDS.has(kindOf(item)) ? 'system' : 'user';
    if (taken[group] >= caps[group]) {
      return false;
    }
    taken[group] += 1;
    return true;
  });
}

function failedToolsOf(
  calls: DigestCandidate['failedTools'],
): DigestThread['failedTools'] {
  const counts = new Map<
    string,
    { tool: string; mcpServer: string | null; failures: number }
  >();
  for (const call of calls) {
    const key = `${call.mcpServer ?? ''}\u0000${call.tool}`;
    const entry = counts.get(key) ?? {
      tool: call.tool,
      mcpServer: call.mcpServer,
      failures: 0,
    };
    entry.failures += 1;
    counts.set(key, entry);
  }
  return [...counts.values()]
    .sort(
      (a, b) =>
        b.failures - a.failures ||
        a.tool.localeCompare(b.tool) ||
        (a.mcpServer ?? '').localeCompare(b.mcpServer ?? ''),
    )
    .slice(0, SYSTEM_DIGEST_TOOLS_PER_THREAD);
}

/** An `execute` is signed by what its script ended in, not by the envelope that carries it. */
function geniroCallsOf(candidate: DigestCandidate): IncidentCall[] {
  return candidate.failedTools
    .filter((call) => call.mcpServer === HOST_MCP_SERVER_NAME)
    .map((call) => {
      const scriptFailure = call.scriptFailure ?? null;
      const error = scriptFailure?.message ?? call.error;
      return {
        runId: candidate.runId,
        seq: call.seq,
        resultSeq: call.seq,
        at: candidate.lastActivityAt.toISOString(),
        tool: call.tool,
        error:
          error === null || error.trim().length === 0 ? NO_ERROR_TEXT : error,
        callId: call.callId ?? null,
        parentCallId: call.parentCallId ?? null,
        scriptFailure,
      };
    });
}

function toolErrorOf(
  group: ReturnType<typeof groupFailures>[number],
): DigestToolError {
  return {
    tool: group.tool,
    signature: group.signature,
    count: group.count,
    example: group.examples[0]!,
  };
}

/**
 * The period's troubled threads, ranked: what a system analysis reads. Pure —
 * the service gathers the rows. A thread with no signal is left out; ties go
 * to the newest activity, then the run id, so the same rows always rank the
 * same way. Up to `maxThreads` of the user's threads are pinned
 * and up to SYSTEM_DIGEST_SYSTEM_THREADS of geniro's own, each group in that
 * order. Failed calls are counted over every candidate, ranked or not. The
 * event loop turns between slices: signing a busy period's errors takes long.
 */
export async function foldSystemDigest(input: {
  period: SystemPeriod;
  candidates: readonly DigestCandidate[];
  /** Every flag raised in the period, deleted threads' included. */
  flags: readonly AgentFlagWire[];
  /** Runs that no longer exist. */
  goneRunIds: ReadonlySet<string>;
  /** The most of the user's threads pinned for the analysis. */
  maxThreads: number;
}): Promise<SystemDigest> {
  const slice = eventLoopSlicer();
  const flagsByRun = new Map<string, AgentFlagWire[]>();
  for (const flag of input.flags) {
    const list = flagsByRun.get(flag.runId) ?? [];
    list.push(flag);
    flagsByRun.set(flag.runId, list);
  }
  const ranked = (
    await mapInSlices(input.candidates, (candidate) => {
      const flags = flagsByRun.get(candidate.runId) ?? [];
      const signals: DigestScoreSignals = {
        workFlags: flags.filter((flag) => flag.cost === 'work').length,
        disagreementFlags: flags.filter((flag) => flag.cost === 'disagreement')
          .length,
        outcome: candidate.outcome,
        unmetGoals: candidate.unmetGoals,
        refusedApprovals: candidate.refusedApprovals,
        corrections: candidate.corrections,
        analysisRefusals: candidate.analysisRefusals,
        failedToolCalls: candidate.failedTools.length,
        failedToolCallsByKind: failedToolCallsByKind(candidate.failedTools),
      };
      const geniroErrors = groupFailures(geniroCallsOf(candidate), 0);
      const thread: DigestThread = {
        runId: candidate.runId,
        title: candidate.title,
        kind: candidate.kind,
        teamSlug: candidate.teamSlug,
        projectId: candidate.projectId,
        archived: candidate.archived,
        lastActivityAt: candidate.lastActivityAt.toISOString(),
        score: digestScore(signals),
        signals,
        failedTools: failedToolsOf(candidate.failedTools),
        geniroToolErrors: geniroErrors
          .slice(0, SYSTEM_DIGEST_TOOL_ERRORS_PER_THREAD)
          .map(toolErrorOf),
        snapshotSeq: candidate.snapshotSeq,
      };
      return { candidate, thread };
    })
  ).sort(
    (a, b) =>
      b.thread.score - a.thread.score ||
      Date.parse(b.thread.lastActivityAt) -
        Date.parse(a.thread.lastActivityAt) ||
      a.thread.runId.localeCompare(b.thread.runId),
  );
  const scored = ranked.filter(({ thread }) => thread.score > 0);
  const threads = withSystemSlots(
    scored.map(({ thread }) => thread),
    (thread) => thread.kind,
    {
      user: input.maxThreads,
      system: SYSTEM_DIGEST_SYSTEM_THREADS,
    },
  );
  const read = new Set(threads.map((thread) => thread.runId));
  const gone = input.flags.filter((flag) => input.goneRunIds.has(flag.runId));
  const allCalls = input.candidates.flatMap(
    (candidate) => candidate.failedTools,
  );
  const periodCalls = [
    ...ranked.filter(({ candidate }) => read.has(candidate.runId)),
    ...ranked.filter(({ candidate }) => !read.has(candidate.runId)),
  ].flatMap(({ candidate }) => geniroCallsOf(candidate));
  await slice();
  const periodGroups = groupFailures(
    periodCalls,
    SYSTEM_DIGEST_TOOL_ERROR_CHARS,
  );
  await slice();
  const periodIncidents = groupIncidents(
    periodCalls,
    SYSTEM_DIGEST_TOOL_ERROR_CHARS,
  );
  const geniroToolErrors: PeriodToolError[] = periodGroups
    .slice(0, SYSTEM_DIGEST_TOOL_ERRORS)
    .map((group) => {
      const error = toolErrorOf(group);
      return {
        ...error,
        threads: group.threads,
        readable: read.has(error.example.runId),
        error: group.error,
      };
    });
  return {
    period: input.period,
    totals: {
      threadsInPeriod: input.candidates.length,
      threadsWithSignals: scored.length,
      flags: input.flags.length,
      failedToolCalls: allCalls.length,
      failedToolCallsByKind: failedToolCallsByKind(allCalls),
      geniroToolErrorGroups: periodGroups.length,
      systemThreads: scored.filter(({ thread }) =>
        SYSTEM_KINDS.has(thread.kind),
      ).length,
    },
    flags: input.flags
      .filter((flag) => !input.goneRunIds.has(flag.runId))
      .map((flag) => ({ ...flag, readable: read.has(flag.runId) })),
    goneFlags: gone.slice(-SYSTEM_DIGEST_GONE_FLAGS),
    ...(gone.length > SYSTEM_DIGEST_GONE_FLAGS
      ? {
          excludedFlags: gone.length - SYSTEM_DIGEST_GONE_FLAGS,
          excludedFlagsReason: `the oldest flags of deleted threads: only their newest ${SYSTEM_DIGEST_GONE_FLAGS} are listed`,
        }
      : {}),
    geniroToolErrors,
    geniroIncidents: {
      rawFailedCalls: periodCalls.length,
      incidents: periodIncidents.reduce(
        (sum, group) => sum + group.incidents,
        0,
      ),
      groups: periodIncidents.length,
      rows: periodIncidents
        .slice(0, SYSTEM_DIGEST_TOOL_ERRORS)
        .map((group) => ({
          ...group,
          readable: read.has(group.example.runId),
        })),
    },
    threads,
  };
}
