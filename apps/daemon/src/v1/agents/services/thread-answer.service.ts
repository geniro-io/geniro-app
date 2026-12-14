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
import { asRecord, parseJsonColumn } from '../utils/json-util';
import { messageText } from '../utils/message-preview';
import {
  type AgentMessage,
  foldThreadTail,
  type ThreadTailReading,
  wakeKindOf,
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
/** A notification shows a line of it; the rest would only weigh on every announce. */
const NOTICE_MAX_CHARS = 2000;
/** How many threads' newest stretches are kept; a finished thread's never changes. */
const READINGS_KEPT = 600;

const TURN_END_KINDS = ['turn_complete', 'turn_cancelled', 'error'] as const;

interface ThreadReading extends ThreadTailReading {
  answer: ThreadAnswer | null;
}

interface Mark {
  seq: number;
  message: AnswerMessage;
}

interface Head {
  userSeq: number | null;
  mark: Mark | null;
  messages: AgentMessage[];
}

/** The end of one of the thread's own turns, never the row a team run closes its pass with. */
function isOwnTurnEnd(row: OwnFlowRow): boolean {
  const payload = asRecord(parseJsonColumn(row.payload));
  const reason = payload?.stopReason;
  return (
    payload?.insideTurn !== true &&
    !(typeof reason === 'string' && reason.startsWith('team_'))
  );
}

function markOf(row: OwnFlowRow): Mark | null {
  const message = AnswerMessageSchema.safeParse(
    asRecord(parseJsonColumn(row.payload))?.message,
  );
  return message.success ? { seq: row.seq, message: message.data } : null;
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
   * Whether the thread's newest turn brought the user nothing new, so its end
   * is no news either. False when it cannot be told.
   */
  async endedQuietly(runId: string): Promise<boolean> {
    try {
      const ends = (
        await this.itemDao.ownFlowRows([
          { runId, kind: 'turn_complete', newest: 4 },
        ])
      ).filter(isOwnTurnEnd);
      const [before, last] = ends.slice(-2);
      if (before === undefined || last === undefined) {
        return false;
      }
      const reading = (await this.read([runId])).get(runId);
      return reading?.quiet(before.seq, last.seq) === true;
    } catch (error) {
      this.logger.warn(
        `run ${runId}: could not tell whether its last turn was news: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /** The thread's answer as a notification says it; null when there is none or it could not be read. */
  async textOf(runId: string): Promise<string | null> {
    try {
      const text = (await this.answersOf([runId])).get(runId)?.text;
      return text === undefined
        ? null
        : redactSecrets(text).slice(0, NOTICE_MAX_CHARS);
    } catch (error) {
      this.logger.warn(
        `run ${runId}: could not read its answer: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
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
    const tails = await this.foldTails(stale, FIRST_READ, txEm);
    const longWatched = [...tails]
      .filter(
        ([runId, tail]) =>
          tail.unbroken &&
          stale.get(runId)!.messages.length >= FIRST_READ.messages,
      )
      .map(([runId]) => runId);
    const deeper = await this.foldTails(
      await this.heads(longWatched, DEEP_READ, txEm),
      DEEP_READ,
      txEm,
    );
    const marked = await this.markedMessages(stale, txEm);
    for (const runId of stale.keys()) {
      const tail = deeper.get(runId) ?? tails.get(runId)!;
      const { fresh } = tail;
      const mark = marked.get(runId) ?? null;
      const reading: ThreadReading = {
        ...tail,
        answer:
          mark !== null
            ? {
                ...mark,
                marked: true,
                later:
                  fresh !== null && fresh.seq > mark.seq ? fresh.text : null,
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
          { runId, kind: 'answer_mark', newest: 1 },
        ]),
        txEm,
      ),
    );
    return new Map(
      runIds.map((runId) => {
        const own = rows.get(runId) ?? [];
        const userSeq = own.find((row) => row.role === 'user')?.seq ?? null;
        const markRow = own.find((row) => row.kind === 'answer_mark');
        const mark = markRow === undefined ? null : markOf(markRow);
        return [
          runId,
          {
            userSeq,
            mark: mark !== null && mark.seq > (userSeq ?? -1) ? mark : null,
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
    depth: ReadDepth,
    txEm?: EntityManager,
  ): Promise<Map<string, ThreadTailReading>> {
    const rows = byRun(
      await this.itemDao.ownFlowRows(
        [...stale].flatMap(([runId, head]): OwnFlowWindow[] =>
          (
            ['system', 'tool_call', 'thread_outcome', 'answer_mark'] as const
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
        const cutAt = (['system', 'tool_call'] as const).map((kind) => {
          const ofKind = own.filter((row) => row.kind === kind);
          return ofKind.length < depth.calls ? -1 : ofKind[0]!.seq;
        });
        return [
          runId,
          foldThreadTail({
            userSeq: head.userSeq,
            messages: head.messages,
            wakes: own.flatMap((row) => {
              const kind =
                row.kind === 'system'
                  ? wakeKindOf(parseJsonColumn(row.payload))
                  : null;
              return kind === null ? [] : [{ seq: row.seq, kind }];
            }),
            calls: own.flatMap((row) =>
              row.kind === 'tool_call'
                ? [{ seq: row.seq, name: row.toolName }]
                : [],
            ),
            declared: own
              .filter(
                (row) =>
                  row.kind === 'thread_outcome' || row.kind === 'answer_mark',
              )
              .map((row) => row.seq),
            readFrom: Math.max(tailStart(head), ...cutAt),
          }),
        ];
      }),
    );
  }

  /**
   * The message each thread's standing mark names: for `final` the last one
   * its turn ended with — none while that turn runs — and for `previous` the
   * last one before the mark. A mark the user wrote after marks nothing.
   *
   * TWIN PARSER: `markedAnswerIds` in
   * apps/ui/src/renderer/chats/answer-mark.ts, which labels the same message.
   */
  private async markedMessages(
    stale: ReadonlyMap<string, Head>,
    txEm?: EntityManager,
  ): Promise<Map<string, AgentMessage>> {
    const marks = [...stale].flatMap(([runId, head]) =>
      head.mark === null ? [] : [{ runId, ...head.mark }],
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
    const messages = await this.itemDao.ownFlowRows(
      marks.flatMap(({ runId, seq, message }): OwnFlowWindow[] => {
        const before =
          message === 'previous'
            ? seq
            : ends.get(runId)?.find(isOwnTurnEnd)?.seq;
        return before === undefined
          ? []
          : [{ runId, kind: 'message', role: 'assistant', before, newest: 1 }];
      }),
      txEm,
    );
    return new Map(
      messages.flatMap((row) =>
        spoken(row).map((message) => [row.runId, message] as const),
      ),
    );
  }
}
