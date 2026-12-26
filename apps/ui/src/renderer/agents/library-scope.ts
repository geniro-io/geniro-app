/** What the rules of living in a project and standing on another entry need to know of an agent or a team. */
export interface ScopedEntry {
  id: string;
  projectId: string | null;
  basedOn: string | null;
  insteadOf: string | null;
}

/** The project's own entries that stand there instead of `id`. */
export function standInsOf<T extends ScopedEntry>(
  entries: readonly T[],
  id: string,
  projectId: string | null,
): T[] {
  return projectId === null
    ? []
    : entries.filter(
        (entry) =>
          entry.projectId === projectId &&
          entry.id !== id &&
          (entry.basedOn === id || entry.insteadOf === id),
      );
}

/**
 * What a list drawn in `projectId` (null: outside every project) offers:
 * shared entries and its own, without a shared one its own stands in for.
 *
 * TWIN: `visibleIn` in `apps/daemon/src/v1/agent-library/utils/library-scope.ts`.
 */
export function visibleIn<T extends ScopedEntry>(
  entries: readonly T[],
  projectId: string | null,
): T[] {
  return entries.filter(
    (entry) =>
      (entry.projectId === null || entry.projectId === projectId) &&
      standInsOf(entries, entry.id, projectId).length === 0,
  );
}
