import type { ProfileColor } from '../../shared/contracts';
import { projectColorsOf } from '../command-center/project-colors';

export interface LibraryGroupProject {
  /** What the group is headed: "Only in Atlas". */
  heading: string;
  color: ProfileColor | null;
}

export interface LibraryEntryGroup<T> {
  key: string;
  /** Null for what lives in every project. */
  project: LibraryGroupProject | null;
  entries: T[];
}

/**
 * Where each entry lives: every project first, then the projects by name.
 * `projects` null means they are still loading.
 */
export function libraryGroups<T>(
  entries: readonly T[],
  projectOf: (entry: T) => string | null,
  projects: readonly { id: string; name: string }[] | null,
  colors: ReadonlyMap<string, ProfileColor>,
): LibraryEntryGroup<T>[] {
  const inGroup = new Map<string | null, T[]>();
  for (const entry of entries) {
    const projectId = projectOf(entry);
    inGroup.set(projectId, [...(inGroup.get(projectId) ?? []), entry]);
  }
  const groups: LibraryEntryGroup<T>[] = [];
  const shared = inGroup.get(null);
  if (shared !== undefined) {
    groups.push({ key: '', project: null, entries: shared });
  }
  for (const { id, name, color } of projectColorsOf(projects ?? [])) {
    const found = inGroup.get(id);
    if (found !== undefined) {
      groups.push({
        key: id,
        project: {
          heading: `Only in ${name}`,
          color: colors.get(id) ?? color,
        },
        entries: found,
      });
      inGroup.delete(id);
    }
  }
  inGroup.delete(null);
  for (const [id, found] of inGroup) {
    groups.push({
      key: id ?? '',
      project: {
        heading:
          projects === null
            ? 'Loading project…'
            : 'Only in a project that is gone',
        color: null,
      },
      entries: found,
    });
  }
  return groups;
}
