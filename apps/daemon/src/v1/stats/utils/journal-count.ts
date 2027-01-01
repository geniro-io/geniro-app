import type { ToolCallJournalRow, UsageCounterRow } from '../stats.types';

/** One journaled tool call as the counters add it, counted under `origin`. */
export function journalCount(
  row: ToolCallJournalRow,
  origin: UsageCounterRow['origin'],
  projects: ReadonlyMap<string, string>,
): UsageCounterRow {
  const timed = row.durationMs !== null;
  return {
    subjectKind: 'tool',
    subject: row.tool,
    source: row.mcpServer ?? '',
    agentKind: row.agentKind ?? '',
    origin,
    projectId: projects.get(row.runId) ?? '',
    calls: 1,
    errors: row.ok ? 0 : 1,
    refused: 0,
    durationMsTotal: timed ? Math.max(0, row.durationMs ?? 0) : 0,
    timedCalls: timed ? 1 : 0,
    resultCharsTotal: 0,
    sizedCalls: 0,
    offeredSessions: 0,
    firstAt: row.occurredAt,
    lastAt: row.occurredAt,
  };
}
