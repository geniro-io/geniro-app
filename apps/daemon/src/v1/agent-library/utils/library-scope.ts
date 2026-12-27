/** What the rules of living in a project and standing on another entry need to know of an agent or a team. */
export interface LibraryEntry {
  id: string;
  name: string;
  /** The one project it lives in; null = every project. */
  projectId: string | null;
  basedOn: string | null;
  insteadOf: string | null;
}

/**
 * What a file that no longer parses still says of itself: one standing in for
 * another must refuse where it works, never leave its base to run instead.
 */
export function brokenEntry(id: string, source: string): LibraryEntry {
  const said = (key: string): string | null => {
    const line = source
      .split('\n')
      .find((candidate) => candidate.startsWith(`${key}:`));
    const value = line
      ?.slice(key.length + 1)
      .replace(/\s#.*$/, '')
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2');
    return value === undefined || value === '' || value === 'null'
      ? null
      : value;
  };
  return {
    id,
    name: said('name') ?? id,
    projectId: said('project'),
    basedOn: said('basedOn'),
    insteadOf: said('insteadOf'),
  };
}

export type LibraryRefusal = { code: string; message: string };

export type LibraryLookup =
  | { kind: 'found'; id: string }
  | { kind: 'missing' }
  | { kind: 'elsewhere'; id: string }
  | { kind: 'several'; entries: LibraryEntry[] }
  /** A file nobody could ever open may stand in for it here. */
  | { kind: 'unknown'; file: string };

export function basedOnIt(
  entries: readonly LibraryEntry[],
  id: string,
): LibraryEntry[] {
  return entries.filter((entry) => entry.basedOn === id);
}

/** Why something living in `projectId` may not use `entry`, or null. */
export function elsewhereRefusal(
  entry: Pick<LibraryEntry, 'name' | 'projectId'>,
  projectId: string | null,
): LibraryRefusal | null {
  return entry.projectId === null || entry.projectId === projectId
    ? null
    : {
        code: 'BASE_ELSEWHERE',
        message: `${entry.name} lives in one project, so only something of that project can be based on it`,
      };
}

/** Why `id` may not stand on `basedOn` while living in `projectId`, or null. */
export function baseRefusal(
  entries: readonly LibraryEntry[],
  child: { id: string | null; basedOn: string; projectId: string | null },
): LibraryRefusal | null {
  const base = entries.find((entry) => entry.id === child.basedOn);
  if (base === undefined) {
    return {
      code: 'BASE_NOT_FOUND',
      message: `there is nothing named '${child.basedOn}' to base it on`,
    };
  }
  if (base.id === child.id) {
    return {
      code: 'BASE_IS_ITSELF',
      message: `${base.name} cannot be based on itself`,
    };
  }
  if (base.basedOn !== null) {
    return {
      code: 'BASE_IS_BASED',
      message: `${base.name} is itself based on another, and only one level is allowed`,
    };
  }
  if (child.id !== null) {
    const own = basedOnIt(entries, child.id);
    if (own.length > 0) {
      return {
        code: 'BASE_HAS_BASED',
        message: `${namesOf(own)} ${own.length === 1 ? 'is' : 'are'} based on it, and only one level is allowed`,
      };
    }
  }
  return elsewhereRefusal(base, child.projectId);
}

/** Why `id` may not live in `projectId` while others stand on it, or null. */
export function placeRefusal(
  entries: readonly LibraryEntry[],
  id: string,
  projectId: string | null,
): LibraryRefusal | null {
  if (projectId === null) {
    return null;
  }
  const outside = basedOnIt(entries, id).filter(
    (entry) => entry.projectId !== projectId,
  );
  return outside.length === 0
    ? null
    : {
        code: 'BASED_ELSEWHERE',
        message: `${namesOf(outside)} ${outside.length === 1 ? 'is' : 'are'} based on it and ${outside.length === 1 ? 'lives' : 'live'} outside that project`,
      };
}

export function namesOf(entries: readonly { name: string }[]): string {
  const names = entries.map((entry) => entry.name);
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** The project's own entries that stand there instead of `id`. */
export function standInsOf(
  entries: readonly LibraryEntry[],
  id: string,
  projectId: string | null,
): LibraryEntry[] {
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
 * What the name `id` means in `projectId`: the project's own entry based on
 * it, else itself. Several of those: `preferred` (the project's own worker)
 * when it is one of them. `unplaced` are files nothing is known of.
 */
export function lookUp(
  entries: readonly LibraryEntry[],
  id: string,
  projectId: string | null,
  preferred: string | null,
  unplaced: readonly string[] = [],
): LibraryLookup {
  const standIns = standInsOf(entries, id, projectId);
  const chosen =
    standIns.length === 1
      ? standIns[0]
      : standIns.find((entry) => entry.id === preferred);
  if (chosen !== undefined) {
    return { kind: 'found', id: chosen.id };
  }
  if (standIns.length > 1) {
    return { kind: 'several', entries: standIns };
  }
  const named = entries.find((entry) => entry.id === id);
  if (named === undefined) {
    return { kind: 'missing' };
  }
  if (named.projectId !== null && named.projectId !== projectId) {
    return { kind: 'elsewhere', id };
  }
  const standsInItself = named.basedOn !== null || named.insteadOf !== null;
  return projectId !== null && !standsInItself && unplaced.length > 0
    ? { kind: 'unknown', file: unplaced[0]! }
    : { kind: 'found', id };
}

/** What a list drawn in `projectId` offers: shared entries and its own, without a shared one its own stands in for. */
export function visibleIn<T extends LibraryEntry>(
  entries: readonly T[],
  projectId: string | null,
): T[] {
  return entries.filter(
    (entry) =>
      (entry.projectId === null || entry.projectId === projectId) &&
      standInsOf(entries, entry.id, projectId).length === 0,
  );
}
