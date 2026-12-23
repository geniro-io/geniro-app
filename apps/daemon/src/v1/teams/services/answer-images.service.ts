import { createHash } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import { ConflictException } from '@packages/common';
import { filter, firstValueFrom, type Observable, race, timer } from 'rxjs';

import {
  type ActionVia,
  HOST_THREAD_QUESTION_CARD,
  type SendMessageImage,
} from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import { ChatService } from '../../agents/services/chat.service';
import { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { relayTargetOf } from '../../agents/utils/thread-question-relay';
import { TeamExecutorService } from './team-executor.service';

/** The waits between tries of pictures a run refuses RUN_BUSY; the last one repeats. */
export const BUSY_RECHECKS_MS = [300, 600, 1200, 2400, 5000];

/** How many answers are remembered, so a repeat whose reply was lost is not refused. */
const ANSWERS_REMEMBERED = 200;

/**
 * Answers a question with pictures: one request carries both, the answer closes
 * the question first, and the pictures follow as the thread's next message once
 * the agent has the answer. A refused answer sends no picture.
 *
 * Lives in `v1/teams` because it needs both `ChatService` and
 * `TeamExecutorService`.
 */
@Injectable()
export class AnswerImagesService {
  private readonly logger = new Logger(AnswerImagesService.name);
  /** Digest of each accepted answer, by run and request. */
  private readonly accepted = new Map<string, string>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly approvals: ApprovalRegistry,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly bus: AgentEventBus,
    private readonly notices: RunNoticeWriter,
    private readonly attachments: AttachmentStoreService,
  ) {}

  /** Accept the answer or throw; the same answer sent again is accepted once. */
  answer(
    runId: string,
    requestId: string,
    answer: string,
    images: SendMessageImage[],
    via: ActionVia,
  ): void {
    const key = `${runId}::${requestId}`;
    const digest = createHash('sha256')
      .update(JSON.stringify([answer, images]))
      .digest('hex');
    if (this.accepted.get(key) === digest) {
      return;
    }
    const asked = this.cardBehind(runId, requestId);
    if (asked === null) {
      throw questionClosed();
    }
    this.approvals.resolve(runId, requestId, true, answer, undefined, via);
    if (asked.handedOver === undefined) {
      throw questionClosed();
    }
    this.remember(key, digest);
    void this.send(asked.runId, images, asked.handedOver).catch(
      (err: unknown) =>
        this.logger.error(
          `run ${asked.runId} could not send an answer's pictures: ${messageOf(err)}`,
        ),
    );
  }

  /** The open request a card answers: the card itself, or the thread's own behind the manager's relay. */
  private cardBehind(runId: string, requestId: string): PendingApproval | null {
    const card = this.openCard(runId, requestId);
    if (card?.toolName !== HOST_THREAD_QUESTION_CARD) {
      return card;
    }
    const target = relayTargetOf(card.input);
    return target === null
      ? null
      : this.openCard(target.threadRunId, target.threadRequestId);
  }

  private openCard(runId: string, requestId: string): PendingApproval | null {
    return (
      this.approvals
        .listByRun(runId)
        .find((entry) => entry.requestId === requestId) ?? null
    );
  }

  private remember(key: string, digest: string): void {
    this.accepted.set(key, digest);
    const [oldest] = this.accepted.keys();
    if (this.accepted.size > ANSWERS_REMEMBERED && oldest !== undefined) {
      this.accepted.delete(oldest);
    }
  }

  private async send(
    runId: string,
    images: SendMessageImage[],
    handedOver: Promise<void>,
  ): Promise<void> {
    let stopped = false;
    const stops = this.bus
      .allStatuses()
      .pipe(
        filter(
          (event) => event.runId === runId && event.status === 'cancelled',
        ),
      )
      .subscribe(() => {
        stopped = true;
      });
    try {
      await handedOver;
      await this.sendUnless(() => stopped, runId, images);
    } finally {
      stops.unsubscribe();
    }
  }

  private async sendUnless(
    stopped: () => boolean,
    runId: string,
    images: SendMessageImage[],
  ): Promise<void> {
    for (let refusals = 0; ; refusals += 1) {
      const run = await this.runDao.getById(runId, this.em.fork());
      if (run === null) {
        return;
      }
      // The pictures would start the stopped thread again.
      if (stopped()) {
        await this.keepUnsent(runId, images);
        return;
      }
      try {
        if (run.teamId === null) {
          await this.chats.sendMessage(runId, '', images, {
            sparesQuestion: true,
          });
        } else {
          await this.executor.sendAnswerImages(runId, images);
        }
        return;
      } catch (err) {
        const code = err instanceof ConflictException ? err.errorCode : null;
        if (code !== 'RUN_BUSY' && code !== 'RUN_AWAITS_ANSWER') {
          await this.keepUnsent(runId, images, messageOf(err));
          return;
        }
        await this.nextChance(runId, code === 'RUN_BUSY' ? refusals : null);
      }
    }
  }

  /** The thread's turn ending; a busy one is also asked again on a timer, as its slot can come free without an event. */
  private async nextChance(
    runId: string,
    busyRefusals: number | null,
  ): Promise<void> {
    const ended: Observable<unknown> = this.bus
      .allStatuses()
      .pipe(
        filter(
          (event) =>
            event.runId === runId &&
            event.status !== null &&
            event.status !== 'running' &&
            event.status !== 'pending',
        ),
      );
    const delay =
      busyRefusals === null
        ? null
        : BUSY_RECHECKS_MS[
            Math.min(busyRefusals, BUSY_RECHECKS_MS.length - 1)
          ]!;
    await firstValueFrom(delay === null ? ended : race(ended, timer(delay)), {
      defaultValue: null,
    });
  }

  private keepUnsent(
    runId: string,
    images: SendMessageImage[],
    reason?: string,
  ): Promise<void> {
    return this.notices.notSent(
      runId,
      images.map((image) =>
        this.attachments.save(runId, image.mediaType, image.data),
      ),
      reason,
    );
  }
}

function questionClosed(): ConflictException {
  return new ConflictException(
    'QUESTION_CLOSED',
    'this question is no longer open',
  );
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
