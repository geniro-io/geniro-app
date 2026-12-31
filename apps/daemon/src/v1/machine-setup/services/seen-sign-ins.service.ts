import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import { environment } from '../../../environments';
import { atomicWrite } from '../../../utils/atomic-file';

const FILE = 'machine-sign-ins.json';

/** `left`: it ended, and the user does not want to be asked for it. */
const wordSchema = z.enum(['in', 'left']);
type Word = z.infer<typeof wordSchema>;
/** By the machine, then by the sign-in. */
const seenSchema = z.record(z.string(), z.record(z.string(), wordSchema));

/**
 * Which sign-ins this Mac saw work on each machine. A CLI there only says that
 * nobody is signed in, never that somebody was.
 */
@Injectable()
export class SeenSignIns {
  private readonly logger = new Logger(SeenSignIns.name);
  private readonly path = join(environment.userDataDir, FILE);
  private readonly seen = this.stored();
  private writes: Promise<void> = Promise.resolve();

  of(machineId: string, id: string): Word | null {
    return this.seen[machineId]?.[id] ?? null;
  }

  note(machineId: string, id: string, word: Word): void {
    if (this.of(machineId, id) !== word) {
      this.seen[machineId] = { ...this.seen[machineId], [id]: word };
      this.write();
    }
  }

  forget(machineId: string): void {
    if (this.seen[machineId] !== undefined) {
      delete this.seen[machineId];
      this.write();
    }
  }

  settled(): Promise<void> {
    return this.writes;
  }

  private stored(): z.infer<typeof seenSchema> {
    try {
      return seenSchema.parse(JSON.parse(readFileSync(this.path, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`could not read ${FILE}: ${String(error)}`);
      }
      return {};
    }
  }

  private write(): void {
    const text = JSON.stringify(this.seen);
    this.writes = this.writes
      .then(() => atomicWrite(this.path, text))
      .catch((error: unknown) =>
        this.logger.warn(`could not write ${FILE}: ${String(error)}`),
      );
  }
}
