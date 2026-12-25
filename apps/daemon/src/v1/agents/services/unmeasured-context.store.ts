import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import { RunDao } from '../dao/run.dao';

/** The durable half of the live plane's unmeasured marks — `Run.unmeasuredContext`, written behind the caller and in order. */
@Injectable()
export class UnmeasuredContextStore {
  private readonly logger = new Logger(UnmeasuredContextStore.name);
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
  ) {}

  set(runId: string, marks: string | null): void {
    this.chain = this.chain
      .then(() =>
        this.runDao.setUnmeasuredContext(runId, marks, this.em.fork()),
      )
      .catch((err: unknown) => {
        this.logger.warn(
          `could not record the unmeasured model of run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  async loadAll(): Promise<{ id: string; unmeasuredContext: string | null }[]> {
    return this.runDao.listRunsWithUnmeasuredContext(this.em.fork());
  }

  /** Resolves once every write queued so far has landed. */
  async flushed(): Promise<void> {
    await this.chain;
  }
}
