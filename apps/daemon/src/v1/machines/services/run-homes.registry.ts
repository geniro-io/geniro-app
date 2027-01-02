import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { Run } from '../../runs/entity/run.entity';
import { type RunHome, RunHomeSchema } from '../../runs/runs.types';

/**
 * Whose each chat is that another Geniro of the user's started here. Asked at
 * every tool call and turn, so it is held in memory; the row (`Run.home`) is
 * what outlives a restart.
 */
@Injectable()
export class RunHomes {
  private readonly homes = new Map<string, RunHome>();

  constructor(private readonly em: EntityManager) {}

  /** Read once at boot, before any chat goes on. */
  async load(): Promise<void> {
    const rows = await this.em
      .fork()
      .find(Run, { home: { $ne: null } }, { fields: ['id', 'home'] });
    for (const { id, home } of rows) {
      const known = RunHomeSchema.safeParse(JSON.parse(home ?? 'null'));
      if (known.success) {
        this.homes.set(id, known.data);
      }
    }
  }

  /** Said before the chat is made: its first snapshot is taken from there. */
  add(runId: string, home: RunHome): void {
    this.homes.set(runId, home);
  }

  of(runId: string): RunHome | null {
    return this.homes.get(runId) ?? null;
  }
}
