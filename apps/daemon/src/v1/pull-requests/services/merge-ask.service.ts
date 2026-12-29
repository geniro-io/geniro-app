import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { NotifyBroker } from '../../agents/services/notify.broker';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import {
  prKeysOf,
  PullRequestNewsService,
} from '../../agents/services/pull-request-news.service';
import { RunOutcomeBroker } from '../../agents/services/run-outcome.broker';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import {
  readThreadOutcome,
  threadOutcomeOf,
} from '../../agents/utils/run-goals';
import { readUserFlag } from '../../agents/utils/user-flag';
import { readAfterOutcome } from '../../command-center/utils/after-outcome';
import type { MergeAsk } from '../pull-requests.types';

/**
 * The requests of the threads that ask the user to merge: one stands while a
 * flag or an open outcome names a merge, and is closed once every pull request
 * the thread opened is merged.
 */
@Injectable()
export class MergeAskService {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly answers: ThreadAnswerService,
    private readonly profiles: ProfileIdentityService,
    private readonly news: PullRequestNewsService,
    private readonly notify: NotifyBroker,
    private readonly outcomes: RunOutcomeBroker,
  ) {}

  /**
   * Closes each request whose thread's pull requests are all among `merged`;
   * answers the threads still waiting.
   */
  async settle(merged: ReadonlySet<string>): Promise<MergeAsk[]> {
    const em = this.em.fork();
    const openers = await this.news.openers();
    const runs = await this.profiles.ownedOf(
      await this.runDao.askingToMergeOf(
        [...openers.values()].flatMap((runIds) => [...runIds]),
        em,
      ),
    );
    const read = runs.map((run) => ({
      run,
      id: run.id,
      flag: readUserFlag(run.userFlag),
      outcome: threadOutcomeOf(readThreadOutcome(run.threadOutcome), []),
    }));
    const after = await readAfterOutcome(this.itemDao, this.answers, read, em);
    const waiting: MergeAsk[] = [];
    for (const { run, flag, outcome } of read) {
      const flagged = flag?.action === 'merge' ? flag : null;
      const recorded =
        outcome?.action === 'merge' &&
        outcome.mergedAt === undefined &&
        !after.has(run.id)
          ? outcome.seq
          : null;
      if (flagged === null && recorded === null) {
        continue;
      }
      const prKeys = prKeysOf(run);
      if (prKeys.length === 0 || !prKeys.every((key) => merged.has(key))) {
        waiting.push({ run, prKeys });
        continue;
      }
      if (flagged !== null) {
        await this.notify.clear(run.id, flagged.seq, 'resolved');
      }
      if (recorded !== null) {
        await this.outcomes.closeMerged(run.id, recorded);
      }
    }
    return waiting;
  }
}
