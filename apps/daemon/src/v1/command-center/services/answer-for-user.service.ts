import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import { ConflictException } from '@packages/common';
import { firstValueFrom, from, map, race, timer } from 'rxjs';

import type { CardQuestion } from '../../agents/adapters/adapter.types';
import {
  type AnswerQuestionAnswer,
  type AnswerQuestionInput,
  type AnswerQuestionRefusal,
  AttachmentWireSchema,
  type CommandCenterRequest,
  HOST_THREAD_QUESTION_CARD,
  MAX_ANSWER_LENGTH,
  type SendMessageImage,
  type WireRow,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import {
  asksForSecret,
  combinedAnswer,
  storedCardQuestions,
} from '../../agents/utils/card-questions';
import {
  asArray,
  asRecord,
  parseJsonColumn,
} from '../../agents/utils/json-util';
import { AnswerImagesService } from '../../teams/services/answer-images.service';
import {
  comparable,
  isBareAssent,
  speaksOfIrreversible,
  wordsWithin,
} from '../utils/users-words';

/** How long a call waits for the thread's agent to take the answer before saying it has not yet. */
const HAND_OVER_WAIT_MS = 30_000;
/** How many of the chat's newest rows of each kind are read for the user's words. */
const WORDS_LOOKBACK = 100;
const RECOMMENDED = /\(\s*(?:recommended|рекоменд[^)]*)\s*\)/i;

export interface AnsweredThread {
  handle: string;
  runId: string;
  title: string;
}

/** Something the user said to the asking chat in its open turn. */
interface UsersWords {
  /** The row said in, and how far back it was written. */
  rowId: string;
  text: string;
  saidAt: number;
  images: string[];
  /** The chat's own question it answers, when it is an answer to one. */
  card: { text: string; askedAt: number } | null;
}

interface UsedWords {
  rowId: string;
  from: number;
  to: number;
  request: string;
}

interface OpenRequest {
  entry: PendingApproval;
  askedAt: Date;
  questions: CardQuestion[];
}

function refused(
  code: AnswerQuestionRefusal,
  reason: string,
): AnswerQuestionAnswer {
  return { status: 'refused', code, reason };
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

/**
 * Answers a thread's question with what the user said to the manager. The
 * agent only points at the words: whether the user said them, after the
 * question and in this turn, is read off the chat's own rows, and an act that
 * cannot be taken back, or words that could answer more than one question, are
 * refused until the user has answered the agent's own question about it.
 */
@Injectable()
export class AnswerForUserService {
  private readonly logger = new Logger(AnswerForUserService.name);
  /** The words each chat already answered a question with, newest last. */
  private readonly used = new Map<string, UsedWords[]>();

  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
    private readonly approvals: ApprovalRegistry,
    private readonly answers: AnswerImagesService,
    private readonly attachments: AttachmentStoreService,
  ) {}

  /** What each of these threads waits on the user for, oldest first. */
  async openRequestsOf(
    runIds: readonly string[],
  ): Promise<Map<string, CommandCenterRequest[]>> {
    const open = await Promise.all(
      runIds.map(
        async (runId) => [runId, await this.requestsOf(runId)] as const,
      ),
    );
    return new Map(
      open.map(([runId, requests]) => [
        runId,
        requests.map(({ entry, askedAt, questions }) => ({
          request: entry.requestId,
          askedAt: askedAt.toISOString(),
          kind: entry.question ? 'question' : 'approval',
          onlyUser: this.onlyUserAnswers(entry, questions),
          tool: entry.question ? null : entry.toolName,
          questions: questions.map(({ question, multiSelect, options }) => ({
            question,
            multiSelect,
            options: options.map(({ label, description }) => ({
              label,
              description,
              recommended: RECOMMENDED.test(label) ? true : null,
            })),
          })),
        })),
      ]),
    );
  }

  async answer(
    chatRunId: string,
    thread: AnsweredThread,
    threadRunIds: readonly string[],
    input: AnswerQuestionInput,
  ): Promise<AnswerQuestionAnswer> {
    const open = await this.requestsOf(thread.runId);
    const request = open.find(({ entry }) => entry.requestId === input.request);
    if (request === undefined) {
      return refused(
        'QUESTION_CLOSED',
        'That question is answered or replaced. Read the command center again for what the thread asks now.',
      );
    }
    if (this.onlyUserAnswers(request.entry, request.questions)) {
      return refused(
        'ONLY_USER',
        'Only the user may answer this one, on its own card. Tell them it waits there.',
      );
    }
    const composed = composeAnswer(request.questions, input);
    if ('problem' in composed) {
      return refused('INVALID_ANSWER', composed.problem);
    }
    const said = await this.usersWords(chatRunId);
    const quoted = said.flatMap((words) => {
      const at = wordsWithin(words.text, input.user_words);
      return at !== null && words.saidAt > request.askedAt.getTime()
        ? [{ words, at }]
        : [];
    });
    const quote = quoted[0];
    if (quote === undefined) {
      return refused(
        'NOT_USERS_WORDS',
        said.some(({ text }) => wordsWithin(text, input.user_words) !== null)
          ? 'The user said that before the thread asked. Ask them.'
          : 'Those words are not in what the user wrote to you this turn. Quote them exactly, or ask the user.',
      );
    }
    const askFirst = this.whyAskFirst(
      chatRunId,
      thread,
      threadRunIds,
      request,
      composed.answer,
      composed.chosen,
      input.user_words,
      quote,
    );
    if (askFirst !== null) {
      return refused('ASK_FIRST', askFirst);
    }
    return this.send(chatRunId, thread, request, composed.answer, input, quote);
  }

  private async send(
    chatRunId: string,
    thread: AnsweredThread,
    { entry }: OpenRequest,
    answer: string,
    { user_words: userWords }: AnswerQuestionInput,
    { words, at }: { words: UsersWords; at: { from: number; to: number } },
  ): Promise<AnswerQuestionAnswer> {
    const used = this.used.get(chatRunId) ?? [];
    const images = used.some(({ rowId }) => rowId === words.rowId)
      ? []
      : this.imagesOf(chatRunId, words.images);
    let handedOver: Promise<void>;
    try {
      ({ handedOver } = this.answers.answer(
        thread.runId,
        entry.requestId,
        {
          text:
            images.length === 0
              ? answer
              : `${answer}\n(${images.length} ${images.length === 1 ? 'image' : 'images'} attached — see the next message)`,
          images,
          userWords,
        },
        'manager',
      ));
    } catch (error) {
      if (error instanceof ConflictException) {
        return refused(
          'QUESTION_CLOSED',
          'That question was answered or replaced a moment ago.',
        );
      }
      throw error;
    }
    const spent = { rowId: words.rowId, ...at, request: entry.requestId };
    this.used.set(chatRunId, [...used.slice(-WORDS_LOOKBACK), spent]);
    // The words answered nothing, so they and their pictures may be sent again.
    handedOver.catch(() =>
      this.used.set(
        chatRunId,
        (this.used.get(chatRunId) ?? []).filter((one) => one !== spent),
      ),
    );
    try {
      return {
        status: 'answered',
        thread: thread.handle,
        runId: thread.runId,
        title: thread.title,
        answer,
        delivered: await firstValueFrom(
          race(
            from(handedOver).pipe(map(() => true)),
            timer(HAND_OVER_WAIT_MS).pipe(map(() => false)),
          ),
        ),
      };
    } catch (error) {
      // The server the thread works on did not take it.
      return refused(
        'QUESTION_CLOSED',
        `The answer did not reach the thread: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Why the user must be asked before this answer goes out, or null. */
  private whyAskFirst(
    chatRunId: string,
    thread: AnsweredThread,
    threadRunIds: readonly string[],
    { entry, askedAt, questions }: OpenRequest,
    answer: string,
    chosen: readonly CardQuestion['options'][number][],
    userWords: string,
    { words, at }: { words: UsersWords; at: { from: number; to: number } },
  ): string | null {
    const irreversible = speaksOfIrreversible(
      ...questions.flatMap(({ header, question }) => [header, question]),
      ...chosen.flatMap(({ label, description }) => [label, description]),
      answer,
      userWords,
    );
    const { card } = words;
    if (
      card !== null &&
      card.askedAt > askedAt.getTime() &&
      wordsWithin(card.text, thread.title) !== null &&
      (!irreversible || speaksOfIrreversible(card.text))
    ) {
      return null;
    }
    const ask = `Ask them with your own question that names the thread "${thread.title}" and what will be done; their answer to it goes through.`;
    if (irreversible) {
      return `This cannot be taken back, so the user confirms it first. ${ask}`;
    }
    const spent = (this.used.get(chatRunId) ?? []).some(
      (used) =>
        used.rowId === words.rowId &&
        used.request !== entry.requestId &&
        used.from < at.to &&
        at.from < used.to,
    );
    if (spent) {
      return `The same words already answered another question. ${ask}`;
    }
    const open = threadRunIds.flatMap((runId) =>
      this.approvals.listByRun(runId).filter(({ question }) => question),
    );
    return open.length > 1 && isBareAssent(userWords)
      ? `${open.length} questions are open and these words name none of them. ${ask}`
      : null;
  }

  private onlyUserAnswers(
    entry: PendingApproval,
    questions: readonly CardQuestion[],
  ): boolean {
    return (
      !entry.question ||
      questions.length === 0 ||
      asksForSecret(questions) ||
      this.approvals.waitsForMac(entry.runId, entry.requestId, true, 'manager')
    );
  }

  private async requestsOf(runId: string): Promise<OpenRequest[]> {
    const pending = this.approvals.listByRun(runId);
    if (pending.length === 0) {
      return [];
    }
    const rows = new Map(
      (
        await this.itemDao.rowsByPayloadId(
          runId,
          ['approval_request'],
          pending.map(({ requestId }) => requestId),
          undefined,
          this.em.fork(),
        )
      ).map((row) => [row.payloadId, row]),
    );
    return pending.flatMap((entry) => {
      const row = rows.get(entry.requestId);
      return row === undefined
        ? []
        : [
            {
              entry,
              askedAt: row.createdAt,
              questions: storedCardQuestions(
                asRecord(parseJsonColumn(row.payload))?.questions,
              ),
            },
          ];
    });
  }

  /**
   * When and in what words the user last wrote to this chat in its open turn,
   * newest first; none for a turn no person opened. An answer to a question counts
   * from when it was asked: what came meanwhile is not what it is about.
   */
  async saidThisTurn(
    chatRunId: string,
  ): Promise<{ text: string; saidAt: number }[]> {
    return (await this.usersWords(chatRunId)).map(({ text, saidAt, card }) => ({
      text,
      saidAt: card?.askedAt ?? saidAt,
    }));
  }

  /** What the user said to this chat in its open turn, newest first: messages, and answers to its own questions. */
  private async usersWords(chatRunId: string): Promise<UsersWords[]> {
    const em = this.em.fork();
    const since = await this.itemDao.openTurnStartedAt(chatRunId, em);
    if (since === null) {
      return [];
    }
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
      if (row.role === 'user' && row.createdAt >= since) {
        for (const id of asArray(payload?.cardIds)) {
          carried.add(textOf(id));
        }
      }
    }
    return rows
      .flatMap((row): UsersWords[] => {
        const payload = asRecord(parseJsonColumn(row.payload));
        const inTurn = row.createdAt >= since;
        if (payload === null) {
          return [];
        }
        if (row.kind === 'message') {
          return row.role === 'user' &&
            inTurn &&
            asArray(payload.cardIds).length === 0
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
        return row.kind === 'approval_verdict' &&
          payload.allow === true &&
          payload.via === undefined &&
          typeof payload.answer === 'string' &&
          request !== null &&
          request.toolName !== HOST_THREAD_QUESTION_CARD &&
          questions.length > 0 &&
          (inTurn || carried.has(id))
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

  private imagesOf(
    chatRunId: string,
    ids: readonly string[],
  ): SendMessageImage[] {
    return ids.flatMap((id) => {
      try {
        const { mediaType, bytes } = this.attachments.read(chatRunId, id);
        return [{ mediaType, data: bytes.toString('base64') }];
      } catch (error) {
        this.logger.warn(
          `picture ${id} of chat ${chatRunId} not sent with its answer: ${error instanceof Error ? error.message : String(error)}`,
        );
        return [];
      }
    });
  }
}

/** When the user wrote a message: the press, for one that waited on a phone or in the queue. */
function pressedAt(row: WireRow, payload: Record<string, unknown>): number {
  const pressed = Date.parse(textOf(asRecord(payload.pressTrace)?.pressedAt));
  const stored = row.createdAt.getTime();
  return Number.isNaN(pressed) ? stored : Math.min(pressed, stored);
}

function composeAnswer(
  questions: readonly CardQuestion[],
  { answers }: AnswerQuestionInput,
):
  | { answer: string; chosen: CardQuestion['options'][number][] }
  | { problem: string } {
  const byQuestion = new Map(
    answers.map((answer) => [answer.question, answer]),
  );
  if (
    byQuestion.size !== answers.length ||
    answers.some(({ question }) => question > questions.length)
  ) {
    return {
      problem: `The request has ${questions.length} question(s); give each one entry, numbered from 1.`,
    };
  }
  const values: string[] = [];
  const chosen: CardQuestion['options'][number][] = [];
  for (const [index, question] of questions.entries()) {
    const given = byQuestion.get(index + 1);
    const picked = (given?.choose ?? []).map((label) =>
      question.options.find(
        (option) => comparable(option.label) === comparable(label),
      ),
    );
    const known = picked.filter((option) => option !== undefined);
    if (known.length !== picked.length) {
      return {
        problem: `Question ${index + 1} has no such option. Its options: ${question.options.map(({ label }) => label).join(' | ') || 'none, answer in text'}.`,
      };
    }
    if (known.length > 1 && !question.multiSelect) {
      return { problem: `Question ${index + 1} takes one option.` };
    }
    const value = [...known.map(({ label }) => label), given?.text ?? '']
      .filter((part) => part !== '')
      .join(', ');
    if (value === '') {
      return { problem: `Question ${index + 1} has no answer.` };
    }
    chosen.push(...known);
    values.push(value);
  }
  const answer = combinedAnswer(values, questions);
  return answer.length > MAX_ANSWER_LENGTH
    ? { problem: 'The answer is too long.' }
    : { answer, chosen };
}
