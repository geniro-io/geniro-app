import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { ItemDao } from '../dao/item.dao';
import {
  AgentSessionRegistry,
  type RunNotice,
  type RunNoticeSink,
} from './agent-session.registry';
import { RunNoticeWriter } from './run-notice.writer';

/**
 * Writes a run's `oncePerRun` notice the first time one of its agents says it.
 * The thread itself is asked, so a restarted daemon does not repeat it.
 */
@Injectable()
export class OnceNotices implements OnModuleInit, RunNoticeSink {
  private readonly logger = new Logger(OnceNotices.name);
  /** What this launch has told or is writing, as members of one team start at once. */
  private readonly told = new Set<string>();

  constructor(
    private readonly itemDao: ItemDao,
    private readonly notices: RunNoticeWriter,
    private readonly sessions: AgentSessionRegistry,
  ) {}

  onModuleInit(): void {
    this.sessions.tellRunsThrough(this);
  }

  tellOnce(runId: string, notice: RunNotice): void {
    const key = JSON.stringify([runId, notice.message]);
    if (this.told.has(key)) {
      return;
    }
    this.told.add(key);
    void this.write(runId, notice).catch((err: unknown) => {
      this.told.delete(key);
      this.logger.error(
        `run ${runId} notice failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  private async write(runId: string, notice: RunNotice): Promise<void> {
    if (!(await this.itemDao.hasNotice(runId, notice.message))) {
      await this.notices.notice(runId, notice);
    }
  }
}
