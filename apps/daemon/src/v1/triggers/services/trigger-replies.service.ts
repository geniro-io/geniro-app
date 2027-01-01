import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import type { OwnFlowRow, OwnFlowWindow } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import type { OutsideReplyAnswer } from '../../agents/services/outside-reply.broker';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { cardIdsOf } from '../../agents/utils/answered-cards';
import { storedCardQuestions } from '../../agents/utils/card-questions';
import {
  asArray,
  asRecord,
  asString,
  parseJsonColumn,
} from '../../agents/utils/json-util';
import { messageText } from '../../agents/utils/message-preview';
import { isOwnTurnEnd } from '../../agents/utils/own-turn-end';
import { readRestartContinuation } from '../../agents/utils/run-restart-continuation';
import { redactSecrets } from '../../diagnostics/utils/redact';
import type { Run } from '../../runs/entity/run.entity';
import { isTerminalRunStatus } from '../../runs/runs.types';
import { TriggerThreadDao } from '../dao/trigger-thread.dao';
import { TriggerCard } from '../entity/trigger-card.entity';
import type { TriggerMessage } from '../entity/trigger-message.entity';
import type { TriggerThread } from '../entity/trigger-thread.entity';
import {
  type InboundMessage,
  SOURCE_NAME,
  type TriggerPort,
  TriggerPostError,
  type TriggerSource,
  type TriggerView,
  type WrittenMessage,
} from '../triggers.types';
import { everyRow } from '../utils/own-rows';
import { isWorking } from '../utils/trigger-start';
import {
  aboutView,
  answerInGeniro,
  partsOf,
  requestView,
} from '../utils/trigger-views';
import { TriggerGate } from './trigger-gate';
import { TriggerPorts } from './trigger-ports.registry';
import { TriggerSendersService } from './trigger-senders.service';
import { TriggersService } from './triggers.service';

const TURN_ENDS = ['turn_complete', 'turn_cancelled', 'error'] as const;
const FAILURE_MAX_CHARS = 500;
const QUOTE_MAX_CHARS = 300;
export const GO_ON = 'Write here to go on with the same chat.';
const TRY_AGAIN =
  'Write here to try again, or open the chat in Geniro to see what happened.';
export const NO_LONGER_NEEDED = 'No longer waits for an answer.';
/** Also said when it cannot be told where the user answered. */
const NOT_SHOWN: TriggerView = {
  kind: 'note',
  text: 'What came next is not shown here. Open the chat in Geniro to read it.',
};
const CUT_OFF: TriggerView = {
  kind: 'note',
  text: 'Geniro stopped here, and how far the agent got is not known. Look in Geniro, or write again.',
};
const HELD: TriggerView = {
  kind: 'note',
  text: 'Geniro stopped while the team was working. Write here to go on.',
};
/** The waits before a message that did not go out is tried again. */
const POST_RETRIES_MS = [2_000, 5_000, 15_000, 60_000];

/** Whom words of Geniro's own go to: a conversation, or the sender of a message that opened none. */
type Addressee = Pick<TriggerThread, 'source' | 'placeId' | 'rootId'> &
  (Pick<TriggerThread, 'id'> | Pick<InboundMessage, 'sender'>);

/** One of the user's own words to the chat: a message, or an answer given in words. */
interface Said {
  /** An answer closes a question of the agent's; a message asks for one. */
  message: boolean;
  /** Whether it is known to have been written at the source. */
  here: boolean;
  /** Whether whoever reads there waits to hear of it: they wrote it, or saw the question it answers. */
  awaited: boolean;
}

/** One turn as its end is told. */
interface EndedTurn {
  end: OwnFlowRow;
  /** Its words are those after this row. */
  from: number;
  newest: boolean;
  /** Whether the user wrote to it. */
  asked: boolean;
}

/**
 * What a chat has to tell where it was asked for. Nothing is queued: each call
 * compares what stands at the source with the chat's own rows, so what was
 * missed while the source was away goes out once it is back.
 *
 * Only what was asked for at the source alone is told there. That is read off
 * the rows, per turn: one the user wrote to in Geniro as well, or whose question
 * they answered there, is theirs alone. What was written here is what this
 * module kept, never what a row says of itself.
 * A turn is told by its last message alone; what the agent wrote before it
 * stays in the chat, and each message handed on says so ({@link triggerPrompt}).
 * An answer it wants told sooner it posts itself ({@link TriggerRepliesService.answerNow}).
 * A message whose answer was lost on the way is written again, so it can stand
 * there twice; none is dropped for that.
 */
@Injectable()
export class TriggerRepliesService {
  private readonly logger = new Logger(TriggerRepliesService.name);

  /** What the agent posted itself of the turn that runs. A restart forgets it, and its last message may then say it again. */
  private readonly postedEarly = new Map<string, Set<string>>();

  constructor(
    private readonly em: EntityManager,
    private readonly dao: TriggerThreadDao,
    private readonly ports: TriggerPorts,
    private readonly approvals: ApprovalRegistry,
    private readonly answers: ThreadAnswerService,
    private readonly runs: RunDao,
    private readonly items: ItemDao,
    private readonly triggers: TriggersService,
    private readonly gate: TriggerGate,
    private readonly senders: TriggerSendersService,
  ) {}

  /** Tell the turns that ended, close the cards nobody waits on, and show the ones somebody does. */
  async bringUpToDate(threadId: string): Promise<void> {
    const thread = await this.dao.read(threadId);
    const port = thread === null ? null : this.ports.of(thread.source);
    if (thread === null || thread.runId === null || port === null) {
      return;
    }
    const { runId } = thread;
    await this.closeSettled(thread, runId);
    if (!(await this.tellTurnEnds(thread, runId))) {
      return;
    }
    for (const entry of this.approvals.waitingOnUser(runId)) {
      await this.showCard(thread, runId, port, entry);
    }
  }

  /**
   * Write to a conversation; null when it or its connection is gone. Both are
   * asked right here: what is read before a post can take long enough for the
   * user to disconnect.
   */
  async tell(
    threadId: string,
    view: TriggerView,
  ): Promise<WrittenMessage | null> {
    const thread = await this.dao.read(threadId);
    return thread === null
      ? null
      : (this.ports.of(thread.source)?.post(thread, view) ?? null);
  }

  /** Post what the agent answers before its turn ends, and say what else it was asked there. */
  async answerNow(threadId: string, text: string): Promise<OutsideReplyAnswer> {
    const thread = await this.dao.read(threadId);
    if (thread === null || thread.runId === null) {
      return { status: 'refused', reason: 'this chat has no thread any more' };
    }
    const place = SOURCE_NAME[thread.source];
    if (await this.isElsewhere(thread, thread.runId)) {
      return {
        status: 'refused',
        reason:
          'the user wrote to this turn in Geniro as well, so it is answered there alone',
      };
    }
    for (const [index, view] of this.partsIn(thread.source, text).entries()) {
      const before =
        index === 0
          ? ''
          : `, and only its first ${index} message${index === 1 ? '' : 's'} went out`;
      try {
        if ((await this.tell(threadId, view)) === null) {
          return {
            status: 'refused',
            reason: `${place} is not connected${before}. Say it in the last message of your turn, which goes there once it is`,
          };
        }
      } catch (error) {
        return {
          status: 'refused',
          reason: `${place} did not take it (${messageOf(error)})${before}. Say it in the last message of your turn`,
        };
      }
    }
    const posted = this.postedEarly.get(threadId) ?? new Set();
    this.postedEarly.set(threadId, posted.add(asShown(text)));
    return {
      status: 'sent',
      place,
      asked: await this.askedSince(thread.runId, thread.repliedSeq),
    };
  }

  /** What the user asked of the turn that runs; nothing while none does. */
  async askedOfThisTurn({
    runId,
    repliedSeq,
  }: TriggerThread): Promise<string[]> {
    const run =
      runId === null ? null : await this.runs.getById(runId, this.em.fork());
    return run === null || !isWorking(run)
      ? []
      : this.askedSince(run.id, repliedSeq);
  }

  private async askedSince(runId: string, after: number): Promise<string[]> {
    const rows = await this.everyRow(
      [{ runId, kind: 'message', role: 'user' }],
      after,
    );
    return rows
      .filter(
        ({ payload }) =>
          cardIdsOf(asRecord(parseJsonColumn(payload))).length === 0,
      )
      .map((row) => {
        const words = oneLine(wordsIn(row));
        return words.length > QUOTE_MAX_CHARS
          ? `${words.slice(0, QUOTE_MAX_CHARS - 1)}…`
          : words;
      })
      .filter((words) => words !== '');
  }

  /** Close the cards nobody waits on any more. */
  private closeSettled(thread: TriggerThread, runId: string): Promise<void> {
    return this.gate.run(thread.source, async () => {
      for (const card of await this.dao.openCards(thread.id)) {
        if (!this.isPending(runId, card.requestId)) {
          await this.dao.closeCard(card.id, false);
          this.sayClosed(thread, card, NO_LONGER_NEEDED);
        }
      }
    });
  }

  private isPending(runId: string, requestId: string): boolean {
    return this.approvals
      .listByRun(runId)
      .some((entry) => entry.requestId === requestId);
  }

  /** Whether a request was answered with exactly these words, by what the chat's own rows say. */
  async wasAnsweredWith(
    { runId, requestId }: Pick<TriggerCard, 'runId' | 'requestId'>,
    text: string,
  ): Promise<boolean> {
    const rows = await this.items.rowsByPayloadId(
      runId,
      ['approval_verdict'],
      [requestId],
      undefined,
      this.em.fork(),
    );
    return rows.some(({ payload }) => verdictIn(payload)?.words === text);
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
        void this.rewrite(thread, messageId, closedView(card, text));
      }
    }
  }

  /** The conversation is forgotten: its open card stays at the source without its buttons. */
  sayForgotten(thread: TriggerThread, card: TriggerCard): void {
    const { messageId } = card;
    if (messageId !== null) {
      void this.rewriteBy(thread, (port) =>
        port.update(
          thread,
          messageId,
          closedView(card, 'Answer this one in Geniro.'),
        ),
      );
    }
  }

  /**
   * Whether the user wrote in Geniro to the turn that runs or ran last, so what
   * it says is theirs alone.
   */
  async isElsewhere(thread: TriggerThread, runId: string): Promise<boolean> {
    return !(await this.isAskedHere(thread, runId, thread.repliedSeq));
  }

  /** Whether all the user said to the chat between two rows was said at the source: only then may what the agent made of it be shown there. */
  async isAskedHere(
    thread: TriggerThread,
    runId: string,
    after: number,
    through = Infinity,
  ): Promise<boolean> {
    return askedHere(
      await this.saidBetween(
        thread,
        runId,
        after,
        Math.min(through, Number.MAX_SAFE_INTEGER - 1) + 1,
      ),
      thread.askedHere,
    );
  }

  /** Whether somebody at the source waits for the turn that runs or ran last. */
  async isAwaited(thread: TriggerThread, runId: string): Promise<boolean> {
    const said = await this.saidBetween(thread, runId, thread.repliedSeq);
    return said.length === 0
      ? thread.askedHere
      : said.some(({ awaited }) => awaited);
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

  /** Words of Geniro's own; null when they could not be written, or are nobody's there any more. Tried again while the source is only out of reach. */
  async say(to: Addressee, view: TriggerView): Promise<string | null> {
    try {
      return (
        (
          await this.patiently(to.source, async (port) =>
            (await this.stands(to)) ? port.post(to, view) : null,
          )
        )?.messageId ?? null
      );
    } catch (error) {
      this.logger.warn(`a message was not written: ${messageOf(error)}`);
      return null;
    }
  }

  /** Rewrite a message of Geniro's own; one that cannot be is left as it was. */
  rewrite(
    thread: TriggerThread,
    messageId: string,
    view: TriggerView,
  ): Promise<void> {
    return this.rewriteBy(thread, async (port) => {
      if (await this.stands(thread)) {
        await port.update(thread, messageId, view);
      }
    });
  }

  /** Whether the same owner still speaks there: another one's coming forgets every conversation of the last. */
  private async stands(to: Addressee): Promise<boolean> {
    return 'id' in to
      ? (await this.dao.read(to.id)) !== null
      : this.senders.admits(to.source, to.sender);
  }

  private async rewriteBy(
    { source }: TriggerThread,
    call: (port: TriggerPort) => Promise<void>,
  ): Promise<void> {
    try {
      await this.patiently(source, call);
    } catch (error) {
      this.logger.warn(`a message was not rewritten: ${messageOf(error)}`);
    }
  }

  /** Try again while the source is only out of reach, and give up with the connection: the next one may be another app's. */
  private async patiently<T>(
    source: TriggerSource,
    call: (port: TriggerPort) => Promise<T | null>,
  ): Promise<T | null> {
    const port = this.ports.of(source);
    for (const wait of [...POST_RETRIES_MS, null]) {
      if (port === null || this.ports.of(source) !== port) {
        return null;
      }
      try {
        return await call(port);
      } catch (error) {
        if (
          !(error instanceof TriggerPostError) ||
          !error.passing ||
          wait === null
        ) {
          throw error;
        }
        await new Promise((resolve) => {
          setTimeout(resolve, error.retryAfterMs ?? wait).unref();
        });
      }
    }
    return null;
  }

  /** Show a request that waits, once; one whose words were lost on the way is written again under the same id. */
  private async showCard(
    thread: TriggerThread,
    runId: string,
    port: TriggerPort,
    entry: PendingApproval,
  ): Promise<void> {
    const { requestId } = entry;
    const standing = await this.dao.cardOf(runId, requestId);
    if (standing?.open === true && standing.messageId !== null) {
      return;
    }
    const [row] = await this.items.rowsByPayloadId(
      runId,
      ['approval_request'],
      [requestId],
      undefined,
      this.em.fork(),
    );
    const now = (await this.dao.read(thread.id)) ?? thread;
    const said = await this.saidBetween(now, runId, now.repliedSeq, row?.seq);
    if (!askedHere(said, now.askedHere)) {
      return;
    }
    const id = standing?.id ?? randomUUID();
    const whole = requestView(
      id,
      entry,
      entry.question ? questionsIn(row?.payload) : [],
    );
    const view =
      port.fits(whole) && (await this.triggers.ofThread(thread)) !== null
        ? whole
        : answerInGeniro(entry.question);
    const kept = await this.gate.run(thread.source, async () => {
      if (
        !this.isPending(runId, requestId) ||
        (await this.dao.read(thread.id)) === null
      ) {
        return false;
      }
      if (standing === null) {
        await this.dao.addCard(
          Object.assign(new TriggerCard(), {
            id,
            threadId: thread.id,
            runId,
            requestId,
            about: aboutView(view),
            answerable: view.kind !== 'note',
          }),
        );
      } else if (!standing.open) {
        await this.dao.reopenCard(id);
      }
      return true;
    });
    const written = kept ? await this.tell(thread.id, view) : null;
    if (written !== null) {
      await this.dao.cardWritten(id, written);
    }
  }

  /** Tell each turn that ended since the last one told, in order. False when nobody is there to be told any more. */
  private async tellTurnEnds(
    thread: TriggerThread,
    runId: string,
  ): Promise<boolean> {
    const run = await this.runs.getById(runId, this.em.fork());
    if (run === null) {
      return true;
    }
    const held =
      readRestartContinuation(run.restartContinuation ?? null)?.held === true;
    const rows = await this.everyRow(
      TURN_ENDS.map((kind) => ({ runId, kind })),
      thread.repliedSeq,
    );
    const ends = rows.filter(
      (row, index) =>
        isOwnTurnEnd(row) &&
        // Work that goes on by itself did not end there; work that waits to be continued did.
        (!goesOn(row) || (held && index === rows.length - 1)),
    );
    const waits = this.approvals.listByRun(runId).length > 0;
    let { repliedSeq: from, askedHere: here } = thread;
    for (const [index, end] of ends.entries()) {
      const next = ends[index + 1]?.seq ?? Infinity;
      const newest = next === Infinity;
      const settled = newest
        ? held || (isTerminalRunStatus(run.status) && !waits)
        : rows.some(
            (row) => row.seq > end.seq && row.seq < next && !isOwnTurnEnd(row),
          );
      if (!settled) {
        continue;
      }
      const said = await this.saidBetween(thread, runId, from, end.seq);
      here = askedHere(said, here);
      const stoppedHere =
        end.kind === 'turn_cancelled' &&
        ((await this.dao.read(thread.id))?.stoppedBy ?? null) !== null;
      const closing = stoppedHere
        ? null
        : here
          ? await this.endingView(run, {
              end,
              from,
              newest,
              asked: said.length > 0,
            })
          : said.some(({ awaited }) => awaited)
            ? NOT_SHOWN
            : null;
      const unread =
        here && end.kind !== 'turn_cancelled'
          ? await this.unreadSince(thread, runId, from)
          : [];
      const posted = this.postedEarly.get(thread.id);
      const views: TriggerView[] = [
        ...(closing?.kind === 'answer'
          ? posted?.has(asShown(closing.text))
            ? []
            : this.partsIn(thread.source, closing.text)
          : closing === null
            ? []
            : [closing]),
        ...unread.map(({ text }): TriggerView => ({
          kind: 'note',
          text: `The agent finished before it read this. Write it again if it still counts: “${redactSecrets(text).slice(0, QUOTE_MAX_CHARS)}”`,
        })),
      ];
      for (const [index, view] of views.entries()) {
        const post = (): Promise<WrittenMessage | null> =>
          this.tell(thread.id, view);
        // Given up on, all of them would be written again from the first.
        const written =
          index === 0
            ? await post()
            : await this.patiently(thread.source, post);
        if (written === null) {
          return false;
        }
      }
      for (const { id } of unread) {
        await this.dao.move(id, 'delivered', 'failed', { reason: 'not read' });
      }
      from = end.seq;
      this.postedEarly.delete(thread.id);
      await this.dao.change(thread.id, {
        repliedSeq: from,
        askedHere: here,
        ...(here ? {} : { privateSeq: from }),
      });
    }
    return true;
  }

  /** The messages of this thread the agent's turn gave back unread, each told once. */
  private async unreadSince(
    { id }: TriggerThread,
    runId: string,
    after: number,
  ): Promise<TriggerMessage[]> {
    const returned = new Set(
      (await this.everyRow([{ runId, kind: 'system' }], after)).flatMap(
        ({ payload }) =>
          asArray(asRecord(parseJsonColumn(payload))?.unsentMessages),
      ),
    );
    if (returned.size === 0) {
      return [];
    }
    const unread: TriggerMessage[] = [];
    for (const message of await this.dao.messagesIn('delivered', id)) {
      const row = await this.items.userMessageByClientId(runId, message.id);
      if (
        row !== null &&
        returned.has(asRecord(parseJsonColumn(row.payload))?.deliveryId)
      ) {
        unread.push(message);
      }
    }
    return unread;
  }

  /** What the user said to the chat between two rows, answers to its questions included. */
  private async saidBetween(
    thread: TriggerThread,
    runId: string,
    after: number,
    before = Number.MAX_SAFE_INTEGER,
  ): Promise<Said[]> {
    const [messages, verdicts, kept] = await Promise.all([
      this.everyRow([{ runId, kind: 'message', role: 'user', before }], after),
      this.items.rowsOfKindsBetween(
        runId,
        ['approval_verdict'],
        after,
        before - 1,
        this.em.fork(),
      ),
      this.dao.saidHere(thread.id),
    ]);
    const answers = await this.answersIn(runId, verdicts);
    const ids = new Set(kept.messages.map(({ id }) => id));
    // A team's first message is written with its run and carries no id.
    const opening = kept.messages.find((message) => message.runId === runId);
    return [
      ...messages.flatMap(({ payload }, index) => {
        const fields = asRecord(parseJsonColumn(payload));
        const id = asString(fields?.clientMessageId);
        // Its words stand in the verdict before it.
        if (cardIdsOf(fields).length > 0) {
          return [];
        }
        const here =
          id === null
            ? after === -1 && index === 0 && fields?.text === opening?.text
            : ids.has(id);
        return [{ message: true, here, awaited: here }];
      }),
      ...answers.map((requestId) => ({
        message: false,
        here: kept.cards.get(requestId) === true,
        awaited: kept.cards.has(requestId),
      })),
    ];
  }

  /** The questions these verdicts answer. A secret one's row holds no words; a plain permission is no question. */
  private async answersIn(
    runId: string,
    verdicts: readonly Pick<OwnFlowRow, 'payload'>[],
  ): Promise<string[]> {
    const given = verdicts.flatMap(({ payload }) => verdictIn(payload) ?? []);
    const wordless = given.filter(
      ({ allow, words }) => allow && words === null,
    );
    const requests =
      wordless.length === 0
        ? []
        : await this.items.rowsByPayloadId(
            runId,
            ['approval_request'],
            wordless.map(({ requestId }) => requestId),
            undefined,
            this.em.fork(),
          );
    const secret = new Set(
      requests
        .filter(({ payload }) => questionsIn(payload).length > 0)
        .map(({ payload }) => asRecord(parseJsonColumn(payload))?.id),
    );
    return given
      .filter(({ requestId, words }) => words !== null || secret.has(requestId))
      .map(({ requestId }) => requestId);
  }

  /** One text in as many messages as it needs, masked before it is cut into them. */
  private partsIn(source: TriggerSource, text: string): TriggerView[] {
    const port = this.ports.of(source);
    return partsOf(
      redactSecrets(text),
      (part) => port === null || port.fits({ kind: 'answer', text: part }),
    )
      .filter((part) => part.trim() !== '')
      .map((part) => ({ kind: 'answer', text: part }));
  }

  /** The last thing the agent said between two rows. */
  private async lastWordsBetween(
    runId: string,
    after: number,
    before: number,
  ): Promise<string | undefined> {
    const [row] = await this.items.ownFlowRows(
      [
        {
          runId,
          kind: 'message',
          role: 'assistant',
          after,
          before,
          newest: 1,
        },
      ],
      this.em.fork(),
    );
    return row === undefined ? undefined : wordsIn(row) || undefined;
  }

  private everyRow(
    windows: readonly OwnFlowWindow[],
    after: number,
  ): Promise<OwnFlowRow[]> {
    return everyRow(this.items, this.em.fork(), windows, after);
  }

  /** Null when there is nothing to tell: a turn nobody wrote to that said nothing, or only answered geniro's reminder of an open stage. */
  private async endingView(
    { id: runId, status }: Run,
    { end, from, newest, asked }: EndedTurn,
  ): Promise<TriggerView | null> {
    if (goesOn(end)) {
      return HELD;
    }
    if (end.kind === 'turn_cancelled' || (newest && status === 'cancelled')) {
      return { kind: 'note', text: `Stopped in Geniro. ${GO_ON}` };
    }
    if (end.kind === 'error' || (newest && status === 'failed')) {
      const failure = asRecord(parseJsonColumn(end.payload));
      if (failure?.interrupted === true) {
        return CUT_OFF;
      }
      const why = failure?.message;
      return {
        kind: 'note',
        text:
          typeof why === 'string' && why.trim() !== ''
            ? `The agent stopped with an error: ${redactSecrets(why).slice(0, FAILURE_MAX_CHARS)}\n${TRY_AGAIN}`
            : `The agent stopped with an error. ${TRY_AGAIN}`,
      };
    }
    if (!asked && (await this.answers.wasOnlyReminded(runId, from, end.seq))) {
      return null;
    }
    const last = await this.lastWordsBetween(runId, from, end.seq);
    if (last === undefined) {
      return asked
        ? { kind: 'note', text: 'The agent finished without a message.' }
        : null;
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

/** A text without what nobody sees of it: indents and line breaks count, spaces at the end of a line do not. */
function asShown(text: string): string {
  return text.replace(/[^\S\n]+$/gm, '').trim();
}

/** A card without its buttons: what it was about, and what became of it. */
function closedView({ about }: TriggerCard, text: string): TriggerView {
  return { kind: 'note', text: about === '' ? text : `${about}\n${text}` };
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function wordsIn({ payload }: Pick<OwnFlowRow, 'payload'>): string {
  return messageText(payload)?.trim() ?? '';
}

/** Work a stop cut off that is taken up again rather than over. */
function goesOn({ payload }: Pick<OwnFlowRow, 'payload'>): boolean {
  return asRecord(parseJsonColumn(payload))?.continues === true;
}

/** What a request was answered with; no words for a plain yes or no, and for a secret. */
function verdictIn(
  payload: string,
): { requestId: string; allow: boolean; words: string | null } | null {
  const fields = asRecord(parseJsonColumn(payload));
  const requestId = asString(fields?.id);
  return requestId === null
    ? null
    : {
        requestId,
        allow: fields?.allow === true,
        words: asString(fields?.answer) || null,
      };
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
