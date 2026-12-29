import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import type { OwnFlowRow } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { storedCardQuestions } from '../../agents/utils/card-questions';
import {
  asArray,
  asRecord,
  parseJsonColumn,
} from '../../agents/utils/json-util';
import { messageText } from '../../agents/utils/message-preview';
import { isOwnTurnEnd } from '../../agents/utils/own-turn-end';
import { redactSecrets } from '../../diagnostics/utils/redact';
import type { Run } from '../../runs/entity/run.entity';
import { isTerminalRunStatus } from '../../runs/runs.types';
import { TriggerThreadDao } from '../dao/trigger-thread.dao';
import { TriggerCard } from '../entity/trigger-card.entity';
import { TRIGGER_START_PREFIX } from '../entity/trigger-message.entity';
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
import { TriggersService } from './triggers.service';

const TURN_ENDS = ['turn_complete', 'turn_cancelled', 'error'] as const;
/** How many turn ends or messages are dealt with in one go; the rest waits for the next. */
const ROWS_READ = 200;
const FAILURE_MAX_CHARS = 500;
export const NO_LONGER_NEEDED = 'Answered in Geniro, or no longer needed.';
const ANSWERED_IN_GENIRO: TriggerView = {
  kind: 'note',
  text: 'You went on with this chat in Geniro, so the answer is there.',
};
/** The waits before a message that did not go out is tried again. */
const POST_RETRIES_MS = [2_000, 5_000, 15_000, 60_000];

interface Words {
  seq: number;
  text: string;
}

/** One turn as its end is told. */
interface TurnWords {
  /** Whether the user wrote to it. */
  asked: boolean;
  words: readonly string[];
  /**
   * Whether `words` answer more than one turn: messages the agent took at once
   * can all be answered before the first of the turns ends.
   */
  several: boolean;
}

/** One of the user's own messages to the chat. */
interface Said {
  seq: number;
  /** Whether it was written at the source. */
  here: boolean;
}

/**
 * What a chat has to tell where it was asked for. Nothing is queued: each call
 * compares what stands at the source with the chat's own rows, so what was
 * missed while the source was away goes out once it is back.
 *
 * Only what was asked for at the source alone is told there. That is read off
 * the rows, per turn: one the user wrote to in Geniro as well is theirs alone.
 * A message whose answer was lost on the way is written again, so it can stand
 * there twice; none is dropped for that.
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
    private readonly triggers: TriggersService,
  ) {}

  /** Tell the turns that ended, close the cards nobody waits on, and show the ones somebody does. */
  async bringUpToDate(threadId: string): Promise<void> {
    const thread = await this.dao.read(threadId);
    const port = thread === null ? null : this.ports.of(thread.source);
    if (thread === null || thread.runId === null || port === null) {
      return;
    }
    const { runId } = thread;
    const pending = this.approvals.listByRun(runId);
    const shown = await this.dao.openCards(thread.id);
    for (const card of shown) {
      if (!pending.some(({ requestId }) => requestId === card.requestId)) {
        await this.closeCard(thread, card, NO_LONGER_NEEDED);
      }
    }
    await this.tellTurnEnds(thread, runId, port, pending.length > 0);
    for (const entry of pending) {
      const card =
        shown.find(({ requestId }) => requestId === entry.requestId) ?? null;
      if (card === null || card.messageId === null) {
        await this.showCard(thread, runId, port, entry, card);
      }
    }
  }

  /** False when somebody else closed it. The source hears of it later, by itself. */
  async closeCard(
    thread: TriggerThread,
    card: TriggerCard,
    text: string,
    /** The message a press came from, when the card was written twice. */
    pressed: string | null = null,
  ): Promise<boolean> {
    if (!(await this.dao.closeCard(card.id))) {
      return false;
    }
    this.sayClosed(thread, card, text, pressed);
    return true;
  }

  /** Put the outcome in the place of a closed card's buttons. */
  sayClosed(
    thread: TriggerThread,
    card: TriggerCard,
    text: string,
    pressed: string | null = null,
  ): void {
    for (const messageId of new Set([card.messageId, pressed])) {
      if (messageId !== null) {
        void this.rewrite(thread, messageId, {
          kind: 'note',
          text: card.about === '' ? text : `${card.about}\n${text}`,
        });
      }
    }
  }

  /**
   * Whether the user wrote in Geniro to the turn that runs or ran last, so what
   * it says is theirs alone.
   */
  async isElsewhere(thread: TriggerThread, runId: string): Promise<boolean> {
    return !askedHere(
      await this.saidSince(thread, runId, thread.repliedSeq),
      thread.askedHere,
    );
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
    return questionsIn(row?.payload);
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
        setTimeout(resolve, error.retryAfterMs ?? wait).unref();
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
    written: TriggerCard | null,
  ): Promise<void> {
    const [row] = await this.items.rowsByPayloadId(
      runId,
      ['approval_request'],
      [entry.requestId],
      undefined,
      this.em.fork(),
    );
    const now = (await this.dao.read(thread.id)) ?? thread;
    const said = await this.saidSince(now, runId, now.repliedSeq, row?.seq);
    if (!askedHere(said, now.askedHere)) {
      return;
    }
    const id = written?.id ?? randomUUID();
    const whole = requestView(
      id,
      entry,
      entry.question ? questionsIn(row?.payload) : [],
    );
    const view =
      port.fits(whole) && (await this.triggers.ofThread(thread)) !== null
        ? whole
        : ANSWER_IN_GENIRO;
    if (written === null) {
      await this.dao.addCard(
        Object.assign(new TriggerCard(), {
          id,
          threadId: thread.id,
          runId,
          requestId: entry.requestId,
          about: aboutView(view),
          answerable: view.kind !== 'note',
        }),
      );
    }
    await this.dao.cardWritten(id, await port.post(thread, view));
  }

  /** Tell each turn that ended since the last one told, in order. */
  private async tellTurnEnds(
    thread: TriggerThread,
    runId: string,
    port: TriggerPort,
    waits: boolean,
  ): Promise<void> {
    const em = this.em.fork();
    const run = await this.runs.getById(runId, em);
    if (run === null) {
      return;
    }
    const rows = (
      await this.items.ownFlowRows(
        TURN_ENDS.map((kind) => ({
          runId,
          kind,
          after: thread.repliedSeq,
          oldest: ROWS_READ,
        })),
        em,
      )
    ).sort((a, b) => a.seq - b.seq);
    const ends = rows.filter(isOwnTurnEnd);
    if (ends.length === 0) {
      return;
    }
    const words = await this.wordsSince(runId, thread.repliedSeq);
    const messages = await this.saidSince(thread, runId, thread.repliedSeq);
    // Ends the next one follows with nothing said between: that one's answer came before them.
    const doubled = ends
      .filter(
        ({ seq }, index) =>
          ends[index + 1]?.kind === 'turn_complete' &&
          ![...words, ...messages].some(
            (row) => row.seq > seq && row.seq < ends[index + 1]!.seq,
          ),
      )
      .map(({ seq }) => seq);
    let { repliedSeq: from, askedHere: here } = thread;
    for (const [index, end] of ends.entries()) {
      const next = ends[index + 1]?.seq ?? Infinity;
      const newest = next === Infinity;
      const settled = newest
        ? (isTerminalRunStatus(run.status) && !waits) ||
          (run.teamId === null &&
            (await this.saidSince(thread, runId, end.seq)).length > 0)
        : run.teamId === null ||
          rows.some(
            (row) => row.seq > end.seq && row.seq < next && !isOwnTurnEnd(row),
          );
      if (!settled) {
        continue;
      }
      const said = await this.saidSince(thread, runId, from, end.seq);
      here = askedHere(said, here);
      const view = here
        ? await this.endingView(run, end, newest, {
            asked: said.length > 0,
            words: words
              .filter(({ seq }) => seq > from && seq < end.seq)
              .map(({ text }) => text),
            several: doubled.some((seq) => seq > from),
          })
        : said.some((message) => message.here)
          ? ANSWERED_IN_GENIRO
          : null;
      if (view !== null) {
        await port.post(thread, view);
      }
      from = end.seq;
      await this.dao.change(thread.id, { repliedSeq: from, askedHere: here });
    }
  }

  /** What the user wrote to the chat after `from`, an answer to a card aside. */
  private async saidSince(
    thread: TriggerThread,
    runId: string,
    from: number,
    through = Infinity,
  ): Promise<Said[]> {
    const em = this.em.fork();
    const rows = await this.items.ownFlowRows(
      [
        {
          runId,
          kind: 'message',
          role: 'user',
          after: from,
          oldest: ROWS_READ,
          ...(through === Infinity ? {} : { before: through }),
        },
      ],
      em,
    );
    // A team's first message is written with its run and carries no id.
    const opening =
      from === -1 &&
      (await this.runs.getById(runId, em))?.teamId !== null &&
      thread.runId === runId
        ? rows[0]?.seq
        : undefined;
    return rows.flatMap(({ seq, payload }) => {
      const fields = asRecord(parseJsonColumn(payload));
      return asArray(fields?.cardIds).length > 0
        ? []
        : [
            {
              seq,
              here:
                seq === opening ||
                String(fields?.clientMessageId ?? '').startsWith(
                  TRIGGER_START_PREFIX,
                ),
            },
          ];
    });
  }

  /** Null when there is nothing to tell: a turn nobody wrote to that said nothing. */
  private async endingView(
    { id: runId, status }: Run,
    end: OwnFlowRow,
    newest: boolean,
    { asked, words, several }: TurnWords,
  ): Promise<TriggerView | null> {
    if (end.kind === 'turn_cancelled' || (newest && status === 'cancelled')) {
      return { kind: 'note', text: 'Stopped in Geniro.' };
    }
    if (end.kind === 'error' || (newest && status === 'failed')) {
      const why = asRecord(parseJsonColumn(end.payload))?.message;
      return {
        kind: 'note',
        text:
          typeof why === 'string' && why.trim() !== ''
            ? `The agent stopped with an error: ${redactSecrets(why).slice(0, FAILURE_MAX_CHARS)}`
            : 'The agent stopped with an error. Open the chat in Geniro to see it.',
      };
    }
    const last = words.at(-1);
    if (last === undefined) {
      return asked
        ? { kind: 'note', text: 'The agent finished without a message.' }
        : null;
    }
    if (several) {
      return { kind: 'answer', text: words.join('\n\n') };
    }
    if (newest) {
      const { text, quiet } = await this.answers.endingOf(runId, Infinity);
      // Read of the chat as it stands: a turn begun meanwhile would be told as this one.
      if (await this.isStillLast(runId, end.seq)) {
        return quiet ? null : { kind: 'answer', text: text ?? last };
      }
    }
    return { kind: 'answer', text: last };
  }

  /** What the agent said after a row, in order, the newest of it. */
  private async wordsSince(runId: string, after: number): Promise<Words[]> {
    const rows = await this.items.ownFlowRows(
      [{ runId, kind: 'message', role: 'assistant', after, newest: ROWS_READ }],
      this.em.fork(),
    );
    return rows
      .map(({ seq, payload }) => ({ seq, text: messageText(payload) ?? '' }))
      .filter(({ text }) => text.trim() !== '')
      .sort((a, b) => a.seq - b.seq);
  }

  private async isStillLast(runId: string, end: number): Promise<boolean> {
    const later = await this.items.ownFlowRows(
      [
        { runId, kind: 'message', role: 'user', after: end },
        { runId, kind: 'message', role: 'assistant', after: end },
      ],
      this.em.fork(),
    );
    return later.length === 0;
  }
}

/** Whether a turn the user wrote `said` to was asked for at the source alone. */
function askedHere(said: readonly Said[], before: boolean): boolean {
  return said.length === 0 ? before : said.every(({ here }) => here);
}

function questionsIn(
  payload: string | undefined,
): ReturnType<typeof storedCardQuestions> {
  return payload === undefined
    ? []
    : storedCardQuestions(asRecord(parseJsonColumn(payload))?.questions);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
