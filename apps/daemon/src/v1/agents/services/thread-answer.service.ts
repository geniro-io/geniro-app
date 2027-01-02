import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import { redactSecrets } from '../../diagnostics/utils/redact';
import type {
  AnswerMessage,
  OwnFlowRow,
  OwnFlowWindow,
  ThreadAnswer,
} from '../chat.types';
import { AnswerMessageSchema } from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { asRecord, asString, parseJsonColumn } from '../utils/json-util';
import { managerReplyKeyOf } from '../utils/manager-reply';
import { messageText } from '../utils/message-preview';
import { isOwnTurnEnd } from '../utils/own-turn-end';
import {
  type AgentMessage,
  finalMessageOf,
  foldThreadTail,
  onlyReminded,
  type ThreadTailReading,
  WAKE_ROW_KINDS,
  wakeKindOf,
  wakesIn,
} from '../utils/thread-answer';

/** How far back a thread is read for its answer. */
interface ReadDepth {
  messages: number;
  /** Tool calls and wakes beside them; a stretch holding more is work. */
  calls: number;
}
const FIRST_READ: ReadDepth = { messages: 24, calls: 120 };
/** For a thread whose whole first read is geniro's wakes, such as a monitor printing for hours. */
const DEEP_READ: ReadDepth = { messages: 300, calls: 1200 };
/** How many turn ends after an outcome are looked at for one that brought news. */
const TURN_ENDS_READ = 24;
/** How many marks made since the user last wrote are looked at for one that names a message. */
const MARKS_READ = 4;
/** How many of a thread's newest marks are looked at for one that answers a message from the manager's chat. */
const REPLY_MARKS_READ = 24;
/** How many of the user's newest messages are looked at for the ones those marks name. */
const REPLIES_READ = 50;
/** How many rows of one kind between a mark and its turn's end are read for the message it names. */
const MARKED_TURN_ROWS = 8;
/** A notification shows a line of it; the rest would only weigh on every announce. */
const NOTICE_MAX_CHARS = 2000;
/** How many threads' newest stretches are kept; a finished thread's never changes. */
const READINGS_KEPT = 600;

const NOTHING_SAID: ThreadEnding = {
  text: null,
  quiet: false,
  answered: false,
};

const TURN_END_KINDS = ['turn_complete', 'turn_cancelled', 'error'] as const;

interface ThreadReading extends ThreadTailReading {
  answer: ThreadAnswer | null;
  /** The agent said its work is done since the user last wrote. */
  declared: boolean;
  /** The user's newest message. */
  userSeq: number | null;
  /** The agent's newest word: a message, or a mark that names one. */
  spokeAt: number;
  /** The standing mark; null when nothing is marked. */
  markedAt: number | null;
}

interface Mark {
  seq: number;
  message: AnswerMessage;
}

interface Head {
  userSeq: number | null;
  /** In seq order. */
  marks: Mark[];
  messages: AgentMessage[];
}

/** A message named as the answer to one the user wrote from the manager's chat. */
export interface NamedReply extends AgentMessage {
  markedAt: number;
  asked: { text: string; at: Date };
}

/** A mark whose message is written, and that message. */
interface NamedMark {
  seq: number;
  message: AgentMessage;
}

/** What a thread's newest turn ended with, for whoever is not looking at it. */
export interface ThreadEnding {
  /** What that turn said; null when it said nothing or could not be read. */
  text: string | null;
  /** The turn brought the user nothing new, so its end is no news either. */
  quiet: boolean;
  /** The agent had said its work is done, so a command still running is not what it waits for. */
  answered: boolean;
}

function endsTurn(row: OwnFlowRow): boolean {
  return (
    (TURN_END_KINDS as readonly string[]).includes(row.kind) &&
    isOwnTurnEnd(row)
  );
}

function isWakeRow(row: OwnFlowRow): boolean {
  return (WAKE_ROW_KINDS as readonly string[]).includes(row.kind);
}

function markOf(row: OwnFlowRow): Mark[] {
  const message = AnswerMessageSchema.safeParse(
    asRecord(parseJsonColumn(row.payload))?.message,
  );
  return message.success ? [{ seq: row.seq, message: message.data }] : [];
}

function spoken(row: OwnFlowRow): AgentMessage[] {
  const text = messageText(row.payload)?.trim() ?? '';
  return text === '' ? [] : [{ seq: row.seq, text }];
}

/** Where the stretch worth reading begins: the user's newest message, when the agent answered it. */
function tailStart({ userSeq, messages }: Head): number {
  return userSeq !== null && userSeq < (messages.at(-1)?.seq ?? -1)
    ? userSeq
    : -1;
}

/**
 * What a turn that began after `from` ended with: the thread's answer, or the
 * news it brought under an answer given before it. Null when it said nothing,
 * so an earlier turn's words are never told as its own.
 */
function wordsSince(reading: ThreadReading, from: number): string | null {
  const { answer, fresh, markedAt } = reading;
  if (answer === null || reading.spokeAt <= from) {
    return null;
  }
  return answer.later !== null &&
    fresh !== null &&
    fresh.seq > from &&
    markedAt !== null &&
    markedAt <= from
    ? answer.later
    : answer.text;
}

function byRun(rows: readonly OwnFlowRow[]): Map<string, OwnFlowRow[]> {
  const grouped = new Map<string, OwnFlowRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.runId);
    if (list === undefined) {
      grouped.set(row.runId, [row]);
    } else {
      list.push(row);
    }
  }
  return grouped;
}

/**
 * What a thread answered the user: the message its agent marked with
 * `record_outcome`, else the newest one that carries news. The one reading
 * behind a finished thread's card, its Done row, its notification and what the
 * command center's manager is told, so no two of them show different words.
 *
 * Read off the stored rows every time, in windows bounded per thread, so a
 * thread that finished before marks existed reads the same way.
 */
@Injectable()
export class ThreadAnswerService {
  private readonly logger = new Logger(ThreadAnswerService.name);
  /** Each thread's reading, through the newest row it had when it was read. */
  private readonly readings = new Map<
    string,
    { throughSeq: number; reading: ThreadReading }
  >();

  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
  ) {}

  /** Each thread's answer; a thread whose agent has said nothing is absent. */
  async answersOf(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, ThreadAnswer>> {
    const answers = new Map<string, ThreadAnswer>();
    for (const [runId, { answer }] of await this.read(runIds, txEm)) {
      if (answer !== null) {
        answers.set(runId, answer);
      }
    }
    return answers;
  }

  /**
   * The messages a thread's agent named as the answer to what the user wrote
   * from the manager's chat, oldest first. Nothing but that name makes one, and
   * a name that could mean two messages makes none ({@link namedByFinal}).
   */
  async namedRepliesOf(
    runId: string,
    txEm?: EntityManager,
  ): Promise<NamedReply[]> {
    const said = (
      await this.itemDao.newestUserMessages(runId, REPLIES_READ, txEm)
    ).map(({ seq, payload, createdAt }) => {
      const row = asRecord(parseJsonColumn(payload));
      return {
        seq,
        key: managerReplyKeyOf(row),
        text: asString(row?.text) ?? '',
        at: createdAt,
      };
    });
    if (said.every(({ key }) => key === null)) {
      return [];
    }
    const marks = await this.itemDao.ownFlowRows(
      [{ runId, kind: 'answer_mark', newest: REPLY_MARKS_READ }],
      txEm,
    );
    const named: NamedReply[] = [];
    for (const row of marks) {
      const replyTo = asString(asRecord(parseJsonColumn(row.payload))?.replyTo);
      const asked = said.find(({ key }) => key !== null && key === replyTo);
      const [mark] = markOf(row);
      if (asked === undefined || mark === undefined) {
        continue;
      }
      const message =
        mark.message === 'final'
          ? await this.namedByFinal(
              runId,
              mark.seq,
              said.findLast(({ seq }) => seq > mark.seq)?.seq,
              txEm,
            )
          : (
              await this.itemDao.ownFlowRows(
                [
                  {
                    runId,
                    kind: 'message',
                    role: 'assistant',
                    after: asked.seq,
                    before: mark.seq,
                    newest: 1,
                  },
                ],
                txEm,
              )
            ).flatMap(spoken)[0];
      if (message !== undefined) {
        named.push({
          ...message,
          markedAt: row.createdAt,
          asked: { text: asked.text, at: asked.at },
        });
      }
    }
    return named;
  }

  /**
   * The one message said after a `final` mark and before its turn ended or the
   * user wrote again. A thread that waits on its own sub-agents writes no end
   * of turn, so there it is the one nothing was called after. Two messages
   * leave open which of them answers.
   */
  private async namedByFinal(
    runId: string,
    after: number,
    writtenOver: number | undefined,
    txEm?: EntityManager,
  ): Promise<AgentMessage | undefined> {
    const end = (
      await this.itemDao.ownFlowRows(
        TURN_END_KINDS.map((kind) => ({ runId, kind, after, oldest: 2 })),
        txEm,
      )
    ).find(endsTurn);
    if (end !== undefined && end.kind !== 'turn_complete') {
      return undefined;
    }
    const before = Math.min(end?.seq ?? Infinity, writtenOver ?? Infinity);
    const range = {
      runId,
      after,
      ...(before === Infinity ? {} : { before }),
    };
    const rows = await this.itemDao.ownFlowRows(
      [
        { ...range, kind: 'message', role: 'assistant', oldest: 2 },
        { ...range, kind: 'tool_call', newest: 1 },
      ],
      txEm,
    );
    const words = rows.filter(({ kind }) => kind === 'message').flatMap(spoken);
    const calledAt = rows.find(({ kind }) => kind === 'tool_call')?.seq ?? -1;
    const [message] = words;
    return message === undefined ||
      words.length > 1 ||
      (end === undefined && calledAt > message.seq)
      ? undefined
      : message;
  }

  /**
   * For each thread named with a seq, the end of its first own turn after the
   * one that seq was written in which brought the user news. A turn geniro
   * opened that only closed a stage or repeated what was said is passed over,
   * and so is the row a team run closes its pass with.
   */
  async newsTurnAfter(
    after: ReadonlyMap<string, number>,
    txEm?: EntityManager,
  ): Promise<Map<string, { seq: number; at: string }>> {
    const ends = byRun(
      (
        await this.itemDao.ownFlowRows(
          [...after].map(([runId, seq]) => ({
            runId,
            kind: 'turn_complete',
            after: seq,
            oldest: TURN_ENDS_READ,
          })),
          txEm,
        )
      ).filter(isOwnTurnEnd),
    );
    const later = [...ends].filter(([, rows]) => rows.length > 1);
    const readings = await this.read(
      later.map(([runId]) => runId),
      txEm,
    );
    const news = new Map<string, { seq: number; at: string }>();
    for (const [runId, rows] of later) {
      const reading = readings.get(runId);
      const end = rows.find(
        (row, at) =>
          at > 0 && reading?.quiet(rows[at - 1]!.seq, row.seq) !== true,
      );
      if (end !== undefined) {
        news.set(runId, {
          seq: end.seq,
          at: new Date(end.createdAt).toISOString(),
        });
      }
    }
    return news;
  }

  /**
   * What the thread's newest turn ended with. A reading that fails says
   * nothing: no text, and an ending that is news.
   */
  async endingOf(
    runId: string,
    maxChars = NOTICE_MAX_CHARS,
  ): Promise<ThreadEnding> {
    try {
      const reading = (await this.read([runId])).get(runId);
      if (reading === undefined) {
        return NOTHING_SAID;
      }
      const [before, last] = (
        await this.itemDao.ownFlowRows([
          { runId, kind: 'turn_complete', newest: 4 },
        ])
      )
        .filter(isOwnTurnEnd)
        .slice(-2);
      const quiet =
        before !== undefined &&
        last !== undefined &&
        reading.quiet(before.seq, last.seq);
      const from = Math.max(
        last === undefined ? -1 : (before?.seq ?? -1),
        reading.userSeq !== null && reading.userSeq < (last?.seq ?? Infinity)
          ? reading.userSeq
          : -1,
      );
      const text = quiet
        ? (reading.answer?.text ?? null)
        : wordsSince(reading, from);
      return {
        text: text === null ? null : redactSecrets(text).slice(0, maxChars),
        quiet,
        answered: reading.declared,
      };
    } catch (error) {
      this.logger.warn(
        `run ${runId}: could not read how its last turn ended: ${error instanceof Error ? error.message : String(error)}`,
      );
      return NOTHING_SAID;
    }
  }

  /** Whether the turn between two seqs only answered geniro's reminder of an open stage ({@link onlyReminded}). */
  async wasOnlyReminded(
    runId: string,
    after: number,
    before: number,
  ): Promise<boolean> {
    const rows = await this.itemDao.ownFlowRows(
      ([...WAKE_ROW_KINDS, 'tool_call', 'answer_mark'] as const).map(
        (kind) => ({ runId, kind, after, before }),
      ),
    );
    return onlyReminded(
      wakesIn(
        rows.filter(isWakeRow).map(({ seq, kind, payload }) => ({
          seq,
          kind,
          payload: parseJsonColumn(payload),
        })),
      ),
      rows.flatMap(({ kind, toolName }) =>
        kind === 'tool_call' ? [toolName] : [],
      ),
      rows.some(
        (row) =>
          row.kind === 'answer_mark' &&
          markOf(row).some(({ message }) => message === 'final'),
      ),
    );
  }

  private async read(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, ThreadReading>> {
    const readings = new Map<string, ThreadReading>();
    const changed = new Map<string, number>();
    for (const [runId, seq] of await this.itemDao.newestSeqPerRun(
      runIds,
      txEm,
    )) {
      const kept = this.readings.get(runId);
      if (kept?.throughSeq === seq) {
        readings.set(runId, kept.reading);
      } else {
        changed.set(runId, seq);
      }
    }
    const stale = await this.heads([...changed.keys()], FIRST_READ, txEm);
    const named = await this.namedMarks(stale, txEm);
    const tails = await this.foldTails(stale, named, FIRST_READ, txEm);
    const longWatched = [...tails]
      .filter(
        ([runId, tail]) =>
          tail.unbroken &&
          stale.get(runId)!.messages.length >= FIRST_READ.messages,
      )
      .map(([runId]) => runId);
    const deeper = await this.foldTails(
      await this.heads(longWatched, DEEP_READ, txEm),
      named,
      DEEP_READ,
      txEm,
    );
    for (const runId of stale.keys()) {
      const tail = deeper.get(runId) ?? tails.get(runId)!;
      const { fresh } = tail;
      const mark = named.get(runId)?.at(-1) ?? null;
      const answer = mark?.message ?? null;
      const { userSeq, messages } = stale.get(runId)!;
      const reading: ThreadReading = {
        ...tail,
        userSeq,
        spokeAt: Math.max(messages.at(-1)?.seq ?? -1, mark?.seq ?? -1),
        markedAt: mark?.seq ?? null,
        answer:
          answer !== null
            ? {
                ...answer,
                marked: true,
                later:
                  fresh !== null && fresh.seq > answer.seq ? fresh.text : null,
              }
            : fresh === null
              ? null
              : { ...fresh, marked: false, later: null },
      };
      readings.set(runId, reading);
      this.keep(runId, changed.get(runId)!, reading);
    }
    return readings;
  }

  private keep(
    runId: string,
    throughSeq: number,
    reading: ThreadReading,
  ): void {
    this.readings.delete(runId);
    this.readings.set(runId, { throughSeq, reading });
    if (this.readings.size > READINGS_KEPT) {
      const [oldest] = this.readings.keys();
      this.readings.delete(oldest!);
    }
  }

  private async heads(
    runIds: readonly string[],
    depth: ReadDepth,
    txEm?: EntityManager,
  ): Promise<Map<string, Head>> {
    const rows = byRun(
      await this.itemDao.ownFlowRows(
        runIds.flatMap((runId): OwnFlowWindow[] => [
          { runId, kind: 'message', role: 'user', newest: 1 },
          { runId, kind: 'message', role: 'assistant', newest: depth.messages },
          { runId, kind: 'answer_mark', newest: MARKS_READ },
        ]),
        txEm,
      ),
    );
    return new Map(
      runIds.map((runId) => {
        const own = rows.get(runId) ?? [];
        const userSeq = own.find((row) => row.role === 'user')?.seq ?? null;
        return [
          runId,
          {
            userSeq,
            marks: own
              .filter(
                (row) =>
                  row.kind === 'answer_mark' && row.seq > (userSeq ?? -1),
              )
              .flatMap(markOf),
            messages: own
              .filter((row) => row.kind === 'message' && row.role !== 'user')
              .flatMap(spoken),
          },
        ];
      }),
    );
  }

  private async foldTails(
    stale: ReadonlyMap<string, Head>,
    named: ReadonlyMap<string, readonly NamedMark[]>,
    depth: ReadDepth,
    txEm?: EntityManager,
  ): Promise<Map<string, ThreadTailReading & { declared: boolean }>> {
    const rows = byRun(
      await this.itemDao.ownFlowRows(
        [...stale].flatMap(([runId, head]): OwnFlowWindow[] =>
          (
            [
              ...WAKE_ROW_KINDS,
              ...TURN_END_KINDS,
              'tool_call',
              'thread_outcome',
            ] as const
          ).map((kind) => ({
            runId,
            kind,
            after: tailStart(head),
            newest: depth.calls,
          })),
        ),
        txEm,
      ),
    );
    return new Map(
      [...stale].map(([runId, head]) => {
        const own = rows.get(runId) ?? [];
        const declared = [
          ...own
            .filter((row) => row.kind === 'thread_outcome')
            .map((row) => row.seq),
          ...(named.get(runId) ?? []).map((mark) => mark.seq),
        ];
        const cutAt = [...WAKE_ROW_KINDS, 'tool_call'].map((kind) => {
          const ofKind = own.filter((row) => row.kind === kind);
          return ofKind.length < depth.calls ? -1 : ofKind[0]!.seq;
        });
        return [
          runId,
          {
            declared: declared.some((seq) => seq > (head.userSeq ?? -1)),
            ...foldThreadTail({
              userSeq: head.userSeq,
              messages: head.messages,
              wakes: wakesIn(
                own.filter(isWakeRow).map((row) => ({
                  seq: row.seq,
                  kind: row.kind,
                  payload: parseJsonColumn(row.payload),
                })),
              ),
              calls: own.flatMap((row) =>
                row.kind === 'tool_call'
                  ? [{ seq: row.seq, name: row.toolName }]
                  : [],
              ),
              declared,
              ends: own.filter(endsTurn).map((row) => row.seq),
              readFrom: Math.max(tailStart(head), ...cutAt),
            }),
          },
        ];
      }),
    );
  }

  /**
   * The marks made since the user last wrote that name a message, oldest
   * first. `previous` names the last message before the mark. `final` names
   * the one its turn ended with ({@link finalMessageOf}): none while that turn
   * runs, and none when it was stopped, failed or ended with no word after the
   * mark, so an earlier mark still stands.
   *
   * TWIN PARSER: `markedAnswerIds` in
   * apps/ui/src/renderer/chats/answer-mark.ts, which labels the same message.
   */
  private async namedMarks(
    stale: ReadonlyMap<string, Head>,
    txEm?: EntityManager,
  ): Promise<Map<string, NamedMark[]>> {
    const marks = [...stale].flatMap(([runId, head]) =>
      head.marks.map((mark) => ({ runId, ...mark })),
    );
    const ends = byRun(
      await this.itemDao.ownFlowRows(
        marks
          .filter((mark) => mark.message === 'final')
          .flatMap(({ runId, seq }) =>
            TURN_END_KINDS.map((kind) => ({
              runId,
              kind,
              after: seq,
              oldest: 2,
            })),
          ),
        txEm,
      ),
    );
    const placed = marks.flatMap((mark) => {
      if (mark.message === 'previous') {
        return [{ ...mark, before: mark.seq }];
      }
      const end = ends
        .get(mark.runId)
        ?.find((row) => row.seq > mark.seq && isOwnTurnEnd(row));
      return end?.kind === 'turn_complete'
        ? [{ ...mark, before: end.seq }]
        : [];
    });
    const rows = byRun(
      await this.itemDao.ownFlowRows(
        placed.flatMap(({ runId, seq, message, before }): OwnFlowWindow[] =>
          message === 'previous'
            ? [{ runId, kind: 'message', role: 'assistant', before, newest: 1 }]
            : [
                {
                  runId,
                  kind: 'message',
                  role: 'assistant',
                  after: seq,
                  before,
                  newest: MARKED_TURN_ROWS,
                },
                ...(['shell_info', 'subagent_info', 'tool_call'] as const).map(
                  (kind) => ({
                    runId,
                    kind,
                    after: seq,
                    before,
                    newest: MARKED_TURN_ROWS,
                  }),
                ),
              ],
        ),
        txEm,
      ),
    );
    const named = new Map<string, NamedMark[]>();
    for (const { runId, seq, message, before } of placed) {
      const own = (rows.get(runId) ?? []).filter((row) => row.seq < before);
      const words = own.flatMap((row) =>
        row.kind === 'message' ? spoken(row) : [],
      );
      const answer =
        message === 'previous'
          ? words.at(-1)
          : finalMessageOf(
              own
                .filter((row) => row.seq > seq)
                .flatMap((row): (AgentMessage | 'signal' | 'work')[] => {
                  if (row.kind === 'message') {
                    return spoken(row);
                  }
                  if (row.kind === 'tool_call') {
                    return ['work'];
                  }
                  const wake = wakeKindOf(
                    row.kind,
                    parseJsonColumn(row.payload),
                  );
                  return wake === 'signal' ? ['signal'] : [];
                }),
            );
      if (answer !== undefined && answer !== null) {
        named.set(runId, [
          ...(named.get(runId) ?? []),
          { seq, message: answer },
        ]);
      }
    }
    return named;
  }
}
