import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CardQuestion } from '../../agents/adapters/adapter.types';
import {
  type AnswerQuestionInput,
  HOST_THREAD_QUESTION_CARD,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { AnswerOutbox } from '../../agents/services/answer-outbox.service';
import {
  ApprovalRegistry,
  type SpokenFor,
} from '../../agents/services/approval-registry';
import type { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import { UsersWordsService } from '../../agents/services/users-words.service';
import { CopiedCards } from '../../machine-chats/services/copied-cards.service';
import type { ChatAsk } from '../../machines/machines.types';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { AnswerImagesService } from '../../teams/services/answer-images.service';
import { commandCenterDb } from '../__tests__/command-center-db';
import { AnswerForUserService } from './answer-for-user.service';

const MANAGER = 'manager-1';
const THREAD = { handle: 't1', runId: 'thread-1', title: 'Webhook retries' };
const START = Date.parse('2026-12-26T10:00:00.000Z');
const at = (minute: number) => new Date(START + minute * 60_000);

const option = (label: string, description: string | null = null) => ({
  label,
  description,
  preview: null,
});

const BACKOFF: CardQuestion = {
  question: 'Which backoff for the webhook queue?',
  header: null,
  options: [option('Linear'), option('Exponential (Recommended)')],
  multiSelect: false,
};

describe('AnswerForUserService', () => {
  let db: Awaited<ReturnType<typeof commandCenterDb>>;
  let approvals: ApprovalRegistry;
  let received: { requestId: string; answer: string | undefined }[];
  let sent: { images: unknown[]; spoken?: SpokenFor }[];
  let service: AnswerForUserService;
  let seq: number;

  beforeEach(async () => {
    db = await commandCenterDb();
    await db.seedRun(MANAGER, { commandCenter: true });
    await db.seedRun(THREAD.runId);
    await db.seedRun('thread-2');
    seq = 0;
    received = [];
    sent = [];
    approvals = new ApprovalRegistry();
    const answers = {
      answer: (
        runId: string,
        requestId: string,
        answer: { text: string; images: unknown[]; spoken?: SpokenFor },
        via: 'manager',
      ) => {
        sent.push(answer);
        if (
          !approvals.resolve(
            runId,
            requestId,
            true,
            answer.text,
            undefined,
            via,
            answer.spoken,
          )
        ) {
          throw new ConflictException('QUESTION_CLOSED', 'closed');
        }
        return approvals.acceptedOf(runId, requestId)!;
      },
    };
    service = new AnswerForUserService(
      db.em,
      new ItemDao(db.em),
      approvals,
      answers as unknown as AnswerImagesService,
      {
        read: () => ({ mediaType: 'image/png', bytes: Buffer.from('pic') }),
      } as unknown as AttachmentStoreService,
      new UsersWordsService(db.em, new ItemDao(db.em)),
    );
  });

  afterEach(async () => {
    vi.useRealTimers();
    await db.orm.close(true);
  });

  async function asks(
    requestId: string,
    questions: CardQuestion[],
    {
      runId = THREAD.runId,
      minute = 1,
      question = true,
      toolName = 'ask_user_question',
      input = {},
      taken = Promise.resolve(),
    }: {
      runId?: string;
      minute?: number;
      question?: boolean;
      toolName?: string;
      input?: unknown;
      taken?: Promise<void>;
    } = {},
  ): Promise<void> {
    await db.seedItem(runId, seq++, at(minute), 'approval_request', {
      id: requestId,
      toolName,
      questions,
    });
    approvals.track({
      runId,
      memberId: 'agent',
      requestId,
      toolName,
      input,
      question,
      origin: 'geniro',
      respond: (_allow, answer) => {
        received.push({ requestId, answer });
        return taken;
      },
    });
  }

  const userSays = (
    text: string,
    minute = 5,
    extra: Record<string, unknown> = {},
  ): Promise<void> =>
    db.seedItem(
      MANAGER,
      seq++,
      at(minute),
      'message',
      { text, ...extra },
      { role: 'user' },
    );

  const answer = (over: Partial<AnswerQuestionInput> = {}) =>
    service.answer(MANAGER, THREAD, [THREAD.runId, 'thread-2'], {
      thread: 't1',
      request: 'card-1',
      answers: [{ question: 1, choose: ['Exponential (Recommended)'] }],
      user_words: 'take exponential',
      ...over,
    });

  it('sends the answer the user gave in words, and keeps their words with it', async () => {
    await asks('card-1', [BACKOFF]);
    await userSays('For the webhooks take exponential');

    await expect(answer()).resolves.toMatchObject({
      status: 'answered',
      thread: 't1',
      answer: 'Exponential (Recommended)',
      delivered: true,
    });
    expect(received).toEqual([
      { requestId: 'card-1', answer: 'Exponential (Recommended)' },
    ]);
    expect(
      approvals.verdictRow(THREAD.runId, 'approval_verdict', { id: 'card-1' }),
    ).toEqual({
      id: 'card-1',
      via: 'manager',
      userWords: 'take exponential',
    });
  });

  it('answers each question of a card under its own label, as the card itself would', async () => {
    await asks('card-1', [
      BACKOFF,
      { ...BACKOFF, question: 'How many tries?', options: [] },
    ]);
    await userSays('take exponential, seven tries');

    await answer({
      answers: [
        { question: 2, choose: [], text: 'seven' },
        { question: 1, choose: ['exponential (recommended)'] },
      ],
      user_words: 'take exponential, seven tries',
    });

    expect(received[0]?.answer).toBe(
      'Which backoff for the webhook queue?: Exponential (Recommended)\nHow many tries?: seven',
    );
  });

  it('sends the pictures of the message with the first answer it gives', async () => {
    await asks('card-1', [BACKOFF]);
    await userSays('take exponential', 5, {
      images: [{ id: 'pic-1', mediaType: 'image/png' }],
    });

    await answer();

    expect(sent[0]?.images).toHaveLength(1);
  });

  it('counts an answer to a question from when it was asked, so it never names what came after', async () => {
    await userSays('this is not needed', 1);
    await db.seedItem(MANAGER, seq++, at(2), 'approval_request', {
      id: 'ask-1',
      toolName: 'ask_user_question',
      questions: [{ ...BACKOFF, options: [option('Item 1: not needed')] }],
    });
    await db.seedItem(MANAGER, seq++, at(9), 'approval_verdict', {
      id: 'ask-1',
      allow: true,
      answer: 'Item 1: not needed',
    });

    expect(await service.saidThisTurn(MANAGER)).toEqual([
      { text: 'Item 1: not needed', saidAt: at(2).getTime() },
      { text: 'this is not needed', saidAt: at(1).getTime() },
    ]);
  });

  it('says so when the agent has not taken the answer yet', async () => {
    await asks('card-1', [BACKOFF]);
    await userSays('take exponential');
    vi.spyOn(approvals.listByRun(THREAD.runId)[0]!, 'respond').mockReturnValue(
      new Promise(() => {}),
    );
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });

    const pending = answer();
    await vi.waitFor(() => expect(sent).toHaveLength(1), { interval: 1 });
    await vi.advanceTimersByTimeAsync(30_000);

    await expect(pending).resolves.toMatchObject({ delivered: false });
  });

  describe('sends nothing', () => {
    const refusal = async (
      result: ReturnType<typeof answer>,
      code: string,
    ): Promise<void> => {
      await expect(result).resolves.toMatchObject({ status: 'refused', code });
      expect(received).toEqual([]);
      expect(sent).toEqual([]);
    };

    it('to a question already answered or replaced', async () => {
      await userSays('take exponential');
      await refusal(answer(), 'QUESTION_CLOSED');
    });

    it('to a thread whose server did not take the answer', async () => {
      await asks('backoff-there', [BACKOFF], {
        taken: Promise.reject(new Error('Dev server does not answer')),
      });
      await userSays('take exponential');
      expect(await answer({ request: 'backoff-there' })).toMatchObject({
        status: 'refused',
        reason:
          'The answer did not reach the thread: Dev server does not answer',
      });
    });

    it('for a permission, a secret and a card only the Mac approves', async () => {
      await userSays('take exponential');
      await asks('permission', [], { question: false, toolName: 'Bash' });
      await asks('secret', [{ ...BACKOFF, secret: true }]);
      await asks('mac', [BACKOFF], {
        toolName: 'save_mcp_server',
        input: { macOnly: true },
      });
      for (const request of ['permission', 'secret', 'mac']) {
        await refusal(answer({ request }), 'ONLY_USER');
      }
    });

    it('for words the user did not write, or wrote before the thread asked', async () => {
      await asks('card-1', [BACKOFF], { minute: 5 });
      await userSays('take exponential', 6, {
        pressTrace: { pressedAt: at(4).toISOString() },
      });

      await refusal(answer({ user_words: 'use linear' }), 'NOT_USERS_WORDS');
      await refusal(answer(), 'NOT_USERS_WORDS');
    });

    it('for words of an earlier turn', async () => {
      await asks('card-1', [BACKOFF]);
      await userSays('take exponential');
      await db.seedItem(MANAGER, seq++, at(6), 'turn_complete');
      await userSays('and what about the docs?', 7);

      await refusal(answer(), 'NOT_USERS_WORDS');
    });

    it('for an option that is not there, two of one, or a question left out', async () => {
      await asks('card-1', [BACKOFF]);
      await userSays('take exponential');

      for (const answers of [
        [{ question: 1, choose: ['Fibonacci'] }],
        [{ question: 1, choose: ['Linear', 'Exponential (Recommended)'] }],
        [{ question: 1, choose: [] }],
        [{ question: 2, choose: ['Linear'] }],
      ]) {
        await refusal(answer({ answers }), 'INVALID_ANSWER');
      }
    });

    it('for a bare yes while two questions are open', async () => {
      await asks('card-1', [{ ...BACKOFF, options: [option('Yes')] }]);
      await asks('card-2', [BACKOFF], { runId: 'thread-2' });
      await userSays('yes');

      await refusal(
        answer({
          answers: [{ question: 1, choose: ['Yes'] }],
          user_words: 'yes',
        }),
        'ASK_FIRST',
      );
    });

    it.each([
      ['yes', 'Force-push?', 'Yes'],
      ['delete it', 'What about the old branch?', 'Go on'],
      ['да, публикуй', 'Что дальше?', 'Продолжить'],
      ['the second', 'What next?', 'Merge to main'],
    ])(
      'for "%s" to "%s" → %s, which cannot be taken back',
      async (words, question, label) => {
        await asks('card-1', [
          { ...BACKOFF, question, options: [option(label)] },
        ]);
        await userSays(words);

        await refusal(
          answer({
            answers: [{ question: 1, choose: [label] }],
            user_words: words,
          }),
          'ASK_FIRST',
        );
      },
    );
  });

  it('answers the question of a chat on a server that did not take the same answer before, and says it is delivered only then', async () => {
    const runs = new MachineRuns();
    vi.spyOn(runs, 'has').mockReturnValue(true);
    const acts = new MachineActs(runs);
    const there = vi.fn(async (_runId: string, _ask: ChatAsk) => ({
      taken: true,
    }));
    acts.use({ ask: there, act: vi.fn(), file: vi.fn() });
    const outbox = new AnswerOutbox(
      db.em,
      {} as never,
      {} as never,
      {} as never,
    );
    const cards = new CopiedCards(
      db.em,
      new ItemDao(db.em),
      approvals,
      outbox,
      acts,
      new AgentEventBus(),
    );
    const manager = new AnswerForUserService(
      db.em,
      new ItemDao(db.em),
      approvals,
      new AnswerImagesService(
        db.em,
        {} as never,
        approvals,
        {} as never,
        {} as never,
        new AgentEventBus(),
        {} as never,
        {} as never,
        outbox,
        acts,
      ),
      {
        read: () => ({ mediaType: 'image/png', bytes: Buffer.from('pic') }),
      } as unknown as AttachmentStoreService,
      new UsersWordsService(db.em, new ItemDao(db.em)),
    );
    await db.seedItem(THREAD.runId, seq++, at(1), 'approval_request', {
      id: 'card-1',
      toolName: 'ask_user_question',
      questions: [BACKOFF],
    });
    await userSays('take exponential', 5, {
      images: [{ id: 'pic-1', mediaType: 'image/png' }],
    });
    const give = () =>
      manager.answer(MANAGER, THREAD, [THREAD.runId], {
        thread: 't1',
        request: 'card-1',
        answers: [{ question: 1, choose: ['Exponential (Recommended)'] }],
        user_words: 'take exponential',
      });

    await cards.refresh(THREAD.runId, true);
    there.mockRejectedValueOnce(new Error('Dev server does not answer'));
    await expect(give()).resolves.toMatchObject({ status: 'refused' });
    await cards.refresh(THREAD.runId, true);

    await expect(give()).resolves.toMatchObject({
      status: 'answered',
      delivered: true,
    });
    expect(there).toHaveBeenCalledTimes(2);
    expect(there).toHaveBeenLastCalledWith(
      THREAD.runId,
      expect.objectContaining({
        request: 'card-1',
        images: [{ mediaType: 'image/png', data: 'cGlj' }],
        userWords: 'take exponential',
      }),
    );
  });

  it('answers one question with the same words, never a second', async () => {
    await asks('card-1', [BACKOFF]);
    await asks('card-2', [BACKOFF], { minute: 2 });
    await userSays('take exponential');

    await answer();

    await expect(
      answer({ request: 'card-2', user_words: 'exponential' }),
    ).resolves.toMatchObject({ status: 'refused', code: 'ASK_FIRST' });
    expect(received).toHaveLength(1);
  });

  describe("once the user answered the manager's own question", () => {
    const PUSH = {
      ...BACKOFF,
      question: 'Force-push?',
      options: [option('Yes')],
    };
    const confirm = () =>
      answer({
        answers: [{ question: 1, choose: ['Yes'] }],
        user_words: 'Yes, do it',
      });

    async function managerAsked(
      question: string,
      { minute = 6, toolName = 'ask_user_question' } = {},
    ): Promise<void> {
      await db.seedItem(MANAGER, seq++, at(minute), 'approval_request', {
        id: 'own',
        toolName,
        questions: [{ ...BACKOFF, question, options: [option('Yes, do it')] }],
      });
      await db.seedItem(MANAGER, seq++, at(minute + 1), 'approval_verdict', {
        id: 'own',
        allow: true,
        answer: 'Yes, do it',
      });
    }

    beforeEach(async () => {
      await asks('card-1', [PUSH]);
      await userSays('yes');
    });

    it('sends an answer that cannot be taken back when the card named the thread and the act', async () => {
      await managerAsked('Force-push in “Webhook retries”?');

      await expect(confirm()).resolves.toMatchObject({ status: 'answered' });
      expect(received).toHaveLength(1);
    });

    it.each([
      ['another thread', 'Force-push in “Docs”?', {}],
      ['no act', 'Go on with “Webhook retries”?', {}],
      [
        'the thread itself, relayed',
        'Force-push in “Webhook retries”?',
        { toolName: HOST_THREAD_QUESTION_CARD },
      ],
    ])(
      'still sends nothing when the card named %s',
      async (_, question, over) => {
        await managerAsked(question, over);

        await expect(confirm()).resolves.toMatchObject({ status: 'refused' });
        expect(received).toEqual([]);
      },
    );
  });

  it('lists what each thread waits for, with its options and which one it recommends', async () => {
    await asks('card-1', [BACKOFF]);
    await asks('permission', [], { question: false, toolName: 'Bash' });

    const open = await service.openRequestsOf([THREAD.runId, 'thread-2']);

    expect(open.get('thread-2')).toEqual([]);
    expect(open.get(THREAD.runId)).toEqual([
      {
        request: 'card-1',
        askedAt: at(1).toISOString(),
        kind: 'question',
        onlyUser: false,
        tool: null,
        questions: [
          {
            question: BACKOFF.question,
            multiSelect: false,
            options: [
              { label: 'Linear', description: null, recommended: null },
              {
                label: 'Exponential (Recommended)',
                description: null,
                recommended: true,
              },
            ],
          },
        ],
      },
      {
        request: 'permission',
        askedAt: at(1).toISOString(),
        kind: 'approval',
        onlyUser: true,
        tool: 'Bash',
        questions: [],
      },
    ]);
  });
});
