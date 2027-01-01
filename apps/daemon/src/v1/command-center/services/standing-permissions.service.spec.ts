import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CardQuestion } from '../../agents/adapters/adapter.types';
import {
  HOST_THREAD_QUESTION_CARD,
  type RunWire,
  type TellPermission,
  type ThreadPermission,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { AnswerOutbox } from '../../agents/services/answer-outbox.service';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import type { ChatService } from '../../agents/services/chat.service';
import { CommandCenterOpsBroker } from '../../agents/services/command-center-ops.broker';
import type { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { UsersWordsService } from '../../agents/services/users-words.service';
import { AnswerImagesService } from '../../teams/services/answer-images.service';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import type { ThreadDeliveryService } from '../../teams/services/thread-delivery.service';
import { commandCenterDb } from '../__tests__/command-center-db';
import { CommandCenterRosterDao } from '../dao/command-center-roster.dao';
import { StandingPermissionDao } from '../dao/standing-permission.dao';
import { AnswerForUserService } from './answer-for-user.service';
import type { CommandCenterService } from './command-center.service';
import type { CommandCenterChatService } from './command-center-chat.service';
import type { CommandCenterEventBus } from './command-center-events.bus';
import { CommandCenterOpsService } from './command-center-ops.service';
import type { CommandCenterStartsService } from './command-center-starts.service';
import { StandingPermissionsService } from './standing-permissions.service';
import type { UserItemsService } from './user-items.service';

const MANAGER = 'manager-1';
const PROJECT_CHAT = 'project-chat';
const THREAD = 'thread-1';
const OTHER = 'thread-2';
const TEAM = 'team-1';
const WORDS =
  'Передаем всем, что я иду спать. Пускай все доделывают сами, вмержат сами. Если ко мне есть какие-то вопросы, пускай выбирают рекомендованные. На утро пришли мне общий отчет.';
const QUOTE =
  'Пускай все доделывают сами, вмержат сами. Если ко мне есть какие-то вопросы, пускай выбирают рекомендованные.';
const BOTH: TellPermission = {
  user_words: QUOTE,
  allows: ['recommended', 'merge'],
};
const HOUR = 60 * 60_000;

const option = (label: string, description: string | null = null) => ({
  label,
  description,
  preview: null,
});
const question = (
  over: Partial<CardQuestion> & Pick<CardQuestion, 'options'>,
): CardQuestion => ({
  header: null,
  question: 'Какой вариант?',
  multiSelect: false,
  ...over,
});
const MERGE = question({
  header: 'Вливать самим?',
  question: 'Влить второй PR самому? Слияние в develop сразу выпускает бету.',
  options: [
    option('Да, влить после всех проверок (советую)'),
    option('Нет, дождаться меня'),
  ],
});
const MERGE_ANSWER = 'Да, влить после всех проверок (советую)';

describe('a permission the user gave the manager', () => {
  let db: Awaited<ReturnType<typeof commandCenterDb>>;
  let approvals: ApprovalRegistry;
  let bus: AgentEventBus;
  let permissions: StandingPermissionsService;
  let ops: CommandCenterOpsService;
  let received: { card: string; answer: string | undefined }[];
  let sent: { toRunId: string; permission?: ThreadPermission }[];
  let toldEnded: string[];
  let announced: string[];
  let refuseSend: boolean;
  let notices: object[];
  let roster: { handle: string; runId: string; title: string }[];
  let seq: number;

  function build(): void {
    const items = new ItemDao(db.em);
    const words = new UsersWordsService(db.em, items);
    approvals = new ApprovalRegistry();
    const chats = {
      announceAwaiting: (runId: string) => announced.push(runId),
    } as unknown as ChatService;
    const executor = {
      announceAwaiting: (runId: string) => announced.push(runId),
    } as unknown as TeamExecutorService;
    const answers = new AnswerImagesService(
      db.em,
      new RunDao(db.em),
      approvals,
      chats,
      executor,
      bus,
      {} as RunNoticeWriter,
      {} as AttachmentStoreService,
      {
        holdPictures: () => undefined,
        takePictures: () => null,
      } as unknown as AnswerOutbox,
    );
    const delivery = {
      send: async (draft: {
        toRunId: string;
        permission?: ThreadPermission;
      }) => {
        if (refuseSend) {
          throw new Error('gone');
        }
        sent.push(draft);
        return { outcome: 'joined', title: draft.toRunId };
      },
      tellPermissionEnded: async (_from: unknown, runId: string) => {
        toldEnded.push(runId);
      },
      deliverBehindAnswer: async () => undefined,
    } as unknown as ThreadDeliveryService;
    const events = {
      publishChanged: () => undefined,
    } as unknown as CommandCenterEventBus;
    permissions = new StandingPermissionsService(
      db.em,
      new StandingPermissionDao(db.em),
      new RunDao(db.em),
      items,
      words,
      approvals,
      answers,
      delivery,
      chats,
      executor,
      bus,
      events,
      {
        info: async (runId: string, _message: string, fields: unknown) => {
          notices.push({ runId, ...(fields as object) });
        },
      } as unknown as RunNoticeWriter,
    );
    ops = new CommandCenterOpsService(
      db.em,
      new RunDao(db.em),
      new CommandCenterOpsBroker(),
      delivery,
      new CommandCenterRosterDao(db.em),
      {
        rosterThreads: async () =>
          roster.map((entry) => ({
            entry: { ...entry, threadRunId: entry.runId, note: null },
            run: { id: entry.runId, title: entry.title, archivedAt: null },
            done: false,
          })),
      } as unknown as CommandCenterChatService,
      {} as CommandCenterStartsService,
      events,
      chats,
      {
        cardsOf: async (
          _manager: string,
          runs: { id: string; title: string }[],
        ) =>
          runs.map((run) => ({
            handle: run.id,
            run: { ...run, status: 'completed', pullRequests: [] },
            contact: {},
            task: null,
          })),
        pendingStartsOf: async () => 0,
      } as unknown as CommandCenterService,
      { listOfManager: async () => [] } as unknown as UserItemsService,
      new AnswerForUserService(
        db.em,
        items,
        approvals,
        answers,
        {} as AttachmentStoreService,
        words,
      ),
      permissions,
    );
  }

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-12-31T21:19:00Z'),
    });
    db = await commandCenterDb();
    await db.seedRun(MANAGER, { commandCenter: true });
    await db.seedRun(PROJECT_CHAT, { editsProjectId: 'project-1' });
    await db.seedRun(THREAD);
    await db.seedRun(OTHER);
    await db.seedRun(TEAM, { teamId: 'dev-team' });
    roster = [
      { handle: 't1', runId: THREAD, title: 'Orchestration' },
      { handle: 't2', runId: OTHER, title: 'Docs' },
      { handle: 't3', runId: TEAM, title: 'Team' },
    ];
    bus = new AgentEventBus();
    received = [];
    sent = [];
    toldEnded = [];
    announced = [];
    refuseSend = false;
    notices = [];
    seq = 0;
    build();
    await permissions.onModuleInit();
  });
  afterEach(async () => {
    permissions.onModuleDestroy();
    vi.useRealTimers();
    await db.orm.close(true);
  });

  const now = () => new Date();
  const userTypes = (text: string, extra: Record<string, unknown> = {}) =>
    db.seedItem(
      MANAGER,
      seq++,
      now(),
      'message',
      { text, typedAt: now().toISOString(), ...extra },
      { role: 'user' },
    );

  const tell = (
    permission: TellPermission | undefined,
    to: string[] = ['t1'],
    from = MANAGER,
  ) =>
    ops.tell(from, {
      to,
      message: 'Доделывайте сами.',
      expect_reply: false,
      ...(permission === undefined ? {} : { permission }),
    });

  /** A question of a thread as every path puts it up: the row, then the registry. */
  async function asks(
    runId: string,
    questions: CardQuestion[],
    over: Partial<Parameters<ApprovalRegistry['track']>[0]> = {},
  ): Promise<string> {
    const card = `card-${seq}`;
    await db.seedItem(runId, seq++, now(), 'approval_request', {
      id: card,
      toolName: 'ask_user_question',
      questions,
    });
    approvals.track({
      runId,
      memberId: 'agent',
      requestId: card,
      toolName: 'ask_user_question',
      input: {},
      question: true,
      respond: (_allow, answer) => {
        received.push({ card, answer });
        return Promise.resolve();
      },
      ...over,
    });
    return card;
  }
  const isLeftToUser = (runId: string) =>
    vi.waitFor(() => {
      expect(approvals.waitingOnUser(runId)).toHaveLength(1);
      expect(approvals.awaitingFor(runId)).not.toBeNull();
    });
  const isAnswered = (card: string, answer: string) =>
    vi.waitFor(() => expect(received).toEqual([{ card, answer }]));

  it('answers a merge card the thread raised after the user spoke, and never shows it as waiting', async () => {
    await userTypes(WORDS);
    await expect(tell(BOTH)).resolves.toMatchObject({
      permission: { status: 'given', until: '2027-01-01T09:19:00.000Z' },
    });

    const waits: unknown[] = [];
    const card = await asks(THREAD, [MERGE]);
    waits.push(approvals.awaitingFor(THREAD), approvals.waitingOnUser(THREAD));

    await isAnswered(card, MERGE_ANSWER);
    expect(waits).toEqual([null, []]);
    expect(announced).toEqual([]);
  });

  it('answers it hours later, after the manager ended its turn and the daemon restarted', async () => {
    await userTypes(WORDS);
    await tell(BOTH);
    await db.seedItem(MANAGER, seq++, now(), 'turn_complete');
    vi.setSystemTime(Date.now() + 8 * HOUR);
    permissions.onModuleDestroy();
    build();
    const card = await asks(THREAD, [MERGE]);
    expect(approvals.awaitingFor(THREAD)).toBe('question');

    await permissions.onModuleInit();
    await permissions.reviewStanding();

    await isAnswered(card, MERGE_ANSWER);
  });

  it('answers a card that already stood when the user spoke', async () => {
    const card = await asks(THREAD, [MERGE]);
    await userTypes(WORDS);
    await tell(BOTH);

    await isAnswered(card, MERGE_ANSWER);
  });

  it('answers the card of any member of a named team, as the user', async () => {
    await userTypes(WORDS);
    await tell(BOTH, ['t3']);
    const card = await asks(TEAM, [MERGE], { memberId: 'middle' });

    await isAnswered(card, MERGE_ANSWER);
    expect(
      approvals.verdictRow(TEAM, 'approval_verdict', { id: card, allow: true }),
    ).toMatchObject({ via: 'manager', userWords: QUOTE, ahead: true });
  });

  it('hands the thread the words, the end and what is allowed beside the message', async () => {
    await userTypes(WORDS);
    await tell(BOTH);

    expect(sent).toMatchObject([
      {
        toRunId: THREAD,
        permission: {
          words: QUOTE,
          until: '2027-01-01T09:19:00.000Z',
          allows: ['merge', 'recommended'],
        },
      },
    ]);
    expect(notices).toEqual([
      {
        runId: MANAGER,
        permissionGiven: {
          threads: 1,
          until: '2027-01-01T09:19:00.000Z',
          allows: ['merge', 'recommended'],
        },
      },
    ]);
  });

  it('reports every question answered this way and the option taken', async () => {
    await userTypes(WORDS);
    await tell(BOTH);
    await asks(THREAD, [MERGE]);

    await vi.waitFor(async () =>
      expect((await permissions.list())[0]!.threads).toEqual([
        { runId: THREAD, title: THREAD, answered: 1 },
      ]),
    );
    expect(
      (await ops.read(MANAGER)).threads.find(({ runId }) => runId === THREAD),
    ).toMatchObject({
      permissions: [
        {
          words: QUOTE,
          stands: true,
          answered: [{ question: MERGE.question, answer: MERGE_ANSWER }],
        },
      ],
    });
  });

  it('still reports a permission of a week on its fifth day', async () => {
    await userTypes('Пусть вливают сами до 6 января, 12:00.');
    await tell({
      user_words: 'Пусть вливают сами до 6 января, 12:00',
      allows: ['merge'],
      until: new Date(Date.now() + 6 * 24 * HOUR).toISOString(),
    });

    vi.setSystemTime(new Date(Date.now() + 5 * 24 * HOUR));

    expect([...(await permissions.reportOf([THREAD])).keys()]).toEqual([
      THREAD,
    ]);
  });

  describe('gives nothing, and sends nothing, for', () => {
    const refused = async (permission: TellPermission, code: string) => {
      await expect(tell(permission)).resolves.toMatchObject({
        sent: [],
        permission: { status: 'refused', code },
      });
      expect(sent).toEqual([]);
      await asks(THREAD, [MERGE]);
      await isLeftToUser(THREAD);
      expect(received).toEqual([]);
    };

    it('words the user never wrote', async () => {
      await userTypes('Как дела у тредов?');
      await refused(BOTH, 'NOT_USERS_WORDS');
    });

    it.each([
      ['a line they quoted', `Посмотри, что пишет агент:\n> ${WORDS}`],
      ['code they pasted', `Вот лог:\n\`\`\`\n${WORDS}\n\`\`\``],
    ])('%s', async (_name, text) => {
      await userTypes(text);
      await refused(BOTH, 'NOT_USERS_WORDS');
    });

    it('the text of a button an agent made, and a report of an agent', async () => {
      await userTypes(WORDS, { typedAt: undefined, byGeniro: true });
      await db.seedItem(
        MANAGER,
        seq++,
        now(),
        'message',
        { text: WORDS },
        { role: 'user' },
      );
      await db.seedItem(MANAGER, seq++, now(), 'system', { message: WORDS });
      await refused(BOTH, 'NOT_USERS_WORDS');
    });

    it("an answer to another thread's card shown in the manager's chat", async () => {
      await db.seedItem(MANAGER, seq++, now(), 'approval_request', {
        id: 'relay',
        toolName: HOST_THREAD_QUESTION_CARD,
        input: { questions: [MERGE] },
      });
      await db.seedItem(MANAGER, seq++, now(), 'approval_verdict', {
        id: 'relay',
        allow: true,
        answer: WORDS,
      });
      await refused(BOTH, 'NOT_USERS_WORDS');
    });

    it("the manager's own question, when the user picked another answer", async () => {
      const own = [
        question({
          question: QUOTE,
          options: [option('Пусть вливают сами'), option('Пока не надо')],
        }),
        question({ question: 'Кому?', options: [option('Всем')] }),
      ];
      await userTypes('Что с тредами?');
      await db.seedItem(MANAGER, seq++, now(), 'approval_request', {
        id: 'own',
        toolName: 'ask_user_question',
        questions: own,
      });
      await db.seedItem(MANAGER, seq++, now(), 'approval_verdict', {
        id: 'own',
        allow: true,
        answer: `${QUOTE}: Пока не надо\nКому?: Всем`,
      });
      await refused(BOTH, 'NOT_USERS_WORDS');
    });

    it('a merge the words do not mention', async () => {
      await userTypes('Если есть вопросы, берите рекомендованное.');
      await refused(
        {
          user_words: 'Если есть вопросы, берите рекомендованное.',
          allows: ['recommended', 'merge'],
        },
        'NOT_SAID',
      );
    });

    it('a quote cut out of a refusal', async () => {
      await userTypes('Доделывайте, но не вливайте сами до утра.');
      await refused(
        { user_words: 'вливайте сами', allows: ['merge'] },
        'NOT_SAID',
      );
    });

    it('a time nobody named', async () => {
      await userTypes(WORDS);
      await refused({ ...BOTH, until: '2027-01-05T09:00:00Z' }, 'BAD_UNTIL');
    });

    it("a project's own chat", async () => {
      await expect(tell(BOTH, ['t1'], PROJECT_CHAT)).resolves.toMatchObject({
        sent: [],
        permission: { status: 'refused', code: 'ONLY_MANAGER' },
      });
      expect(sent).toEqual([]);
    });

    it('words whose permission the user has already ended', async () => {
      await userTypes(WORDS);
      await tell(BOTH);
      await permissions.endGroup((await permissions.list())[0]!.id);
      sent.length = 0;
      await refused(BOTH, 'NOT_USERS_WORDS');
    });
  });

  it("takes the option the user picked on the manager's own question", async () => {
    await userTypes('Что с тредами?');
    await db.seedItem(MANAGER, seq++, now(), 'approval_request', {
      id: 'own',
      toolName: 'ask_user_question',
      questions: [
        question({
          options: [option('Пусть вливают сами'), option('Пока не надо')],
        }),
      ],
    });
    await db.seedItem(MANAGER, seq++, now(), 'approval_verdict', {
      id: 'own',
      allow: true,
      answer: 'Пусть вливают сами',
    });

    await expect(
      tell({ user_words: 'Пусть вливают сами', allows: ['merge'] }),
    ).resolves.toMatchObject({ permission: { status: 'given' } });
  });

  it('allows nothing with a message alone', async () => {
    await userTypes(WORDS);
    await tell(undefined);
    await asks(THREAD, [MERGE]);

    await isLeftToUser(THREAD);
    expect(sent[0]).not.toHaveProperty('permission');
  });

  it('leaves a thread the call did not name to the user', async () => {
    await userTypes(WORDS);
    await tell(BOTH);
    await asks(OTHER, [MERGE]);

    await isLeftToUser(OTHER);
    expect(received).toEqual([]);
  });

  it('gives nothing to a thread the message was refused by', async () => {
    refuseSend = true;
    await userTypes(WORDS);
    await expect(tell(BOTH)).resolves.not.toHaveProperty('permission');
    await asks(THREAD, [MERGE]);

    await isLeftToUser(THREAD);
  });

  it('ends at the time the user named', async () => {
    await userTypes('Пусть вливают сами до 7 утра.');
    await tell({
      user_words: 'Пусть вливают сами до 7 утра',
      allows: ['merge'],
      until: '2027-01-01T03:00:00Z',
    });
    vi.setSystemTime(new Date('2027-01-01T03:00:00Z'));
    await asks(THREAD, [MERGE]);

    await isLeftToUser(THREAD);
    await expect(permissions.list()).resolves.toEqual([]);
  });

  describe('leaves to the user', () => {
    const recommended = (label: string, over: Partial<CardQuestion> = {}) =>
      question({
        ...over,
        options: [option(`${label} (Recommended)`), option('No')],
      });

    it.each<[string, CardQuestion[], Record<string, unknown>?]>([
      ['a deletion', [recommended('Удалить старую таблицу')]],
      [
        'a short yes to a deletion',
        [
          recommended('Да', {
            question: 'Старые записи будут удалены. Продолжить?',
          }),
        ],
      ],
      [
        'a merge that deletes too',
        [
          recommended('Да, влить', {
            question: 'Влить и удалить старую таблицу?',
          }),
        ],
      ],
      ['production', [recommended('Roll out to production')]],
      ['a message sent', [recommended('Отправить письмо клиенту')]],
      ['a payment', [recommended('Оплатить тариф')]],
      ['a secret', [{ ...recommended('Use this key'), secret: true }]],
      [
        'a question with no recommended option',
        [question({ options: [option('A'), option('B')] })],
      ],
      [
        'a question with two',
        [
          question({
            options: [option('A (рекомендую)'), option('B (советую)')],
          }),
        ],
      ],
      [
        'two questions, one without a mark',
        [recommended('Keep it'), question({ options: [option('A')] })],
      ],
      ['leave to run a command', [], { question: false, toolName: 'Bash' }],
    ])('%s', async (_name, questions, over) => {
      await userTypes(WORDS);
      await tell(BOTH);
      await asks(THREAD, questions, over);

      await isLeftToUser(THREAD);
      expect(received).toEqual([]);
    });

    it('a merge when only the recommended answers were allowed', async () => {
      await userTypes('На вопросы берите рекомендованное.');
      await tell({
        user_words: 'На вопросы берите рекомендованное',
        allows: ['recommended'],
      });
      await asks(THREAD, [MERGE]);

      await isLeftToUser(THREAD);
      expect(announced).toEqual([THREAD]);
    });

    it('any other question when only merging was allowed', async () => {
      await userTypes('Доделайте и влейте сами.');
      await tell({ user_words: 'Доделайте и влейте сами', allows: ['merge'] });
      await asks(THREAD, [recommended('Two columns')]);
      await isLeftToUser(THREAD);

      const card = await asks(OTHER, [MERGE]);
      expect(card).toBeTruthy();
      await tell({ user_words: 'Доделайте и влейте сами', allows: ['merge'] }, [
        't2',
      ]);
      await isAnswered(card, MERGE_ANSWER);
    });
  });

  describe('ended by the user', () => {
    beforeEach(async () => {
      await userTypes(WORDS);
      await tell(BOTH, ['t1', 't2']);
    });

    it('answers nothing more and tells every thread', async () => {
      await permissions.endGroup((await permissions.list())[0]!.id);
      await asks(THREAD, [MERGE]);

      await isLeftToUser(THREAD);
      expect(received).toEqual([]);
      expect(toldEnded.sort()).toEqual([THREAD, OTHER]);
      await expect(permissions.list()).resolves.toEqual([]);
    });

    it('for one thread leaves the other with it', async () => {
      await permissions.endGroup((await permissions.list())[0]!.id, THREAD);
      await asks(THREAD, [MERGE]);
      await isLeftToUser(THREAD);
      const card = await asks(OTHER, [MERGE]);

      await isAnswered(card, MERGE_ANSWER);
    });

    it('while an answer is being worked out sends no answer', async () => {
      const { id } = (await permissions.list())[0]!;
      const read = ItemDao.prototype.rowsByPayloadId;
      const pressed = vi
        .spyOn(ItemDao.prototype, 'rowsByPayloadId')
        .mockImplementationOnce(async function (this: ItemDao, ...args) {
          const rows = await read.apply(this, args);
          void permissions.endGroup(id);
          await vi.waitFor(async () =>
            expect(await permissions.list()).toEqual([]),
          );
          return rows;
        });
      await asks(THREAD, [MERGE]);

      await isLeftToUser(THREAD);
      expect(received).toEqual([]);
      pressed.mockRestore();
    });

    it('through the manager ends it for the threads named', async () => {
      await expect(tell({ end: true })).resolves.toMatchObject({
        permission: { status: 'ended' },
      });
      await asks(THREAD, [MERGE]);

      await isLeftToUser(THREAD);
      expect(toldEnded).toEqual([THREAD]);
    });
  });

  it('ends with the archived thread and with the deleted manager', async () => {
    await userTypes(WORDS);
    await tell(BOTH, ['t1', 't2']);
    bus.publishRunsChanged([
      { id: THREAD, archivedAt: now().toISOString() } as RunWire,
    ]);
    await vi.waitFor(async () =>
      expect((await permissions.list())[0]!.threads).toHaveLength(1),
    );

    bus.publishRunDeleted(MANAGER);
    await vi.waitFor(async () => expect(await permissions.list()).toEqual([]));
    await asks(OTHER, [MERGE]);
    await isLeftToUser(OTHER);
  });
});
