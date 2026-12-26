import type { TeamStoreService } from '../services/team-store.service';
import type { TeamChanges } from '../teams.types';

/** The team in `projectId` based on `slug`, with what it changes, or null while there is none. */
export async function keptChanges(
  store: TeamStoreService,
  slug: string,
  projectId: string,
): Promise<{ child: string; overlay: TeamChanges; hash: string } | null> {
  const files = await store.files();
  const child = store
    .entriesOf(files)
    .find(
      (entry) => entry.basedOn === slug && entry.projectId === projectId,
    )?.id;
  if (child === undefined) {
    return null;
  }
  const file = store.changesOf(files, child)!;
  return { child, overlay: file.definition.changes, hash: file.hash };
}

/** Keep `changes` in `projectId`'s team based on `slug`, making that team first. */
export async function keepInProject(
  store: TeamStoreService,
  slug: string,
  projectId: string,
  changes: TeamChanges = {},
): Promise<{ child: string; hash: string; path: string }> {
  const held = await keptChanges(store, slug, projectId);
  const child = held?.child ?? `${slug}-${projectId}`;
  if (held === null) {
    await store.createBased(
      { name: child, basedOn: slug, projectId, changes },
      child,
    );
  } else {
    await store.saveChanges(child, changes);
  }
  return {
    child,
    hash: (await keptChanges(store, slug, projectId))!.hash,
    path: store.locate(child).path,
  };
}
