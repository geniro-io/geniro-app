import type { Memory } from '../entity/memory.entity';
import type { MemoryActor, MemoryLessonSource } from '../memory.types';
import { referencedPathsOf, storedPaths } from './memory-references';

export function stampSource(
  row: Memory,
  actor: MemoryActor,
  lesson?: MemoryLessonSource,
): void {
  row.approvedAt = null;
  row.promotedAt = null;
  row.sourceActor = actor.kind;
  row.sourceAgentKind = 'agentKind' in actor ? actor.agentKind : null;
  row.sourceModel = 'model' in actor ? actor.model : null;
  row.sourceRunId =
    lesson?.sourceRunId ?? ('runId' in actor ? actor.runId : null);
  row.sourceImportedFrom = actor.kind === 'import' ? actor.importedFrom : null;
  row.lessonProposalId = lesson?.proposalId ?? null;
}

/** Read the text for the repo paths it names. */
export function markPaths(row: Memory): void {
  row.referencedPaths = storedPaths(referencedPathsOf(row.title, row.body));
  row.referencesGone = null;
  row.referencesCheckedAt = null;
}
