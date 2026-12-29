import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { storedCardQuestions } from '../../agents/utils/card-questions';
import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import { redactSecrets } from '../../diagnostics/utils/redact';
import { isTerminalRunStatus } from '../../runs/runs.types';
import { TriggerThreadDao } from '../dao/trigger-thread.dao';
import { TriggerCard } from '../entity/trigger-card.entity';
import type { TriggerThread } from '../entity/trigger-thread.entity';
import {
  type TriggerPort,
  TriggerPostError,
  type TriggerView,
} from '../triggers.types';
import {
  aboutView,
  ANSWER_IN_GENIRO,
  requestView,
} from '../utils/trigger-views';
import { TriggerPorts } from './trigger-ports.registry';

const TURN_ENDS = ['turn_complete', 'turn_cancelled', 'error'] as const;
const FAILURE_MAX_CHARS = 500;
/** The waits before a message that did not go out is tried again. */
const POST_RETRIES_MS = [2_000, 5_000, 15_000, 60_000];

/**
 * What a chat has to tell where it was asked for. Nothing is queued: each
 * call compares what stands at the source with what stands in Geniro, so what
 * was missed while the source was away goes out once it is back.
 */
@Injectable()
export class TriggerRepliesService {
  private readonly logger = new Logger(TriggerRepliesService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly dao: TriggerThreadDao,
    private readonly ports: TriggerPorts,
    private readonly approvals: ApprovalRegistry,
    private readonly answers: ThreadAnswerService,
    private readonly runs: RunDao,
    private readonly items: ItemDao,
  ) {}

  /** Close the cards nobody waits on, show the ones somebody does, and tell a turn that ended. */
  async bringUpToDate(threadId: string): Promise<void> {
    const thread = await this.dao.read(threadId);
    const port = thread === null ? null : this.ports.of(thread.source);
    if (thread === null || thread.runId === null || port === null) {
      return;
    }
    const pending = this.approvals.listByRun(thread.runId);
    const shown = await this.dao.openCards(thread.id);
    for (const card of shown) {
      if (!pending.some(({ requestId }) => requestId === card.requestId)) {
        await this.closeCard(
          thread,
          card,
          'Answered in Geniro, or no longer needed.',
        );
      }
    }
    if (!thread.following) {
      return;
    }
    for (const entry of pending) {
      if (!shown.some(({ requestId }) => requestId === entry.requestId)) {
        await this.showCard(thread, thread.runId, port, entry);
      }
    }
    if (pending.length === 0) {
      await this.tellTurnEnd(thread, thread.runId, port);
    }
  }

  async closeCard(
    thread: TriggerThread,
    card: TriggerCard,
    text: string,
  ): Promise<void> {
    await this.dao.closeCard(card.id);
    await this.rewrite(thread, card.messageId, {
      kind: 'note',
      text: card.about === '' ? text : `${card.about}\n${text}`,
    });
  }

  /** The questions a card of the run asks, as they were stored. */
  async questionsOf(
    runId: string,
    requestId: string,
  ): Promise<ReturnType<typeof storedCardQuestions>> {
    const [row] = await this.items.rowsByPayloadId(
      runId,
      ['approval_request'],
      [requestId],
      undefined,
      this.em.fork(),
    );
    return row === undefined
      ? []
      : storedCardQuestions(asRecord(parseJsonColumn(row.payload))?.questions);
  }

  /** Words of Geniro's own; null when they could not be written. Tried again while the source is only out of reach. */
  async say(
    thread: Pick<TriggerThread, 'source' | 'placeId' | 'rootId'>,
    view: TriggerView,
    retries = POST_RETRIES_MS,
  ): Promise<string | null> {
    const port = this.ports.of(thread.source);
    try {
      return port === null ? null : await port.post(thread, view);
    } catch (error) {
      const [wait, ...later] = retries;
      if (
        !(error instanceof TriggerPostError) ||
        !error.passing ||
        wait === undefined
      ) {
        this.logger.warn(`a message was not written: ${messageOf(error)}`);
        return null;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, wait).unref();
      });
      return this.say(thread, view, later);
    }
  }

  /** Rewrite a message of Geniro's own; one that cannot be is left as it was. */
  async rewrite(
    thread: TriggerThread,
    messageId: string,
    view: TriggerView,
  ): Promise<void> {
    try {
      await this.ports.of(thread.source)?.update(thread, messageId, view);
    } catch (error) {
      this.logger.warn(`a message was not rewritten: ${messageOf(error)}`);
    }
  }

  private async showCard(
    thread: TriggerThread,
    runId: string,
    port: TriggerPort,
    entry: PendingApproval,
  ): Promise<void> {
    const id = randomUUID();
    const whole = requestView(
      id,
      entry,
      entry.question ? await this.questionsOf(runId, entry.requestId) : [],
    );
    const view = port.fits(whole) ? whole : ANSWER_IN_GENIRO;
    await this.dao.addCard(
      Object.assign(new TriggerCard(), {
        id,
        threadId: thread.id,
        runId,
        requestId: entry.requestId,
        messageId: await port.post(thread, view),
        about: aboutView(view),
        answerable: view.kind !== 'note',
      }),
    );
  }

  private async tellTurnEnd(
    thread: TriggerThread,
    runId: string,
    port: TriggerPort,
  ): Promise<void> {
    const em = this.em.fork();
    const run = await this.runs.holdFactsOf(runId, em);
    if (run === null || !isTerminalRunStatus(run.status)) {
      return;
    }
    const [end] = await this.items.newestRowsOfKinds(runId, TURN_ENDS, 1, em);
    if (end === undefined || end.seq <= thread.repliedSeq) {
      return;
    }
    const view = await this.endingView(runId, run.status, end.payload);
    if (view !== null) {
      await port.post(thread, view);
    }
    await this.dao.change(thread.id, { repliedSeq: end.seq });
  }

  private async endingView(
    runId: string,
    status: string,
    payload: string,
  ): Promise<TriggerView | null> {
    if (status === 'cancelled') {
      return { kind: 'note', text: 'Stopped in Geniro.' };
    }
    if (status === 'failed') {
      const why = asRecord(parseJsonColumn(payload))?.message;
      return {
        kind: 'note',
        text:
          typeof why === 'string' && why.trim() !== ''
            ? `The agent stopped with an error: ${redactSecrets(why).slice(0, FAILURE_MAX_CHARS)}`
            : 'The agent stopped with an error. Open the chat in Geniro to see it.',
      };
    }
    const { text, quiet } = await this.answers.endingOf(runId, Infinity);
    if (quiet) {
      return null;
    }
    return text === null
      ? { kind: 'note', text: 'The agent finished without a message.' }
      : { kind: 'answer', text };
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
