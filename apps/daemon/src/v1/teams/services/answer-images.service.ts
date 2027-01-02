import { createHash } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnModuleInit,
} from '@nestjs/common';
import { ConflictException } from '@packages/common';
import {
  delay,
  filter,
  firstValueFrom,
  from,
  map,
  merge,
  type Observable,
  race,
  ReplaySubject,
  timer,
} from 'rxjs';

import {
  type ActionVia,
  HOST_THREAD_QUESTION_CARD,
  SEND_WITHDRAWN,
  type SendMessageImage,
  SINGLE_AGENT_NODE,
  type VerdictVia,
} from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { messageImagesSchema } from '../../agents/dto/chat.dto';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { AnswerOutbox } from '../../agents/services/answer-outbox.service';
import {
  ApprovalRegistry,
  type PendingApproval,
  type SpokenFor,
} from '../../agents/services/approval-registry';
import { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import { ChatService } from '../../agents/services/chat.service';
import { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import { relayTargetOf } from '../../agents/utils/thread-question-relay';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { TeamExecutorService } from './team-executor.service';

/** The waits between tries of pictures a run refuses RUN_BUSY; the last one repeats. */
export const BUSY_RECHECKS_MS = [300, 600, 1200, 2400, 5000];

/**
 * How long a stopping daemon waits for the pictures it still holds. With
 * `SHUTDOWN_DRAIN_MS` it must stay below the grace after which the app kills
 * the daemon (`SHUTDOWN_GRACE_MS`, apps/ui/src/main/daemon-supervisor.ts).
 */
export const QUIT_WAIT_MS = 1000;

/**
 * When a stopping daemon takes back a send that has not reached the agent,
 * which leaves the rest of `QUIT_WAIT_MS` to keep its pictures.
 */
export const QUIT_WITHDRAW_MS = 500;

/** How many answers are remembered, so a repeat whose reply was lost is not refused. */
const ANSWERS_REMEMBERED = 200;

export interface AnswerWithImages {
  text: string;
  images: SendMessageImage[];
  /** The answer as one message with its pictures reads, for when neither was sent. */
  unsentText?: string;
  /** What the user said to the manager that passes this answer on. */
  spoken?: SpokenFor;
}

export interface TakenAnswer {
  /** Settles once the agent has the answer; rejects where the machine of the chat did not take it. */
  handedOver: Promise<void>;
}

export interface CardVerdict {
  allow: boolean;
  answer?: string;
  optionId?: string;
}

/**
 * Answers a question in words, with any pictures pasted into it, in one request:
 * the answer closes the question first, and the pictures follow as the thread's
 * next message once the agent has the answer. A refused answer sends no picture.
 * An answer that is not sent keeps its pictures in its own message
 * ({@link AnswerOutbox}); ones whose answer went out, still waiting when Geniro
 * quits or updates, stay in the thread as a message of their own.
 *
 * Every other verdict on a card (`verdict`) is accepted here the same way, once.
 *
 * Lives in `v1/teams` because it needs both `ChatService` and
 * `TeamExecutorService`.
 */
@Injectable()
export class AnswerImagesService
  implements OnModuleInit, BeforeApplicationShutdown
{
  private readonly logger = new Logger(AnswerImagesService.name);
  /** Each accepted answer and what becomes of it, by run and request; one that was not taken after all is forgotten. */
  private readonly accepted = new Map<
    string,
    TakenAnswer & { digest: string }
  >();
  private readonly sends = new Set<Promise<void>>();
  /** Emits once the daemon begins to stop, to a later subscriber too. */
  private readonly quitting = new ReplaySubject<void>(1);

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly approvals: ApprovalRegistry,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly bus: AgentEventBus,
    private readonly notices: RunNoticeWriter,
    private readonly attachments: AttachmentStoreService,
    private readonly outbox: AnswerOutbox,
    private readonly acts: MachineActs,
    private readonly inbox: ThreadInboxService,
  ) {}

  onModuleInit(): void {
    this.acts.answers('answerCard', async (runId, { request, ...given }) => {
      const { allow, answer, images = [], unsentAnswer, userWords } = given;
      const spoken =
        userWords === undefined
          ? undefined
          : {
              userWords,
              ...(given.returned ? { returned: true as const } : {}),
            };
      if (
        answer !== undefined &&
        (images.length > 0 || userWords !== undefined)
      ) {
        this.answer(
          runId,
          request,
          {
            text: answer,
            images: messageImagesSchema.parse(images),
            unsentText: unsentAnswer,
            spoken,
          },
          userWords === undefined ? 'desktop' : 'manager',
        );
      } else {
        this.verdict(
          runId,
          request,
          { allow, answer, optionId: given.optionId },
          'desktop',
        );
      }
      return { taken: true };
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.quitting.next();
    await firstValueFrom(race(Promise.all(this.sends), timer(QUIT_WAIT_MS)));
  }

  /** Accept the answer or throw; the same answer sent again is accepted once. */
  answer(
    runId: string,
    requestId: string,
    { text, images, unsentText, spoken }: AnswerWithImages,
    via: VerdictVia,
  ): TakenAnswer {
    const key = `${runId}::${requestId}`;
    const digest = digestOf([text, images]);
    const earlier = this.accepted.get(key);
    if (earlier?.digest === digest) {
      return earlier;
    }
    const asked = this.cardBehind(runId, requestId);
    if (
      asked === null ||
      // One that runs elsewhere is asked there, when the answer comes.
      (spoken?.returned === true &&
        !this.acts.isElsewhere(asked.runId) &&
        !this.inbox.returnsQuestion(asked.runId))
    ) {
      throw questionClosed();
    }
    this.outbox.holdPictures(asked.runId, asked.requestId, images, unsentText);
    this.approvals.resolve(
      runId,
      requestId,
      true,
      text,
      undefined,
      via,
      spoken,
    );
    const { handedOver } = asked;
    if (handedOver === undefined) {
      this.outbox.takePictures(asked.runId, asked.requestId);
      throw questionClosed();
    }
    this.remember(key, digest, handedOver);
    // To a chat of another machine they went with the answer.
    if (images.length === 0 || this.acts.isElsewhere(asked.runId)) {
      return { handedOver };
    }
    const send = this.send(asked, images, handedOver)
      .catch((err: unknown) =>
        this.logger.error(
          `run ${asked.runId} could not send an answer's pictures: ${messageOf(err)}`,
        ),
      )
      .finally(() => this.sends.delete(send));
    this.sends.add(send);
    return { handedOver };
  }

  /** Accept the verdict or throw; the same one sent again is accepted once, a different one never replaces it. */
  verdict(
    runId: string,
    requestId: string,
    { allow, answer, optionId }: CardVerdict,
    via: ActionVia,
  ): void {
    const key = `${runId}::${requestId}`;
    const digest = digestOf({ allow, answer, optionId });
    if (this.accepted.get(key)?.digest === digest) {
      return;
    }
    if (this.approvals.waitsForMac(runId, requestId, allow, via)) {
      throw new ConflictException(
        'WAITS_FOR_MAC',
        'only the Mac can approve this',
      );
    }
    const asked = this.cardBehind(runId, requestId);
    if (asked === null) {
      throw requestClosed();
    }
    this.approvals.resolve(runId, requestId, allow, answer, optionId, via);
    if (asked.handedOver === undefined) {
      throw requestClosed();
    }
    this.remember(key, digest, asked.handedOver);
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

  private remember(
    key: string,
    digest: string,
    handedOver: Promise<void>,
  ): void {
    this.accepted.set(key, { digest, handedOver });
    handedOver.catch(() => {
      if (this.accepted.get(key)?.handedOver === handedOver) {
        this.accepted.delete(key);
      }
    });
    const [oldest] = this.accepted.keys();
    if (this.accepted.size > ANSWERS_REMEMBERED && oldest !== undefined) {
      this.accepted.delete(oldest);
    }
  }

  private async send(
    { runId, requestId, memberId }: PendingApproval,
    images: SendMessageImage[],
    handedOver: Promise<void>,
  ): Promise<void> {
    const claim = new PicturesClaim();
    const sent = this.sendOrKeep(runId, requestId, memberId, handedOver, claim);
    const withdrawn = await firstValueFrom(
      race(
        from(sent).pipe(map(() => false)),
        this.quitting.pipe(
          delay(QUIT_WITHDRAW_MS),
          filter(() => claim.withdraw()),
          map(() => true),
        ),
      ),
    );
    if (withdrawn) {
      await this.keepUnsent(runId, memberId, images);
    }
  }

  private async sendOrKeep(
    runId: string,
    requestId: string,
    memberId: string,
    handedOver: Promise<void>,
    claim: PicturesClaim,
  ): Promise<void> {
    let stopped = false;
    const stops = merge(
      this.quitting,
      this.bus
        .allStatuses()
        .pipe(
          filter(
            (event) => event.runId === runId && event.status === 'cancelled',
          ),
        ),
    ).subscribe(() => {
      stopped = true;
    });
    try {
      await firstValueFrom(race(handedOver, this.quitting));
      if (stopped) {
        claim.take();
        if (await this.outbox.keepPictures(runId, requestId)) {
          return;
        }
        claim.release();
      }
      const images = this.outbox.takePictures(runId, requestId);
      if (images !== null) {
        await this.sendUnless(() => stopped, runId, memberId, images, claim);
      }
    } finally {
      stops.unsubscribe();
    }
  }

  private async sendUnless(
    stopped: () => boolean,
    runId: string,
    memberId: string,
    images: SendMessageImage[],
    claim: PicturesClaim,
  ): Promise<void> {
    for (let refusals = 0; ; refusals += 1) {
      const run = await this.runDao.getById(runId, this.em.fork());
      if (run === null) {
        return;
      }
      // The pictures would start the stopped thread again, or a turn the quit cuts off.
      if (stopped()) {
        claim.take();
        await this.keepUnsent(runId, memberId, images);
        return;
      }
      try {
        if (run.teamId === null) {
          await this.chats.sendMessage(runId, '', images, {
            sparesQuestion: true,
            beforeHandOff: () => claim.take(),
          });
        } else {
          await this.executor.sendAnswerImages(
            runId,
            images,
            () => claim.take(),
            memberId,
          );
        }
        return;
      } catch (err) {
        const code = err instanceof ConflictException ? err.errorCode : null;
        if (code !== 'RUN_BUSY' && code !== 'RUN_AWAITS_ANSWER') {
          claim.take();
          await this.keepUnsent(runId, memberId, images, messageOf(err));
          return;
        }
        claim.release();
        await this.nextChance(runId, code === 'RUN_BUSY' ? refusals : null);
      }
    }
  }

  /** The thread's turn ending, or Geniro quitting; a busy one is also asked again on a timer, as its slot can come free without an event. */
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
    const chance = merge(ended, this.quitting);
    await firstValueFrom(delay === null ? chance : race(chance, timer(delay)), {
      defaultValue: null,
    });
  }

  private keepUnsent(
    runId: string,
    memberId: string,
    images: SendMessageImage[],
    reason?: string,
  ): Promise<void> {
    return this.notices.notSent(
      runId,
      images.map((image) =>
        this.attachments.save(runId, image.mediaType, image.data),
      ),
      reason,
      ...(memberId === SINGLE_AGENT_NODE ? [] : ['', undefined, memberId]),
    );
  }
}

/**
 * Whose the pictures are to deal with. Taken right before they reach the agent
 * or the thread, so a quit takes back only pictures that reached neither.
 */
class PicturesClaim {
  private state: 'open' | 'taken' | 'withdrawn' = 'open';

  take(): void {
    if (this.state === 'withdrawn') {
      throw new ConflictException(SEND_WITHDRAWN, 'Geniro is quitting');
    }
    this.state = 'taken';
  }

  release(): void {
    if (this.state === 'taken') {
      this.state = 'open';
    }
  }

  /** False when they are no longer to be taken back. */
  withdraw(): boolean {
    if (this.state === 'taken') {
      return false;
    }
    this.state = 'withdrawn';
    return true;
  }
}

function digestOf(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function questionClosed(): ConflictException {
  return new ConflictException(
    'QUESTION_CLOSED',
    'this question is no longer open',
  );
}

function requestClosed(): ConflictException {
  return new ConflictException(
    'QUESTION_CLOSED',
    'this request is no longer open',
  );
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
