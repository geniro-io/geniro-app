import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';

import { ItemDao } from '../../agents/dao/item.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { AnswerOutbox } from '../../agents/services/answer-outbox.service';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import { readCardOrigin } from '../../agents/utils/card-origin';
import { storedCardQuestions } from '../../agents/utils/card-questions';
import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import { ANSWERABILITY_KINDS } from '../../agents/utils/unanswerable';
import { MachineActs } from '../../machines/services/machine-acts.service';

interface Card {
  id: string;
  memberId: string;
  payload: Record<string, unknown>;
  /** The verdict its row got, once it was answered. */
  given?: PendingApproval['given'];
}

/**
 * The open cards of chats that work on other machines, standing among this
 * Geniro's own, so whoever relays or answers a card asks nowhere where its chat
 * works. An answer goes to the machine, and stands once it was taken there.
 */
@Injectable()
export class CopiedCards implements OnModuleInit {
  /** By chat, the ids of the cards put up for it. */
  private readonly shown = new Map<string, Set<string>>();
  /** Answered here, with no row of it in the copy yet. */
  private readonly answered = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly items: ItemDao,
    private readonly approvals: ApprovalRegistry,
    private readonly outbox: AnswerOutbox,
    private readonly acts: MachineActs,
    private readonly bus: AgentEventBus,
  ) {}

  onModuleInit(): void {
    this.bus.allDeleted().subscribe((runId) => this.forget(runId));
  }

  /** Puts up what the copy's rows leave open, and takes down the rest. Answers whether anything changed. */
  async refresh(runId: string, isAwaited: boolean): Promise<boolean> {
    const shown = this.shown.get(runId) ?? new Set<string>();
    if (!isAwaited && shown.size === 0) {
      return false;
    }
    const cards = await this.cardsOf(runId);
    let changed = false;
    for (const id of [...shown]) {
      const card = cards.get(id);
      if (!isAwaited || card === undefined || card.given !== undefined) {
        this.answered.delete(keyOf(runId, id));
        this.takeDown(runId, id, card?.given);
        shown.delete(id);
        changed = true;
      }
    }
    for (const card of isAwaited ? cards.values() : []) {
      if (
        card.given === undefined &&
        !this.answered.has(keyOf(runId, card.id)) &&
        !this.isUp(runId, card.id)
      ) {
        this.approvals.track(this.entryOf(runId, card));
        shown.add(card.id);
        changed = true;
      }
    }
    this.shown.set(runId, shown);
    return changed;
  }

  forget(runId: string): void {
    for (const id of this.shown.get(runId) ?? []) {
      this.answered.delete(keyOf(runId, id));
      this.takeDown(runId, id);
    }
    this.shown.delete(runId);
  }

  private isUp(runId: string, id: string): boolean {
    return this.approvals
      .listByRun(runId)
      .some(({ requestId }) => requestId === id);
  }

  private takeDown(
    runId: string,
    id: string,
    given?: PendingApproval['given'],
  ): void {
    const entry = this.approvals.abandon(runId, id);
    if (entry !== null && given !== undefined) {
      entry.given = given;
      entry.handedOver = Promise.resolve();
    }
  }

  private entryOf(
    runId: string,
    { id, memberId, payload }: Card,
  ): PendingApproval {
    return {
      runId,
      memberId,
      requestId: id,
      toolName: typeof payload.toolName === 'string' ? payload.toolName : '',
      input: payload.input,
      question: storedCardQuestions(payload.questions).length > 0,
      origin: readCardOrigin(payload.cardOrigin),
      respond: (allow, answer, optionId) => {
        const taken = this.send(runId, id, allow, answer, optionId);
        // Whoever waits for it hears of the failure; nobody has to.
        taken.catch(() => undefined);
        return taken;
      },
    };
  }

  private async send(
    runId: string,
    request: string,
    allow: boolean,
    answer?: string,
    optionId?: string,
  ): Promise<void> {
    const { images, text: unsentText } = this.outbox.takeHeld(
      runId,
      request,
    ) ?? {
      images: [],
    };
    const spoken = this.approvals.passedOnWith(runId, request);
    this.answered.add(keyOf(runId, request));
    try {
      await this.acts.ask(runId, {
        kind: 'answerCard',
        request,
        allow,
        ...(answer === undefined ? {} : { answer }),
        ...(optionId === undefined ? {} : { optionId }),
        ...(images.length === 0 ? {} : { images }),
        ...(unsentText === undefined ? {} : { unsentAnswer: unsentText }),
        ...spoken,
      });
    } catch (error) {
      this.answered.delete(keyOf(runId, request));
      this.outbox.tellLost(runId, request, 'not-delivered');
      throw error;
    }
  }

  /** Every card of the chat by its id, by its last row: a CLI may use an id again. */
  private async cardsOf(runId: string): Promise<Map<string, Card>> {
    const cards = new Map<string, Card>();
    for (const row of await this.items.rowsOfKinds(
      runId,
      ANSWERABILITY_KINDS,
      undefined,
      this.em.fork(),
    )) {
      const payload = asRecord(parseJsonColumn(row.payload));
      const id = payload?.id;
      if (payload === null || typeof id !== 'string') {
        continue;
      }
      if (row.kind === 'approval_request') {
        cards.set(id, { id, memberId: row.memberId ?? '', payload });
        continue;
      }
      const card = cards.get(id);
      if (card !== undefined && row.kind === 'approval_verdict') {
        card.given = {
          allow: payload.allow === true,
          ...(typeof payload.answer === 'string'
            ? { answer: payload.answer }
            : {}),
          ...(typeof payload.userWords === 'string'
            ? {
                userWords: payload.userWords,
                ...(payload.returned === true ? { returned: true } : {}),
              }
            : {}),
        };
      } else {
        cards.delete(id);
      }
    }
    return cards;
  }
}

function keyOf(runId: string, card: string): string {
  return `${runId}\n${card}`;
}
