import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, Optional } from '@nestjs/common';

import type { Run } from '../../runs/entity/run.entity';
import {
  type AttachmentWire,
  AttachmentWireSchema,
  type SendMessageImage,
} from '../chat.types';
import { RunDao } from '../dao/run.dao';
import {
  asArray,
  asRecord,
  asString,
  parseJsonColumn,
} from '../utils/json-util';
import { AttachmentStoreService } from './attachment-store.service';
import { ProfileIdentityService } from './profile-identity.service';
import { RunNoticeWriter } from './run-notice.writer';

interface WaitingAnswer {
  /** The words for the agent. */
  text: string;
  /** Its pictures, once stored for the next launch. */
  images: AttachmentWire[];
  /** The team member that asked. */
  memberId?: string;
}

/** An answer no agent will get: shown in its chat as not sent, or gone with the deleted chat. */
export type LostAnswer = 'not-sent' | 'not-delivered';

type LostAnswerListener = (
  runId: string,
  cardId: string,
  lost: LostAnswer,
) => void;

interface HeldPictures {
  images: SendMessageImage[];
  /** The answer as the user's one message with them reads; absent, as it was sent. */
  text?: string;
}

/**
 * The user's answers to question and plan cards that no agent has been handed
 * yet. The card already reads as answered, so each one either reaches the
 * agent (`handedOver`) or is shown in the thread as not sent, with Resend, its
 * pictures in the same message.
 * Kept on the run (`Run.undeliveredAnswers`), so one still waiting when the
 * daemon stops is shown so at the next launch.
 */
@Injectable()
export class AnswerOutbox {
  private readonly logger = new Logger(AnswerOutbox.name);
  /** Each run's waiting answers, by card id. */
  private readonly waiting = new Map<string, Map<string, WaitingAnswer>>();
  private readonly lostListeners = new Set<LostAnswerListener>();
  /** Pictures of answers whose words no agent has yet, by run and card; in memory only. */
  private readonly pictures = new Map<string, HeldPictures>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly notices: RunNoticeWriter,
    private readonly attachments: AttachmentStoreService,
    @Optional() private readonly profiles?: ProfileIdentityService,
  ) {}

  async accept(
    runId: string,
    cardId: string,
    text: string,
    memberId?: string,
  ): Promise<void> {
    const answers = this.waiting.get(runId) ?? new Map<string, WaitingAnswer>();
    answers.set(cardId, { text, images: [], memberId });
    this.waiting.set(runId, answers);
    await this.save(runId);
  }

  async handedOver(runId: string, cardIds: readonly string[]): Promise<void> {
    if (this.take(runId, cardIds).length > 0) {
      await this.save(runId);
    }
  }

  /** Hold an answer's pictures until its words are with the agent, or shown as not sent. */
  holdPictures(
    runId: string,
    cardId: string,
    images: SendMessageImage[],
    text?: string,
  ): void {
    if (images.length > 0) {
      this.pictures.set(pictureKey(runId, cardId), { images, text });
    }
  }

  /** The pictures still to be sent; null once they are shown with their answer. */
  takePictures(runId: string, cardId: string): SendMessageImage[] | null {
    return this.takeHeld(runId, cardId)?.images ?? null;
  }

  /** Quitting: store the pictures with an answer still waiting; false when none is. */
  async keepPictures(runId: string, cardId: string): Promise<boolean> {
    const answer = this.waiting.get(runId)?.get(cardId);
    if (answer === undefined) {
      return false;
    }
    Object.assign(answer, this.withPictures(runId, cardId, answer));
    await this.save(runId);
    return true;
  }

  /** Be told of each answer given up on, before its card's `handedOver` settles; returns the unsubscribe. */
  onLost(listener: LostAnswerListener): () => void {
    this.lostListeners.add(listener);
    return () => {
      this.lostListeners.delete(listener);
    };
  }

  /** The chat is being deleted: no agent gets its answers, and no row is written for them. */
  drop(runId: string): void {
    const waiting = [...(this.waiting.get(runId)?.keys() ?? [])];
    for (const { cardId } of this.take(runId, waiting)) {
      this.tellLost(runId, cardId, 'not-delivered');
    }
  }

  /** Whether the stored record still holds this answer; null once its chat is gone. */
  async stillHolds(runId: string, cardId: string): Promise<boolean | null> {
    const run = await this.runDao.getById(runId, this.em.fork());
    return run === null
      ? null
      : answersIn(run.undeliveredAnswers).some(
          (entry) => entry.cardId === cardId,
        );
  }

  /** Give up on these answers: each is shown as the user's message, marked not sent. */
  async notSent(
    runId: string,
    cardIds: readonly string[],
    reason?: string,
  ): Promise<void> {
    const given = this.take(runId, cardIds).map(({ cardId, answer }) => ({
      cardId,
      answer: this.withPictures(runId, cardId, answer),
    }));
    for (const { cardId, answer } of given) {
      this.tellLost(runId, cardId, 'not-sent');
      await this.show(runId, cardId, answer, reason);
    }
    if (given.length > 0) {
      await this.save(runId);
    }
  }

  /**
   * Boot: what the previous daemon accepted and handed to nobody. `askAgain`
   * answers true for one it put back to the user as a question.
   */
  async reportLeftOver(
    askAgain: (
      run: Pick<Run, 'id' | 'teamId'>,
      answer: { cardId: string; text: string; memberId?: string },
    ) => Promise<boolean> = () => Promise.resolve(false),
  ): Promise<void> {
    try {
      const listed = await this.runDao.listRunsWithUndeliveredAnswers(
        this.em.fork(),
      );
      const runs = this.profiles ? await this.profiles.ownedOf(listed) : listed;
      for (const run of runs) {
        for (const { cardId, answer } of answersIn(run.undeliveredAnswers)) {
          const { text, memberId } = answer;
          if (!(await askAgain(run, { cardId, text, memberId }))) {
            await this.show(run.id, cardId, answer);
          }
        }
        await this.runDao.setUndeliveredAnswers(run.id, null, this.em.fork());
      }
    } catch (err) {
      this.logger.error(
        `answers left undelivered could not be shown: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  tellLost(runId: string, cardId: string, lost: LostAnswer): void {
    for (const listener of this.lostListeners) {
      listener(runId, cardId, lost);
    }
  }

  private show(
    runId: string,
    cardId: string,
    { text, images, memberId }: WaitingAnswer,
    reason?: string,
  ): Promise<void> {
    return this.notices.notSent(
      runId,
      images,
      reason,
      text,
      cardId,
      ...(memberId === undefined ? [] : [memberId]),
    );
  }

  /** Pictures and the words with them, which are nobody's here from now on. */
  takeHeld(runId: string, cardId: string): HeldPictures | null {
    const key = pictureKey(runId, cardId);
    const held = this.pictures.get(key) ?? null;
    this.pictures.delete(key);
    return held;
  }

  private withPictures(
    runId: string,
    cardId: string,
    answer: WaitingAnswer,
  ): WaitingAnswer {
    const held = this.takeHeld(runId, cardId);
    return held === null
      ? answer
      : {
          ...answer,
          text: held.text ?? answer.text,
          images: held.images.map((image) =>
            this.attachments.save(runId, image.mediaType, image.data),
          ),
        };
  }

  private take(
    runId: string,
    cardIds: readonly string[],
  ): { cardId: string; answer: WaitingAnswer }[] {
    const answers = this.waiting.get(runId);
    const taken: { cardId: string; answer: WaitingAnswer }[] = [];
    for (const cardId of cardIds) {
      const answer = answers?.get(cardId);
      if (answer !== undefined) {
        answers?.delete(cardId);
        taken.push({ cardId, answer });
      }
    }
    if (answers?.size === 0) {
      this.waiting.delete(runId);
    }
    return taken;
  }

  private async save(runId: string): Promise<void> {
    const answers = [...(this.waiting.get(runId) ?? [])].map(
      ([cardId, { text, images, memberId }]) => ({
        cardId,
        text,
        memberId,
        ...(images.length > 0 ? { images } : {}),
      }),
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

function pictureKey(runId: string, cardId: string): string {
  return `${runId}::${cardId}`;
}

function answersIn(
  column: string | null,
): { cardId: string; answer: WaitingAnswer }[] {
  return asArray(parseJsonColumn(column)).flatMap((entry) => {
    const fields = asRecord(entry);
    const cardId = asString(fields?.['cardId']);
    const text = asString(fields?.['text']);
    if (cardId === null || text === null) {
      return [];
    }
    const images = AttachmentWireSchema.array().safeParse(fields?.['images']);
    return [
      {
        cardId,
        answer: {
          text,
          images: images.success ? images.data : [],
          memberId: asString(fields?.['memberId']) ?? undefined,
        },
      },
    ];
  });
}
