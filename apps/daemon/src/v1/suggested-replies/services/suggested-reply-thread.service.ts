import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import { RunDao } from '../../agents/dao/run.dao';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { ThreadExcerptService } from '../../agents/services/thread-excerpt.service';
import { readRunResetWakes } from '../../agents/utils/run-reset-wakes';
import type { Run } from '../../runs/entity/run.entity';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import type { SuggestedReplyNoneReason } from '../suggested-replies.types';

/** A thread whose agent has replied and waits for the user's next message. */
export interface AnsweredThread {
  run: Run;
  afterSeq: number;
  /** The member of a team that spoke last; null in a chat. */
  memberId: string | null;
}

/** Whether a thread stands where the user's next message is what comes. Reads only. */
@Injectable()
export class SuggestedReplyThreadService {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly identity: ProfileIdentityService,
    private readonly approvals: ApprovalRegistry,
    private readonly executor: TeamExecutorService,
    private readonly excerpts: ThreadExcerptService,
  ) {}

  async read(
    runId: string,
  ): Promise<AnsweredThread | SuggestedReplyNoneReason> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no thread ${runId}`);
    }
    if (!(await this.identity.owns(run))) {
      return 'foreign_run';
    }
    if (run.archivedAt !== null) {
      return 'archived';
    }
    if (
      run.analysisPurpose === 'lessons' ||
      run.analysisPurpose === 'lessons_check'
    ) {
      return 'hidden_run';
    }
    if (run.status === 'failed') {
      return 'failed';
    }
    if (run.status === 'cancelled') {
      return 'stopped';
    }
    if (
      (run.status !== 'completed' && !this.leadIsFree(run)) ||
      readRunResetWakes(run.resetWakes).some(
        ({ members }) => members.length > 0,
      )
    ) {
      return 'working';
    }
    if (this.approvals.awaitingFor(run.id) !== null) {
      return 'card_open';
    }
    const standing = await this.excerpts.standing(run.id);
    return standing === null || !standing.agentSpokeLast
      ? 'no_answer_yet'
      : { run, afterSeq: standing.afterSeq, memberId: standing.memberId };
  }

  /** A team's lead has replied while the members it called still work. */
  private leadIsFree(run: Run): boolean {
    return (
      run.teamId !== null &&
      run.status === 'running' &&
      this.executor.liveFactsOf(run.id).rootsWorking === 0 &&
      !this.executor.isLeadHeld(run.id)
    );
  }
}
