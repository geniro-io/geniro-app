import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { z } from 'zod';

const joinSchema = z.object({
  /** Names the line it was made by, without telling its secret. */
  line: z.string().regex(/^[0-9a-f]{64}$/),
  address: z.string().min(1).max(500),
  keyId: z.string().regex(/^[0-9a-f]{16}$/),
  hostKey: z.string().min(1).max(500),
  since: z.number(),
});
export type UnfinishedJoin = z.infer<typeof joinSchema>;

/**
 * Keys that may have been handed to a server and belong to no machine of the
 * list yet: after a restart too, the same line goes on with its key, or the key
 * is taken back on both sides.
 */
export class UnfinishedJoins {
  constructor(private readonly path: string) {}

  all(): UnfinishedJoin[] {
    try {
      return z
        .array(joinSchema)
        .parse(JSON.parse(readFileSync(this.path, 'utf8')));
    } catch {
      return [];
    }
  }

  put(join: UnfinishedJoin): void {
    this.write([...this.except(join.keyId), join]);
  }

  drop(keyId: string): void {
    const rest = this.except(keyId);
    if (rest.length !== this.all().length) {
      this.write(rest);
    }
  }

  private except(keyId: string): UnfinishedJoin[] {
    return this.all().filter((join) => join.keyId !== keyId);
  }

  private write(joins: UnfinishedJoin[]): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const next = `${this.path}.tmp`;
    writeFileSync(next, JSON.stringify(joins), { mode: 0o600 });
    renameSync(next, this.path);
  }
}
