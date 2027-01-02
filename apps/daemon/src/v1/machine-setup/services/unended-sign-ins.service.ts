import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import { environment } from '../../../environments';
import { atomicWrite } from '../../../utils/atomic-file';

const FILE = 'unended-sign-ins.json';

const entriesSchema = z.array(
  z.object({ id: z.string(), at: z.iso.datetime() }),
);
export type UnendedEntry = z.infer<typeof entriesSchema>[number];

/**
 * The sign-ins a machine erased whose vendor did not confirm that they ended,
 * until its owner says so or signs in again. It names them and holds no secret.
 */
@Injectable()
export class UnendedSignIns {
  private readonly logger = new Logger(UnendedSignIns.name);
  private readonly path = join(environment.userDataDir, FILE);
  private changes: Promise<unknown> = Promise.resolve();

  read(): UnendedEntry[] {
    try {
      return entriesSchema.parse(JSON.parse(readFileSync(this.path, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`could not read ${FILE}: ${String(error)}`);
      }
      return [];
    }
  }

  add(ids: readonly string[]): Promise<void> {
    const at = new Date().toISOString();
    return this.change((entries) => [
      ...entries.filter(({ id }) => !ids.includes(id)),
      ...ids.map((id) => ({ id, at })),
    ]);
  }

  remove(id: string): Promise<void> {
    return this.change((entries) => entries.filter((entry) => entry.id !== id));
  }

  private change(
    next: (entries: UnendedEntry[]) => UnendedEntry[],
  ): Promise<void> {
    const mine = this.changes.then(async () => {
      const entries = this.read();
      const changed = next(entries);
      if (JSON.stringify(changed) !== JSON.stringify(entries)) {
        await atomicWrite(this.path, JSON.stringify(changed));
      }
    });
    this.changes = mine.catch(() => undefined);
    return mine;
  }
}
