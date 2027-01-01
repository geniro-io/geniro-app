/** One thread a manager may name; an archived one never on its roster has no handle. */
export interface NameableThread {
  handle: string | null;
  runId: string;
  title: string;
  /** A finished thread, which a name matching an unfinished one too does not reach. */
  done: boolean;
}

export type TargetResolution<T extends NameableThread = NameableThread> =
  | { kind: 'resolved'; thread: T }
  | { kind: 'ambiguous'; candidates: T[] }
  | { kind: 'unknown'; candidates: T[] };

const CANDIDATES_MAX = 5;

/** The unfinished threads among `matches` when there are any, else all of them. */
function unfinishedFirst<T extends NameableThread>(matches: T[]): T[] {
  const unfinished = matches.filter((thread) => !thread.done);
  return unfinished.length > 0 ? unfinished : matches;
}

export function folded(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * What a manager's name for a thread names on its roster: a handle (`t3`), a
 * run id, or a title matched exactly, case and spacing aside. A name two roster
 * titles share, exactly or as a part of each, is ambiguous; a name matching no
 * title exactly comes back with the one title containing it, if any, to ask
 * the user with rather than guess. Where a title an unfinished thread matches
 * is matched by finished ones too, only the unfinished ones count, unless
 * `preferUnfinished` is off: an archive names no thread by that preference.
 */
export function resolveTarget<T extends NameableThread>(
  name: string,
  roster: readonly T[],
  preferUnfinished = true,
): TargetResolution<T> {
  const narrowed = preferUnfinished
    ? unfinishedFirst<T>
    : (matches: T[]) => matches;
  const wanted = folded(name);
  const byHandle = roster.find(
    (thread) => thread.handle !== null && folded(thread.handle) === wanted,
  );
  if (byHandle !== undefined) {
    return { kind: 'resolved', thread: byHandle };
  }
  const byId = roster.find((thread) => thread.runId === name.trim());
  if (byId !== undefined) {
    return { kind: 'resolved', thread: byId };
  }
  const byTitle = narrowed(
    roster.filter((thread) => folded(thread.title) === wanted),
  );
  if (byTitle.length === 1 && byTitle[0] !== undefined) {
    return { kind: 'resolved', thread: byTitle[0] };
  }
  if (byTitle.length > 1) {
    return { kind: 'ambiguous', candidates: byTitle.slice(0, CANDIDATES_MAX) };
  }
  const containing =
    wanted === ''
      ? []
      : narrowed(
          roster.filter((thread) => folded(thread.title).includes(wanted)),
        );
  return {
    kind: containing.length > 1 ? 'ambiguous' : 'unknown',
    candidates: containing.slice(0, CANDIDATES_MAX),
  };
}
