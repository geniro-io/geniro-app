import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, Optional } from '@nestjs/common';

import { RunDao } from '../dao/run.dao';
import {
  asArray,
  asRecord,
  asString,
  parseJsonColumn,
} from '../utils/json-util';
import { ProfileIdentityService } from './profile-identity.service';
import { RunNoticeWriter } from './run-notice.writer';

/**
 * The user's answers to question and plan cards that no agent has been handed
 * yet. The card already reads as answered, so each one either reaches the
 * agent (`handedOver`) or is shown in the thread as not sent, with Resend.
 * Kept on the run (`Run.undeliveredAnswers`), so one still waiting when the
 * daemon stops is shown so at the next launch.
 */
@Injectable()
export class AnswerOutbox {
  private readonly logger = new Logger(AnswerOutbox.name);
  /** Each run's waiting answers: the card's id and the words for the agent. */
  private readonly waiting = new Map<string, Map<string, string>>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly notices: RunNoticeWriter,
    @Optional() private readonly profiles?: ProfileIdentityService,
  ) {}

  async accept(runId: string, cardId: string, text: string): Promise<void> {
    const answers = this.waiting.get(runId) ?? new Map<string, string>();
    answers.set(cardId, text);
    this.waiting.set(runId, answers);
    await this.save(runId);
  }

  async handedOver(runId: string, cardIds: readonly string[]): Promise<void> {
    if (this.take(runId, cardIds).length > 0) {
      await this.save(runId);
    }
  }

  /** Give up on these answers: each is shown as the user's message, marked not sent. */
  async notSent(
    runId: string,
    cardIds: readonly string[],
    reason?: string,
  ): Promise<void> {
    const texts = this.take(runId, cardIds);
    for (const text of texts) {
      await this.notices.notSent(runId, [], reason, text);
    }
    if (texts.length > 0) {
      await this.save(runId);
    }
  }

  /** Boot: what the previous daemon accepted and handed to nobody. */
  async reportLeftOver(): Promise<void> {
    try {
      const listed = await this.runDao.listRunsWithUndeliveredAnswers(
        this.em.fork(),
      );
      const runs = this.profiles ? await this.profiles.ownedOf(listed) : listed;
      for (const run of runs) {
        for (const text of answerTexts(run.undeliveredAnswers)) {
          await this.notices.notSent(run.id, [], undefined, text);
        }
        await this.runDao.setUndeliveredAnswers(run.id, null, this.em.fork());
      }
    } catch (err) {
      this.logger.error(
        `answers left undelivered could not be shown: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private take(runId: string, cardIds: readonly string[]): string[] {
    const answers = this.waiting.get(runId);
    const taken: string[] = [];
    for (const cardId of cardIds) {
      const text = answers?.get(cardId);
      if (text !== undefined) {
        answers?.delete(cardId);
        taken.push(text);
      }
    }
    if (answers?.size === 0) {
      this.waiting.delete(runId);
    }
    return taken;
  }

  private async save(runId: string): Promise<void> {
    const answers = [...(this.waiting.get(runId) ?? [])].map(
      ([cardId, text]) => ({ cardId, text }),
    );
    try {
      await this.runDao.setUndeliveredAnswers(
        runId,
        answers.length === 0 ? null : JSON.stringify(answers),
        this.em.fork(),
      );
    } catch (err) {
      this.logger.error(
        `run ${runId}: could not record its undelivered answers: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

function answerTexts(column: string | null): string[] {
  return asArray(parseJsonColumn(column)).flatMap((entry) => {
    const text = asString(asRecord(entry)?.['text']);
    return text === null ? [] : [text];
  });
}
