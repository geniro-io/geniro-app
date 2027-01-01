import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import type { CardQuestion } from '../adapters/adapter.types';
import {
  AttachmentWireSchema,
  HOST_THREAD_QUESTION_CARD,
  type WireRow,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { storedCardQuestions } from '../utils/card-questions';
import { asArray, asRecord, parseJsonColumn } from '../utils/json-util';
import { isGeniroWritten, newestTyped, typedAt } from '../utils/typed-words';
import { withoutQuotes, wordsWithin } from '../utils/users-words';

/** How many of the chat's newest rows of each kind are read for the user's words. */
const WORDS_LOOKBACK = 100;
/** How many of the user's newest messages are searched for one they typed. */
const MESSAGES_LOOKBACK = 20;

/** Something the user said to the asking chat in its open turn. */
export interface UsersWords {
  /** The row said in, and how far back it was written. */
  rowId: string;
  text: string;
  saidAt: number;
  images: string[];
  /** The chat's own question it answers, when it is an answer to one. */
  card: { text: string; askedAt: number } | null;
}

/** A stretch of the user's own words, by the row it stands in and where. */
export interface QuotedWords {
  rowId: string;
  from: number;
  to: number;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function cardText(questions: readonly CardQuestion[]): string {
  return questions
    .flatMap(({ header, question, options }) => [
      header ?? '',
      question,
      ...options.flatMap(({ label, description }) => [
        label,
        description ?? '',
      ]),
    ])
    .join('\n');
}

/** Stands in the user's words for the earlier ones that were too long to go with them. */
function leftOutLine(said: readonly { whole: string }[]): string {
  const chars = said.reduce((sum, { whole }) => sum + whole.length, 0);
  return `(Geniro: the user wrote ${said.length === 1 ? 'one more message' : `${said.length} more messages`} to the manager just before this, ${chars} characters, too long to pass on. If that may limit what they allow here, ask them.)`;
}

/** When the user wrote a message: the press, for one that waited on a phone or in the queue. */
function pressedAt(row: WireRow, payload: Record<string, unknown>): number {
  const pressed = Date.parse(textOf(asRecord(payload.pressTrace)?.pressedAt));
  const stored = row.createdAt.getTime();
  return Number.isNaN(pressed) ? stored : Math.min(pressed, stored);
}

/** What the user typed beside a card's button; an act that failed keeps its reason in the same field. */
function noteOn(
  row: WireRow,
  payload: Record<string, unknown>,
  request: Record<string, unknown> | null,
): string | null {
  const note = textOf(payload.answer).trim();
  return row.kind === 'approval_verdict' &&
    note !== '' &&
    request !== null &&
    request.toolName !== HOST_THREAD_QUESTION_CARD &&
    asRecord(payload.outcome)?.kind !== 'not-saved'
    ? note
    : null;
}

/** Whether this row ends a turn of the conversation the user talks to. */
function endsLeadTurn(row: WireRow, lead: string | null): boolean {
  return (
    (row.inCall ?? '') === '' &&
    (row.memberId === null || row.memberId === lead) &&
    asRecord(parseJsonColumn(row.payload))?.insideTurn !== true
  );
}

/**
 * What the user said to a chat, read off its own rows: an agent only points at
 * the words, and whether a person wrote them is decided here.
 */
@Injectable()
export class UsersWordsService {
  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
  ) {}

  /** What the user said to this chat in its open turn, newest first: messages, and answers to its own questions. */
  async saidInOpenTurn(chatRunId: string): Promise<UsersWords[]> {
    const em = this.em.fork();
    const since = await this.itemDao.openTurnStartedAt(chatRunId, em);
    const told = await this.verdictsToldInOpenTurn(chatRunId, em);
    if (since === null && told.size === 0) {
      return [];
    }
    const inTurn = (row: WireRow): boolean =>
      since !== null && row.createdAt >= since;
    const rows = await this.itemDao.newestRowsOfKinds(
      chatRunId,
      ['message', 'approval_request', 'approval_verdict'],
      WORDS_LOOKBACK,
      em,
    );
    const asked = new Map<string, WireRow>();
    const carried = new Set<string>();
    for (const row of rows) {
      const payload = asRecord(parseJsonColumn(row.payload));
      if (row.kind === 'approval_request') {
        asked.set(textOf(payload?.id), row);
      }
      if (row.role === 'user' && inTurn(row)) {
        for (const id of asArray(payload?.cardIds)) {
          carried.add(textOf(id));
        }
      }
    }
    return rows
      .flatMap((row): UsersWords[] => {
        const payload = asRecord(parseJsonColumn(row.payload));
        if (payload === null) {
          return [];
        }
        if (row.kind === 'message') {
          return row.role === 'user' &&
            inTurn(row) &&
            asArray(payload.cardIds).length === 0 &&
            !isGeniroWritten(row)
            ? [
                {
                  rowId: row.id,
                  text: textOf(payload.text),
                  saidAt: pressedAt(row, payload),
                  images: asArray(payload.images).flatMap((image) => {
                    const read = AttachmentWireSchema.safeParse(image);
                    return read.success ? [read.data.id] : [];
                  }),
                  card: null,
                },
              ]
            : [];
        }
        const id = textOf(payload.id);
        const request = asRecord(parseJsonColumn(asked.get(id)?.payload ?? ''));
        const questions = storedCardQuestions(request?.questions);
        if (told.has(id) && questions.length === 0) {
          const note = noteOn(row, payload, request);
          return note === null
            ? []
            : [
                {
                  rowId: row.id,
                  text: note,
                  saidAt: row.createdAt.getTime(),
                  images: [],
                  card: null,
                },
              ];
        }
        return row.kind === 'approval_verdict' &&
          payload.allow === true &&
          payload.via === undefined &&
          typeof payload.answer === 'string' &&
          request !== null &&
          request.toolName !== HOST_THREAD_QUESTION_CARD &&
          questions.length > 0 &&
          (inTurn(row) || carried.has(id))
          ? [
              {
                rowId: row.id,
                text: payload.answer,
                saidAt: row.createdAt.getTime(),
                images: [],
                card: {
                  text: cardText(questions),
                  askedAt: asked.get(id)!.createdAt.getTime(),
                },
              },
            ]
          : [];
      })
      .reverse();
  }

  /** The cards whose verdicts opened the turn the chat is in. */
  private async verdictsToldInOpenTurn(
    chatRunId: string,
    em: EntityManager,
  ): Promise<ReadonlySet<string>> {
    const rows = await this.itemDao.newestRowsOfKinds(
      chatRunId,
      ['system', 'turn_complete', 'turn_cancelled', 'error'],
      WORDS_LOOKBACK,
      em,
    );
    const ended =
      rows.findLast((row) => row.kind !== 'system' && endsLeadTurn(row, null))
        ?.seq ?? -1;
    return new Set(
      rows
        .filter(({ kind, seq }) => kind === 'system' && seq > ended)
        .flatMap(({ payload }) =>
          asArray(asRecord(parseJsonColumn(payload))?.verdictsOf).map(textOf),
        ),
    );
  }

  /** When and where a person last typed a message to this chat; null when none of its newest was typed. */
  async lastTyped(
    chatRunId: string,
  ): Promise<{ seq: number; typedAt: number } | null> {
    return newestTyped(
      await this.itemDao.newestUserMessages(
        chatRunId,
        MESSAGES_LOOKBACK,
        this.em.fork(),
      ),
    );
  }

  /**
   * Where the user asked for something in `quote`: in what a person typed in
   * this chat's open turn, or in the turn whose question their answer opened it
   * with. Words already `spent`, a quoted line, and words the agent itself wrote
   * on the card they answered prove nothing.
   */
  async asked(
    chatRunId: string,
    lead: string | null,
    quote: string,
    spent: readonly QuotedWords[],
  ): Promise<QuotedWords | null> {
    for (const { rowId, text, card } of await this.typedForRequest(
      chatRunId,
      lead,
    )) {
      const at = wordsWithin(text, quote);
      if (
        at !== null &&
        (card === null || wordsWithin(card, quote) === null) &&
        !spent.some(
          (used) =>
            used.rowId === rowId && used.from < at.to && at.from < used.to,
        )
      ) {
        return { rowId, ...at };
      }
    }
    return null;
  }

  /**
   * Everything a person said to this chat for its open turn, in their order:
   * what they typed, and what they answered the chat's own questions. Each is
   * whole: what does not fit `maxChars` loses its oldest ones, and the text says
   * so itself; the newest stays whatever its length. Null when nobody typed
   * anything.
   */
  async saidWhole(
    chatRunId: string,
    maxChars: number,
  ): Promise<{ rowId: string; text: string; leftOut: number } | null> {
    const said = (await this.typedForRequest(chatRunId, null)).sort(
      (a, b) => a.seq - b.seq,
    );
    const last = said.at(-1);
    if (last === undefined) {
      return null;
    }
    const textFrom = (first: number): string =>
      [
        ...(first === 0 ? [] : [leftOutLine(said.slice(0, first))]),
        ...said.slice(first).map(({ whole }) => whole),
      ].join('\n\n');
    let leftOut = 0;
    while (leftOut < said.length - 1 && textFrom(leftOut).length > maxChars) {
      leftOut += 1;
    }
    return { rowId: last.rowId, text: textFrom(leftOut), leftOut };
  }

  private async typedForRequest(
    chatRunId: string,
    lead: string | null,
  ): Promise<
    {
      rowId: string;
      seq: number;
      text: string;
      card: string | null;
      /** The words as they were typed, quotes included; an answer behind the question it was given to. */
      whole: string;
    }[]
  > {
    const em = this.em.fork();
    const messages = [
      ...(await this.itemDao.newestUserMessages(
        chatRunId,
        MESSAGES_LOOKBACK,
        em,
      )),
    ].reverse();
    const oldest = messages[0];
    if (oldest === undefined) {
      return [];
    }
    const rows = await this.itemDao.rowsOfKindsBetween(
      chatRunId,
      [
        'turn_complete',
        'turn_cancelled',
        'error',
        'approval_request',
        'approval_verdict',
      ],
      oldest.seq - 1,
      Number.MAX_SAFE_INTEGER,
      em,
    );
    const ends = rows
      .filter(
        ({ kind }) =>
          kind !== 'approval_request' && kind !== 'approval_verdict',
      )
      .filter((row) => endsLeadTurn(row, lead))
      .map(({ seq }) => seq);
    const requests = new Map(
      rows
        .filter(({ kind }) => kind === 'approval_request')
        .map((row) => {
          const payload = asRecord(parseJsonColumn(row.payload));
          return [
            textOf(payload?.id),
            {
              seq: row.seq,
              questions: storedCardQuestions(payload?.questions),
            },
          ] as const;
        }),
    );
    // A chat's first row is 0, so what precedes every row is below it.
    let from = ends.at(-1) ?? -1;
    for (;;) {
      const opener = messages.find(({ seq }) => seq > from);
      const answered = asArray(
        asRecord(parseJsonColumn(opener?.payload ?? ''))?.cardIds,
      )
        .map((id) => requests.get(textOf(id)))
        .find((request) => (request?.questions.length ?? 0) > 0);
      if (answered === undefined || answered.seq > from) {
        break;
      }
      from = ends.findLast((seq) => seq < answered.seq) ?? -1;
    }
    const typed = messages
      .filter(({ seq }) => seq > from)
      .flatMap(({ id, seq, payload }) => {
        const read = parseJsonColumn(payload);
        const whole = textOf(asRecord(read)?.text);
        return typedAt(read) === null
          ? []
          : [
              {
                rowId: id,
                seq,
                text: withoutQuotes(whole),
                card: null,
                whole,
              },
            ];
      });
    const answers = rows.flatMap((row) => {
      const payload = asRecord(parseJsonColumn(row.payload));
      const request = requests.get(textOf(payload?.id));
      return row.kind === 'approval_verdict' &&
        row.seq > from &&
        payload?.allow === true &&
        payload.via === undefined &&
        (request?.questions.length ?? 0) > 0
        ? [
            {
              rowId: row.id,
              seq: row.seq,
              text: textOf(payload.answer),
              card: cardText(request!.questions),
              whole: `The manager asked: ${request!.questions.map(({ question }) => question).join(' ')}\nThe user answered: ${textOf(payload.answer)}`,
            },
          ]
        : [];
    });
    return [...typed, ...answers];
  }
}
