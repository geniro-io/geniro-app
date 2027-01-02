import { ConflictException } from '@packages/common';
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
import { ThreadMessageDao } from '../../agents/dao/thread-message.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import type { AnswerOutbox } from '../../agents/services/answer-outbox.service';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import type { ChatService } from '../../agents/services/chat.service';
import { CommandCenterOpsBroker } from '../../agents/services/command-center-ops.broker';
import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import type { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import {
  ThreadInboxService,
  type ThreadMessageDraft,
} from '../../agents/services/thread-inbox.service';
import type { UserQuestionBroker } from '../../agents/services/user-question.broker';
import { UsersWordsService } from '../../agents/services/users-words.service';
import { THREAD_MESSAGE_MAX_CHARS } from '../../agents/utils/thread-message-text';
import { clearSecrets, registerSecret } from '../../diagnostics/utils/redact';
import type { ChatAsk } from '../../machines/machines.types';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineAnswerLost } from '../../machines/services/machine-client.service';
import type { MachineLinks } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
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
  'Передаем всем, что я иду спать. Пускай все доделывают сами, вмержат сами, кроме t2. Если ко мне есть какие-то вопросы, пускай выбирают рекомендованные.';
const GIVE: TellPermission = { give: true };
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

describe('a permission the user gave the manager', () => {
  let db: Awaited<ReturnType<typeof commandCenterDb>>;
  let approvals: ApprovalRegistry;
  let bus: AgentEventBus;
  let permissions: StandingPermissionsService;
  let ops: CommandCenterOpsService;
  let received: { card: string; answer: string | undefined }[];
  let forgotten: string[];
  let sent: { toRunId: string; permission?: ThreadPermission }[];
  let toldEnded: string[];
  let broughtBehind: string[];
  let refuseSend: boolean;
  let losesAnswer: boolean;
  let whileAsked: () => Promise<void>;
  let whileSent: () => Promise<void>;
  let isOnServer: boolean;
  let silent: boolean;
  let isRemoved: boolean;
  let linkStays: boolean;
  let machinesChange: () => void;
  let leaving: (machineId: string) => Promise<void>;
  /** What a lost message carried, which may come yet. */
  let onItsWay: ThreadMessageDraft;
  let joins: boolean;
  let inbox: ThreadInboxService;
  let notices: object[];
  let roster: { handle: string; runId: string; title: string }[];
  let seq: number;

  function build(): void {
    const items = new ItemDao(db.em);
    const words = new UsersWordsService(db.em, items);
    approvals = new ApprovalRegistry();
    const chats = {} as ChatService;
    const runs = new MachineRuns();
    if (isOnServer) {
      runs.add(THREAD, 'dev');
    }
    const acts = new MachineActs(runs);
    const there = async (runId: string, ask: ChatAsk) => {
      if (silent) {
        throw new ConflictException('MACHINE_UNREACHABLE', 'not answering');
      }
      return acts.perform(runId, ask);
    };
    acts.use({
      ask: there,
      askAt: (_machineId, runId, ask) => there(runId, ask),
    });
    const perform = acts.ask.bind(acts);
    vi.spyOn(acts, 'ask').mockImplementation(async (runId, ask) => {
      await whileAsked();
      return perform(runId, ask);
    });
    inbox = new ThreadInboxService(
      db.em,
      new ThreadMessageDao(db.em),
      new RunDao(db.em),
      bus,
      { readTextThrough: () => undefined } as unknown as AgentSessionRegistry,
      { warn: async () => undefined } as unknown as RunNoticeWriter,
    );
    const answers = new AnswerImagesService(
      db.em,
      new RunDao(db.em),
      approvals,
      chats,
      {} as TeamExecutorService,
      bus,
      {} as RunNoticeWriter,
      {} as AttachmentStoreService,
      {
        holdPictures: () => undefined,
        takePictures: () => null,
      } as unknown as AnswerOutbox,
      acts,
      inbox,
    );
    const delivery = {
      send: async (draft: ThreadMessageDraft) => {
        if (refuseSend) {
          throw new Error('gone');
        }
        if (losesAnswer) {
          onItsWay = { ...draft, fromMember: null };
          throw new MachineAnswerLost('Dev server');
        }
        sent.push(draft);
        await whileSent();
        const { id } = await inbox.accept({ ...draft, fromMember: null });
        if (joins) {
          await inbox.markDelivered(draft.toRunId, [id]);
        }
        return {
          outcome: joins ? 'joined' : 'waiting',
          title: draft.toRunId,
        };
      },
      deliverBehindAnswer: async (runId: string) => {
        broughtBehind.push(runId);
      },
    } as unknown as ThreadDeliveryService;
    const events = {
      publishChanged: () => undefined,
    } as unknown as CommandCenterEventBus;
    acts.answers(
      'permissionEnded',
      async (runId, { managerRunId, permission }) => {
        const { endedAt, word } = await inbox.endPermission(runId, {
          managerRunId,
          permission,
          ended: 'user',
        });
        if (word !== null) {
          toldEnded.push(runId);
        }
        return { endedAt };
      },
    );
    acts.answers(
      'permissionHeld',
      async (runId, { managerRunId, permission }) => ({
        held: await inbox.permissionHeld(runId, managerRunId, permission),
      }),
    );
    permissions = new StandingPermissionsService(
      db.em,
      new StandingPermissionDao(db.em),
      new RunDao(db.em),
      items,
      words,
      approvals,
      answers,
      {
        forgetRunAnswers: (runId: string) => forgotten.push(runId),
      } as unknown as UserQuestionBroker,
      delivery,
      bus,
      events,
      {
        info: async (runId: string, message: string, fields?: object) => {
          notices.push({ runId, ...(fields ?? { message }) });
        },
      } as unknown as RunNoticeWriter,
      inbox,
      acts,
      runs,
      {
        onChanged: (listener: () => void) => {
          machinesChange = listener;
          return () => undefined;
        },
        beforeLeaving: (say: typeof leaving) => {
          leaving = say;
        },
        open: () => (silent && !linkStays ? null : {}),
        isRemoved: () => isRemoved,
        nameOf: () => (isRemoved ? null : 'Dev server'),
      } as unknown as MachineLinks,
      { ownId: async () => 'this-mac' } as unknown as ProfileIdentityService,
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
      acts,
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
    forgotten = [];
    sent = [];
    toldEnded = [];
    broughtBehind = [];
    refuseSend = false;
    losesAnswer = false;
    whileAsked = async () => undefined;
    whileSent = async () => undefined;
    isOnServer = false;
    silent = false;
    isRemoved = false;
    linkStays = false;
    joins = true;
    notices = [];
    seq = 0;
    build();
    permissions.onModuleInit();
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
      origin: 'question',
      respond: (_allow, answer) => {
        received.push({ card, answer });
        return Promise.resolve();
      },
      ...over,
    });
    return card;
  }
  const standing = async () =>
    (await permissions.list()).flatMap(({ until, threads }) =>
      threads.map(({ runId }) => ({ runId, until })),
    );

  it('hands the named threads the whole message of the user, until the next midday', async () => {
    await userTypes(WORDS);

    await expect(tell(GIVE, ['t1', 't3'])).resolves.toMatchObject({
      permission: { status: 'given', until: '2027-01-01T09:19:00.000Z' },
    });

    expect(sent).toMatchObject([
      {
        toRunId: THREAD,
        permission: {
          words: WORDS,
          handle: 't1',
          until: '2027-01-01T09:19:00.000Z',
        },
      },
      { toRunId: TEAM, permission: { words: WORDS, handle: 't3' } },
    ]);
    await expect(permissions.list()).resolves.toMatchObject([
      { words: WORDS, threads: [{}, {}] },
    ]);
    expect(notices).toEqual([
      {
        runId: MANAGER,
        permissionGiven: { threads: 2, until: '2027-01-01T09:19:00.000Z' },
      },
    ]);
  });

  it('keeps every message and answer of the turn, a quote in them included, in their order', async () => {
    await userTypes(`Пусть вливают сами.\n> ${MERGE.question}`);
    await db.seedItem(MANAGER, seq++, now(), 'approval_request', {
      id: 'own',
      toolName: 'ask_user_question',
      questions: [question({ question: 'Кому?', options: [option('Всем')] })],
    });
    await db.seedItem(MANAGER, seq++, now(), 'approval_verdict', {
      id: 'own',
      allow: true,
      answer: 'Всем',
    });
    await userTypes('Миграцию не трогать.');
    await tell(GIVE);

    const { words } = sent[0]!.permission!;
    const parts = [
      'Пусть вливают сами.',
      `> ${MERGE.question}`,
      'Кому?',
      'Всем',
      'Миграцию не трогать.',
    ].map((part) => words.indexOf(part));
    expect(parts).not.toContain(-1);
    expect(parts).toEqual([...parts].sort((a, b) => a - b));
  });

  it('hides a key Geniro holds from the threads when the user typed it', async () => {
    const key = 'k3y-'.repeat(8);
    registerSecret(key, 'share key');
    await userTypes(`Вливайте сами, ключ ${key}`);
    await tell(GIVE);

    expect(sent[0]!.permission!.words).toContain('Вливайте сами');
    expect(JSON.stringify([sent, await permissions.list()])).not.toContain(key);
    clearSecrets();
  });

  it('ends at the time the manager passed on', async () => {
    await userTypes('Пусть вливают сами до 7 утра.');
    await tell({ give: true, until: '2027-01-01T03:00:00Z' });

    expect(await standing()).toEqual([
      { runId: THREAD, until: '2027-01-01T03:00:00.000Z' },
    ]);
  });

  it('tells the manager until when a thread may go on without the user', async () => {
    await userTypes(WORDS);
    await tell(GIVE);

    expect((await ops.read(MANAGER)).threads).toMatchObject([
      { runId: THREAD, permittedUntil: '2027-01-01T09:19:00.000Z' },
      { runId: OTHER, permittedUntil: null },
      { runId: TEAM, permittedUntil: null },
    ]);
  });

  describe('gives nothing, and sends nothing, for', () => {
    const refused = async (
      code: string,
      permission: TellPermission = GIVE,
      from = MANAGER,
    ) => {
      await expect(tell(permission, ['t1'], from)).resolves.toMatchObject({
        sent: [],
        permission: { status: 'refused', code },
      });
      expect(sent).toEqual([]);
      await expect(permissions.list()).resolves.toEqual([]);
    };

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
      await refused('NO_USER_MESSAGE');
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
      await refused('NO_USER_MESSAGE');
    });

    it('a message of a turn that is over', async () => {
      await userTypes(WORDS);
      await db.seedItem(MANAGER, seq++, now(), 'turn_complete');
      await refused('NO_USER_MESSAGE');
    });

    it('a message too long to hand over whole', async () => {
      await userTypes(WORDS.padEnd(THREAD_MESSAGE_MAX_CHARS + 1, '.'));
      await refused('MESSAGE_TOO_LONG');
    });

    it.each([
      ['a time already past', '2026-12-31T21:00:00Z'],
      ['a time over a week away', '2027-01-09T21:19:00Z'],
    ])('%s', async (_name, until) => {
      await userTypes(WORDS);
      await refused('BAD_UNTIL', { give: true, until });
    });

    it("a project's own chat", async () => {
      await refused('ONLY_MANAGER', GIVE, PROJECT_CHAT);
    });

    it('a message whose permission the user has already ended', async () => {
      await userTypes(WORDS);
      await tell(GIVE);
      await permissions.endGroup((await permissions.list())[0]!.id);
      sent.length = 0;
      await refused('TAKEN_BACK');
    });
  });

  it('goes out with the newest words when a long task typed just before it does not fit, and says so', async () => {
    await userTypes('Новое задание. '.padEnd(THREAD_MESSAGE_MAX_CHARS, '.'));
    await userTypes(WORDS);

    await expect(tell(GIVE)).resolves.toMatchObject({
      permission: { status: 'given', leftOut: 1 },
    });

    const { words } = sent[0]!.permission!;
    expect(words.endsWith(WORDS)).toBe(true);
    expect(words).not.toContain('Новое задание');
    expect(words.length).toBeGreaterThan(WORDS.length);
  });

  it('allows nothing with a message alone', async () => {
    await userTypes(WORDS);
    await tell(undefined);

    expect(sent[0]).not.toHaveProperty('permission');
    await expect(permissions.list()).resolves.toEqual([]);
  });

  describe('a question the thread stands on when the user lets it go on', () => {
    it('goes back to it once with the message, and not as the user’s answer', async () => {
      const card = await asks(THREAD, [MERGE]);
      await userTypes(WORDS);
      await tell(GIVE);

      expect(received).toEqual([
        { card, answer: expect.stringContaining(WORDS) },
      ]);
      expect(received[0]!.answer).not.toContain(MERGE.options[0]!.label);
      expect(
        approvals.verdictRow(THREAD, 'approval_verdict', {
          id: card,
          allow: true,
        }),
      ).toMatchObject({ via: 'manager', userWords: WORDS, returned: true });
      expect(broughtBehind).toEqual([THREAD]);
    });

    it('may be asked again in the same turn, and then waits for the user', async () => {
      await asks(THREAD, [MERGE]);
      await userTypes(WORDS);
      await tell(GIVE);
      expect(forgotten).toEqual([THREAD]);

      await asks(THREAD, [MERGE]);

      expect(approvals.awaitingFor(THREAD)).toBe('question');
      expect(received).toHaveLength(1);
    });

    it.each<[string, CardQuestion[], Record<string, unknown>?]>([
      ['a secret', [{ ...MERGE, secret: true }]],
      ['leave to run a command', [], { question: false, toolName: 'Bash' }],
    ])('stays with the user when it is %s', async (_name, questions, over) => {
      await asks(THREAD, questions, over);
      await userTypes(WORDS);
      await tell(GIVE);

      expect(received).toEqual([]);
      expect(approvals.listByRun(THREAD)).toHaveLength(1);
    });

    it('stays with the user in a thread the call did not name', async () => {
      await asks(OTHER, [MERGE]);
      await userTypes(WORDS);
      await tell(GIVE);

      expect(received).toEqual([]);
    });

    it('stays with the user when the thread refused the message', async () => {
      refuseSend = true;
      await asks(THREAD, [MERGE]);
      await userTypes(WORDS);
      await expect(tell(GIVE)).resolves.not.toHaveProperty('permission');

      expect(received).toEqual([]);
      await expect(permissions.list()).resolves.toEqual([]);
    });
  });

  describe('a second message about the same thread', () => {
    beforeEach(async () => {
      await userTypes(WORDS);
      await tell(GIVE, ['t1', 't2']);
      await db.seedItem(MANAGER, seq++, now(), 'turn_complete');
      vi.setSystemTime(Date.now() + HOUR);
      await userTypes('t1 пусть закончит, но не вливает.');
    });

    it('replaces the first, so ending what is left ends all of it', async () => {
      await tell(GIVE, ['t1']);

      const groups = await permissions.list();
      expect(
        groups.map(({ words, threads }) => [
          words,
          threads.map(({ runId }) => runId),
        ]),
      ).toEqual([
        [WORDS, [OTHER]],
        ['t1 пусть закончит, но не вливает.', [THREAD]],
      ]);
      expect(toldEnded.sort()).toEqual([]);

      await permissions.endGroup(groups[1]!.id, THREAD);
      expect((await standing()).map(({ runId }) => runId)).toEqual([OTHER]);
    });

    it('answers no question by what the user ended while the thread was asked', async () => {
      await asks(THREAD, [MERGE]);
      whileAsked = async () => {
        whileAsked = async () => undefined;
        await permissions.endForThreads([THREAD]);
      };
      await tell(GIVE, ['t1']);

      expect(received).toEqual([]);
      expect(approvals.listByRun(THREAD)).toHaveLength(1);
    });

    it('leaves the first as it was when it could not be sent', async () => {
      refuseSend = true;
      await tell(GIVE, ['t1']);

      expect((await standing()).map(({ runId }) => runId).sort()).toEqual([
        THREAD,
        OTHER,
      ]);
    });
  });

  const onServer = (): void => {
    permissions.onModuleDestroy();
    isOnServer = true;
    build();
    permissions.onModuleInit();
  };
  const states = async () =>
    (await permissions.list()).flatMap(({ words, threads }) =>
      threads.map(({ state }) => [words, state]),
    );
  const press = async (words: string) =>
    permissions.endGroup(
      (await permissions.list()).find((one) => one.words === words)!.id,
      THREAD,
    );

  describe('that nobody knows whether the thread on a server got', () => {
    const OWN = 't1 пусть закончит, но не вливает.';

    beforeEach(async () => {
      onServer();
      await userTypes(WORDS);
      await tell(GIVE, ['t1']);
      await db.seedItem(MANAGER, seq++, now(), 'turn_complete');
      vi.setSystemTime(Date.now() + HOUR);
      await userTypes(OWN);
      losesAnswer = true;
      silent = true;
      notices.length = 0;
    });
    const back = () => {
      silent = false;
      machinesChange();
    };

    it('replaces nothing and answers no question: it reads as not confirmed, to the manager too', async () => {
      const card = await asks(THREAD, [MERGE]);
      const before = (await ops.read(MANAGER)).threads[0]!.permittedUntil;
      await expect(tell(GIVE, ['t1'])).resolves.toMatchObject({
        sent: [{ outcome: 'unknown', code: 'MACHINE_ANSWER_LOST' }],
        permission: { status: 'given' },
      });

      await expect(states()).resolves.toEqual([
        [WORDS, 'stands'],
        [OWN, 'unconfirmed'],
      ]);
      expect((await ops.read(MANAGER)).threads[0]!.permittedUntil).toBe(before);
      expect(approvals.listByRun(THREAD)).toMatchObject([{ requestId: card }]);
      expect(received).toEqual([]);
      expect(notices).toEqual([]);
    });

    it('stands in place of the earlier once the server says that it came', async () => {
      await tell(GIVE, ['t1']);
      await inbox.accept(onItsWay);
      back();

      await vi.waitFor(() =>
        expect(states()).resolves.toEqual([[OWN, 'stands']]),
      );
    });

    it('is given up once the server says that it did not come, and is not taken there later', async () => {
      await tell(GIVE, ['t1']);
      back();

      await vi.waitFor(() =>
        expect(notices).toMatchObject([
          { message: expect.stringContaining('does not stand') },
        ]),
      );
      await expect(states()).resolves.toEqual([[WORDS, 'stands']]);
      await expect(inbox.accept(onItsWay)).rejects.toMatchObject({
        errorCode: 'PERMISSION_OVER',
      });
      await expect(
        inbox.permissionReminder(THREAD, await inbox.takeForTurn(THREAD)),
      ).resolves.toMatchObject({ permission: { words: WORDS } });
    });

    it('is not taken there when it comes after the user ended it', async () => {
      await tell(GIVE, ['t1']);
      silent = false;
      await press(OWN);

      await expect(permissions.list()).resolves.toEqual([]);
      await expect(inbox.accept(onItsWay)).rejects.toMatchObject({
        errorCode: 'PERMISSION_OVER',
      });
      const taken = await inbox.takeForTurn(THREAD);
      expect(taken).toMatchObject([{ permission: { ended: 'user' } }]);
      await inbox.markDelivered(
        THREAD,
        taken.map(({ id }) => id),
      );
      await expect(inbox.permissionReminder(THREAD, [])).resolves.toBeNull();
    });

    it('stays when the earlier is ended, and takes it along when it is ended itself', async () => {
      await tell(GIVE, ['t1']);
      await press(WORDS);
      await expect(states()).resolves.toEqual([
        [WORDS, 'ending'],
        [OWN, 'unconfirmed'],
      ]);
      await press(OWN);
      back();

      await vi.waitFor(() => expect(states()).resolves.toEqual([]));
      expect(toldEnded).toEqual([THREAD]);
      expect(notices).toMatchObject([{ permissionEnded: { threads: 1 } }]);
    });

    it('names the chat once for the same words passed on again', async () => {
      await tell(GIVE, ['t1']);
      await tell(GIVE, ['t1']);
      await expect(states()).resolves.toEqual([
        [WORDS, 'stands'],
        [OWN, 'unconfirmed'],
      ]);
    });

    describe('runs out before the earlier', () => {
      beforeEach(async () => {
        await tell({ give: true, until: '2026-12-31T23:19:00Z' }, ['t1']);
      });
      const runOut = async () => {
        vi.setSystemTime(Date.now() + HOUR);
        await permissions.endRunOut();
        await expect(states()).resolves.toEqual([[WORDS, 'unconfirmed']]);
      };

      it('and ends nothing but itself when it had not come', async () => {
        await runOut();
        back();

        await vi.waitFor(() =>
          expect(states()).resolves.toEqual([[WORDS, 'stands']]),
        );
        await expect(
          inbox.permissionReminder(THREAD, []),
        ).resolves.toMatchObject({ permission: { words: WORDS } });
      });

      it('and the earlier is over with it when it had come and replaced it', async () => {
        await inbox.accept(onItsWay);
        await runOut();
        await inbox.endPermission(THREAD, {
          managerRunId: MANAGER,
          permission: onItsWay.permission!,
          ended: 'time',
        });
        back();

        await vi.waitFor(() => expect(states()).resolves.toEqual([]));
      });
    });
  });

  describe('on its way to the thread', () => {
    it('is not given up by a machine that changes meanwhile', async () => {
      onServer();
      whileSent = async () => {
        machinesChange();
        await permissions.endRunOut();
      };
      await userTypes(WORDS);
      await tell(GIVE, ['t1']);

      await expect(states()).resolves.toEqual([[WORDS, 'stands']]);
    });

    it('is refused there once the user ended it meanwhile, and nobody is told that it stands', async () => {
      whileSent = async () => {
        await permissions.endForThreads([THREAD]);
      };
      await userTypes(WORDS);

      await expect(tell(GIVE, ['t1'])).resolves.toMatchObject({
        sent: [{ outcome: 'refused', code: 'PERMISSION_OVER' }],
      });
      await expect(permissions.list()).resolves.toEqual([]);
      expect(notices).toMatchObject([{ permissionEnded: { by: 'user' } }]);
    });
  });

  describe('ended while the server of its thread does not answer', () => {
    beforeEach(async () => {
      onServer();
      await userTypes(WORDS);
      await tell(GIVE, ['t1']);
      notices.length = 0;
      silent = true;
    });

    it('stays listed and is told to nobody as ended until that server took the word, which says since when', async () => {
      await press(WORDS);
      await expect(states()).resolves.toEqual([[WORDS, 'ending']]);
      expect(notices).toEqual([]);

      vi.setSystemTime(Date.now() + HOUR);
      const heardAt = now().toISOString();
      await press(WORDS);
      machinesChange();
      await expect(states()).resolves.toEqual([[WORDS, 'ending']]);

      silent = false;
      machinesChange();
      await vi.waitFor(() =>
        expect(notices).toMatchObject([
          { permissionEnded: { threads: 1, title: THREAD, by: 'user' } },
        ]),
      );
      await expect(permissions.list()).resolves.toEqual([]);
      expect(toldEnded).toEqual([THREAD]);
      const [word] = await inbox.takeForTurn(THREAD);
      expect(word!.permission!.endedAt! >= heardAt).toBe(true);
      const [kept] = await new StandingPermissionDao(db.em).listOf(
        [THREAD],
        new Date(0),
      );
      expect(kept!.endedAt!.toISOString()).toBe(word!.permission!.endedAt);
    });

    it('is asked again by itself when one answer was lost on a link that stayed', async () => {
      vi.useFakeTimers({
        toFake: ['Date', 'setTimeout', 'clearTimeout'],
        now: now(),
      });
      linkStays = true;
      await press(WORDS);
      silent = false;

      await vi.advanceTimersByTimeAsync(30_000);
      await vi.waitFor(() => expect(toldEnded).toEqual([THREAD]));
    });

    it('is ended by the next press once that server answers', async () => {
      await press(WORDS);
      silent = false;
      await press(WORDS);

      await expect(permissions.list()).resolves.toEqual([]);
      expect(toldEnded).toEqual([THREAD]);
    });

    it('is not called over by the manager, and its words give nothing again', async () => {
      await expect(tell({ end: true })).resolves.toMatchObject({
        permission: { status: 'ended', waiting: ['t1'] },
      });
      await expect(tell(GIVE)).resolves.toMatchObject({
        permission: { status: 'refused', code: 'TAKEN_BACK' },
      });
    });

    it('reaches it also after the manager was started over', async () => {
      bus.publishRunDeleted(MANAGER);
      await vi.waitFor(() =>
        expect(states()).resolves.toEqual([[WORDS, 'ending']]),
      );

      silent = false;
      machinesChange();
      await vi.waitFor(() => expect(toldEnded).toEqual([THREAD]));
      await vi.waitFor(() => expect(permissions.list()).resolves.toEqual([]));
    });

    it('reaches it also after the chat was removed from here alone', async () => {
      await db.orm.em
        .getConnection()
        .execute('delete from runs where id = ?', [THREAD]);
      bus.publishRunDeleted(THREAD);
      await vi.waitFor(() =>
        expect(permissions.list()).resolves.toMatchObject([
          { threads: [{ title: 'A chat removed here', state: 'ending' }] },
        ]),
      );

      silent = false;
      machinesChange();
      await vi.waitFor(() => expect(permissions.list()).resolves.toEqual([]));
      await expect(inbox.heldPermissions(() => true)).resolves.toEqual([]);
    });

    it('stays listed past its time too, and only once that server answers is it said to have run out unheard', async () => {
      await press(WORDS);
      vi.setSystemTime(Date.now() + 13 * HOUR);
      await permissions.endRunOut();
      await press(WORDS);

      await expect(states()).resolves.toEqual([[WORDS, 'ending']]);
      expect(notices).toEqual([]);
      await expect(
        new StandingPermissionDao(db.em).nextExpiry(now()),
      ).resolves.toBeNull();

      silent = false;
      machinesChange();
      await vi.waitFor(() => expect(permissions.list()).resolves.toEqual([]));
      expect(notices).toMatchObject([
        { permissionEnded: { threads: 1, by: 'time', unheard: true } },
      ]);
    });

    it('stays listed as out of reach once its server was taken out of Geniro, until its time', async () => {
      await press(WORDS);
      isRemoved = true;
      machinesChange();

      await expect(permissions.list()).resolves.toMatchObject([
        { threads: [{ state: 'out-of-reach', machine: 'Dev server' }] },
      ]);
      expect(notices).toEqual([]);
      vi.setSystemTime(Date.now() + 13 * HOUR);
      await permissions.endRunOut();
      await expect(permissions.list()).resolves.toEqual([]);
    });

    it('gives way to a later permission that arrived', async () => {
      await press(WORDS);
      await db.seedItem(MANAGER, seq++, now(), 'turn_complete');
      vi.setSystemTime(Date.now() + HOUR);
      await userTypes('t1 снова можно');
      silent = false;
      await tell(GIVE, ['t1']);
      machinesChange();

      await expect(states()).resolves.toEqual([['t1 снова можно', 'stands']]);
      expect(toldEnded).toEqual([]);
    });
  });

  it('ends on a server that is about to be taken out of Geniro, before it is', async () => {
    onServer();
    await userTypes(WORDS);
    await tell(GIVE, ['t1', 't2']);
    await leaving('dev');

    expect(toldEnded).toEqual([THREAD]);
    expect((await standing()).map(({ runId }) => runId)).toEqual([OTHER]);
  });

  describe('ended', () => {
    beforeEach(async () => {
      await userTypes(WORDS);
      await tell(GIVE, ['t1', 't2']);
      notices.length = 0;
    });

    it('by the user tells every thread and the manager’s chat', async () => {
      await permissions.endGroup((await permissions.list())[0]!.id);

      expect(toldEnded.sort()).toEqual([THREAD, OTHER]);
      expect(notices).toEqual([
        {
          runId: MANAGER,
          permissionEnded: { threads: 2, title: null, by: 'user' },
        },
      ]);
      await expect(permissions.list()).resolves.toEqual([]);
    });

    it('for one thread leaves the other with it', async () => {
      await permissions.endGroup((await permissions.list())[0]!.id, THREAD);

      expect(toldEnded.sort()).toEqual([THREAD]);
      expect(notices).toMatchObject([
        { permissionEnded: { threads: 1, title: THREAD, by: 'user' } },
      ]);
      expect((await standing()).map(({ runId }) => runId)).toEqual([OTHER]);
    });

    it('through the manager ends it for the threads named', async () => {
      await expect(tell({ end: true })).resolves.toMatchObject({
        permission: { status: 'ended' },
      });

      expect(toldEnded.sort()).toEqual([THREAD]);
      expect((await standing()).map(({ runId }) => runId)).toEqual([OTHER]);
    });

    it('by its time leaves the list and tells the manager’s chat, once', async () => {
      vi.useFakeTimers({
        toFake: ['Date', 'setTimeout', 'clearTimeout'],
        now: now(),
      });
      await userTypes('И t3 тоже, до 23:19.');
      await tell({ give: true, until: '2026-12-31T22:19:00Z' }, ['t3']);
      notices.length = 0;

      await vi.advanceTimersByTimeAsync(HOUR);
      await vi.advanceTimersByTimeAsync(12 * HOUR);
      expect(notices).toEqual([
        {
          runId: MANAGER,
          permissionEnded: { threads: 1, title: TEAM, by: 'time' },
        },
        {
          runId: MANAGER,
          permissionEnded: { threads: 2, title: null, by: 'time' },
        },
      ]);
      await expect(permissions.list()).resolves.toEqual([]);
    });

    const nextTurnOf = async (runId: string) => {
      const taken = await inbox.takeForTurn(runId);
      return {
        ends: taken.filter(({ permission }) => permission?.ended).length,
        allows:
          taken.some(({ permission }) => permission && !permission.ended) ||
          (await inbox.permissionReminder(runId, taken)) !== null,
      };
    };

    it('by archiving the thread is the first thing it reads once it is restored', async () => {
      bus.publishRunsChanged([
        { id: THREAD, archivedAt: now().toISOString() } as RunWire,
      ]);
      await vi.waitFor(() => expect(toldEnded).toEqual([THREAD]));
      await inbox.cancelFor(THREAD, 'archived');

      expect((await standing()).map(({ runId }) => runId)).toEqual([OTHER]);
      expect(await nextTurnOf(THREAD)).toEqual({ ends: 1, allows: false });
      expect(await nextTurnOf(OTHER)).toEqual({ ends: 0, allows: true });
    });

    it('by starting the manager over reaches every thread it was given to', async () => {
      bus.publishRunDeleted(MANAGER);
      await vi.waitFor(() => expect(toldEnded.sort()).toEqual([THREAD, OTHER]));

      await expect(permissions.list()).resolves.toEqual([]);
      for (const runId of [THREAD, OTHER]) {
        expect(await nextTurnOf(runId)).toEqual({ ends: 1, allows: false });
      }
    });
  });

  describe('a thread whose CLI takes no message in a running turn', () => {
    beforeEach(async () => {
      joins = false;
      await asks(THREAD, [MERGE]);
      await userTypes(WORDS);
      await tell(GIVE, ['t1', 't2']);
      expect(received).toHaveLength(1);
    });

    it('hears of the end when it read the permission with its returned question alone', async () => {
      vi.setSystemTime(Date.now() + HOUR);
      await permissions.endForThreads([THREAD, OTHER]);

      expect(toldEnded).toEqual([THREAD]);
      expect(await inbox.takeForTurn(THREAD)).toMatchObject([
        { text: 'Доделывайте сами.' },
        { permission: { ended: 'user', words: WORDS } },
      ]);
    });

    it('hears of it also when a newer permission still waited behind the first', async () => {
      await db.seedItem(MANAGER, seq++, now(), 'turn_complete');
      vi.setSystemTime(Date.now() + HOUR);
      await userTypes('t1 пусть закончит, но не вливает.');
      await tell(GIVE);

      await permissions.endForThreads([THREAD]);

      expect(toldEnded).toEqual([THREAD]);
    });
  });
});
