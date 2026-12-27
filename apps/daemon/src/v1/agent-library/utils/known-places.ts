import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { z } from 'zod';

import { atomicWrite } from '../../../utils/atomic-file';
import type { LibraryEntry } from './library-scope';

const EntriesSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    projectId: z.string().nullable(),
    basedOn: z.string().nullable(),
    insteadOf: z.string().nullable(),
  }),
);

/** A file that does not load: what its text still says, or null when it cannot be opened. */
export interface BrokenFile {
  id: string;
  said: LibraryEntry | null;
}

/**
 * Where each file of a library stood when it last loaded, kept beside them. A
 * file that cannot be opened says nothing of itself, and the entry it stands
 * in for must not run in its place.
 */
export class KnownPlaces {
  private known: Promise<Map<string, LibraryEntry>> | null = null;
  private saved: string | null = null;

  constructor(private readonly path: string) {}

  /** The broken files as far as anything is known of them; `unplaced` are those nothing is. */
  async settle(
    loaded: readonly LibraryEntry[],
    broken: readonly BrokenFile[],
  ): Promise<{ broken: LibraryEntry[]; unplaced: string[] }> {
    const known = await (this.known ??= this.read());
    const unplaced: string[] = [];
    const entries: LibraryEntry[] = [];
    const kept: LibraryEntry[] = [];
    for (const { id, said } of broken) {
      const before = known.get(id);
      if (before !== undefined) {
        kept.push(before);
      }
      if (before === undefined && said === null) {
        unplaced.push(id);
        continue;
      }
      entries.push({
        id,
        name:
          said !== null && said.name !== id ? said.name : (before?.name ?? id),
        projectId: said?.projectId ?? before?.projectId ?? null,
        basedOn: said?.basedOn ?? before?.basedOn ?? null,
        insteadOf: said?.insteadOf ?? before?.insteadOf ?? null,
      });
    }
    await this.keep([...loaded, ...kept]);
    return { broken: entries, unplaced };
  }

  private async read(): Promise<Map<string, LibraryEntry>> {
    try {
      this.saved = await readFile(this.path, 'utf8');
      return byId(EntriesSchema.parse(JSON.parse(this.saved)));
    } catch {
      return new Map();
    }
  }

  private async keep(entries: readonly LibraryEntry[]): Promise<void> {
    const next = JSON.stringify(
      entries
        .map(({ id, name, projectId, basedOn, insteadOf }) => ({
          id,
          name,
          projectId,
          basedOn,
          insteadOf,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    );
    if (next === this.saved || (this.saved === null && entries.length === 0)) {
      return;
    }
    this.known = Promise.resolve(byId(entries));
    this.saved = next;
    // Without the copy a file that cannot be opened after a restart is only less precisely named.
    await mkdir(dirname(this.path), { recursive: true })
      .then(() => atomicWrite(this.path, next))
      .catch(() => undefined);
  }
}

function byId(entries: readonly LibraryEntry[]): Map<string, LibraryEntry> {
  return new Map(entries.map((entry) => [entry.id, entry]));
}
