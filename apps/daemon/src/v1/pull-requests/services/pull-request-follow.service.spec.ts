import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import type { HostWake, PullRequestReading } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { PullRequestFollowDao } from '../../agents/dao/pull-request-follow.dao';
import { RunDao } from '../../agents/dao/run.dao';
import type { AgentActivityService } from '../../agents/services/agent-activity.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { CodeAccountService } from '../../agents/services/code-account.service';
import type { HostWakeBus } from '../../agents/services/host-wake.bus';
import type { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import type { MonitorRegistry } from '../../agents/services/monitor.registry';
import type { NotifyBroker } from '../../agents/services/notify.broker';
import type { ProcessRegistry } from '../../agents/services/process-registry';
import { PullRequestNewsService } from '../../agents/services/pull-request-news.service';
import { Item } from '../../runs/entity/item.entity';
import { PullRequestFollow } from '../../runs/entity/pull-request-follow.entity';
import { Run } from '../../runs/entity/run.entity';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import type { ThreadDeliveryService } from '../../teams/services/thread-delivery.service';
import {
  check,
  HOUR,
  iso,
  MINUTE,
  reading,
  START,
} from '../__tests__/readings';
import type { MergeAskService } from './merge-ask.service';
import { PullRequestFollowService } from './pull-request-follow.service';

const urlOf = (number: number): string =>
  `https://github.com/acme/web/pull/${number}`;

const red = (over: Parameters<typeof reading>[1] = {}): PullRequestReading =>
  reading([check('unit', 'failed')], over);

describe('PullRequestFollowService', () => {
  let orm: MikroORM;
  let runDao: RunDao;
  let follows: PullRequestFollowDao;
  let news: PullRequestNewsService;
  let service: PullRequestFollowService;
  let bus: AgentEventBus;
  let approvals: ApprovalRegistry;
  let published: HostWake[];
  /** The flags taken down, by the seq they were raised at. */
  let lowered: number[];
  let wakeLead: ReturnType<typeof vi.fn>;
  let awaitsChecks: () => boolean;
  /** The monitors the thread's own agent keeps running. */
  let watchers: { command: string; description: string }[];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, PullRequestFollow],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
    boot();
    await service.setConfig({
      autoFix: true,
      offSince: null,
      followSince: iso(0),
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await orm.close(true);
  });

  /** The two services as a daemon that has just started holds them. */
  function boot(): void {
    const { em } = orm;
    bus = new AgentEventBus();
    runDao = new RunDao(em);
    follows = new PullRequestFollowDao(em);
    approvals = new ApprovalRegistry();
    published = [];
    lowered = [];
    watchers = [];
    wakeLead = vi.fn(async () => 'woken');
    const notify = {
      clear: async (_runId: string, seq: number) => {
        lowered.push(seq);
      },
      raiseByGeniro: async () => 1,
      onLowered: () => () => undefined,
    } as unknown as NotifyBroker;
    news = new PullRequestNewsService(
      em,
      follows,
      runDao,
      bus,
      notify,
      approvals,
    );
    service = new PullRequestFollowService(
      em,
      follows,
      news,
      runDao,
      new ItemDao(em),
      bus,
      notify,
      profileOwning('own'),
      { stillRunning: () => watchers } as unknown as MonitorRegistry,
      { has: () => false } as unknown as ProcessRegistry,
      { worksBetweenTurns: () => false } as unknown as AgentSessionRegistry,
      {} as AgentAdapterRegistry,
      {
        useAwaitedChecks: (reader: () => boolean) => {
          awaitsChecks = reader;
        },
      } as unknown as AgentActivityService,
      {
        publish: (wake: HostWake) => published.push(wake),
      } as unknown as HostWakeBus,
      { statusOf: () => 'idle' } as unknown as ThreadDeliveryService,
      approvals,
      {
        onConversationTurnEnded: () => () => undefined,
        threadLeadCaller: async () => null,
        wakeLeadForThreadMessage: wakeLead,
      } as unknown as TeamExecutorService,
      { inCallOf: async () => null } as unknown as ItemCallIndexService,
      new ItemSeqAllocator(em, new ItemDao(em)),
      { settle: async () => [] } as unknown as MergeAskService,
      {
        loginOfWork: async () => 'ada',
        isUsable: async (login: string) => login === 'grace',
      } as unknown as CodeAccountService,
    );
    service.onModuleInit();
  }

  const minutesPass = (minutes: number): void => {
    vi.setSystemTime(Date.now() + minutes * MINUTE);
  };

  /** A finished thread of this profile that opened these pull requests. */
  async function thread(
    id: string,
    numbers: readonly number[],
    over: Partial<Run> = {},
  ): Promise<void> {
    await runDao.create({
      id,
      status: 'completed',
      agentKind: 'claude',
      profileId: 'own',
      createdAt: new Date(),
      ...over,
      pullRequests: JSON.stringify(
        numbers.map((number, seq) => ({
          owner: 'acme',
          repo: 'web',
          number,
          url: urlOf(number),
          seq,
        })),
      ),
    });
    await open(id, numbers);
  }

  async function open(
    runId: string,
    numbers: readonly number[],
  ): Promise<void> {
    bus.publishPullRequestsCaptured({
      runId,
      pullRequests: numbers.map((number) => ({
        owner: 'acme',
        repo: 'web',
        number,
        url: urlOf(number),
        occurredAt: new Date().toISOString(),
      })),
    });
    await vi.waitFor(async () => {
      for (const number of numbers) {
        expect(await followOf(number)).toBeDefined();
      }
    });
  }

  const followOf = async (
    number: number,
  ): Promise<PullRequestFollow | undefined> =>
    (await orm.em.fork().find(PullRequestFollow, { url: urlOf(number) }))[0];

  async function report(
    answers: readonly [number: number, reading: PullRequestReading][],
  ): Promise<void> {
    await service.report({
      readings: await Promise.all(
        answers.map(async ([number, answer]) => ({
          followId: (await followOf(number))?.id ?? '',
          reading: answer,
        })),
      ),
    });
  }

  /** The host answers the same twice, a minute apart. */
  async function settle(
    ...answers: [number: number, reading: PullRequestReading][]
  ): Promise<void> {
    await report(answers);
    minutesPass(1);
    await report(answers);
  }

  /** The turn a wake opened takes the news it was for. */
  async function turnTakes(runId: string): Promise<void> {
    const taken = await news.takeForTurn(runId);
    if (taken !== null) {
      await news.markTold(runId, taken);
    }
  }

  it('holds a team’s news while a question card of it stands, though no turn runs', async () => {
    await thread('team', [1], { teamId: 'dev', agentKind: null });
    approvals.track({
      runId: 'team',
      memberId: 'lead',
      requestId: 'q',
      toolName: 'ask_user_question',
      input: {},
      question: true,
      origin: 'geniro',
      standing: true,
      respond: () => true,
    });
    await settle([1, red()]);
    expect(wakeLead).not.toHaveBeenCalled();
    expect(await followOf(1)).toMatchObject({
      phase: 'waiting',
      waitsFor: 'question',
    });
  });

  it('tries again after a wake that broke, and calls the user after the third', async () => {
    await thread('team', [1], { teamId: 'dev', agentKind: null });
    wakeLead.mockRejectedValue(new Error('unreadable team'));
    await settle([1, red()]);
    for (const failures of [1, 2, 3]) {
      await vi.waitFor(async () =>
        expect(await followOf(1)).toMatchObject({ startFailures: failures }),
      );
      await report([[1, red()]]);
    }
    expect(await followOf(1)).toMatchObject({
      phase: 'needs_user',
      needsUser: 'start_failed',
    });
    expect(wakeLead).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['failed', red()],
    ['passed', reading([check('unit', 'passed')])],
  ])(
    'lets the thread’s own monitor speak first for three minutes, then sends its %s checks though it still runs',
    async (_state, answer) => {
      await thread('chat', [1]);
      watchers = [
        {
          command: 'gh pr view 1 --json reviewDecision',
          description: 'approval of PR #1',
        },
      ];
      await settle([1, answer]);
      minutesPass(1);
      await report([[1, answer]]);
      expect(published).toEqual([]);
      minutesPass(1);
      await report([[1, answer]]);
      await vi.waitFor(() => expect(published).toHaveLength(1));
    },
  );

  describe('of passed checks', () => {
    const unit = check('unit', 'passed');
    const skipped = reading([unit, check('e2e', 'skipped')]);
    const ran = reading([unit, check('e2e', 'passed', 'e2e-2')]);

    /** Whether the thread is sent this answer; its turn then takes it. */
    async function isSent(answer: PullRequestReading): Promise<boolean> {
      await settle([1, answer]);
      if ((await followOf(1))?.phase !== 'owed') {
        return false;
      }
      await vi.waitFor(() => expect(published).toHaveLength(1));
      published.pop()?.onDelivered?.();
      await turnTakes('chat');
      return true;
    }

    it('tells once more when a check skipped at the first message passed on the same commit, over a restart too', async () => {
      await thread('chat', [1]);
      expect(await isSent(skipped)).toBe(true);
      const config = news.fixConfig()!;
      boot();
      await service.setConfig(config);
      expect(await isSent(skipped)).toBe(false);
      expect(await isSent(ran)).toBe(true);
      expect(await isSent(ran)).toBe(false);
    });

    it('tells nothing more while a check that had passed ran again and the skipped one still is', async () => {
      await thread('chat', [1]);
      expect(await isSent(skipped)).toBe(true);
      expect(
        await isSent(
          reading([
            check('unit', 'passed', 'unit-2'),
            check('e2e', 'skipped', 'e2e-2'),
          ]),
        ),
      ).toBe(false);
    });

    it('tells nothing more of a commit that had skipped none, though another check reports late', async () => {
      await thread('chat', [1]);
      expect(await isSent(reading([unit]))).toBe(true);
      expect(await isSent(reading([unit, check('lint', 'passed')]))).toBe(
        false,
      );
    });

    it('never tells a third time, though the skipped checks run one after the other', async () => {
      const lint = check('lint', 'skipped');
      await thread('chat', [1]);
      expect(await isSent(reading([unit, lint, check('e2e', 'skipped')]))).toBe(
        true,
      );
      expect(await isSent(reading([unit, lint, check('e2e', 'passed')]))).toBe(
        true,
      );
      expect(
        await isSent(
          reading([unit, check('lint', 'passed'), check('e2e', 'passed')]),
        ),
      ).toBe(false);
    });

    it.each([
      [
        'test unit windows (${{ matrix.node }}, ${{ matrix.group }})',
        [
          'test unit windows (20, 2/3) / build',
          'test unit windows (24, 2/3) / build',
        ],
      ],
      [
        'Build&Test: node-${{ matrix.node_version }}, ${{ matrix.os }}',
        ['Build&Test: node-26, macos-latest'],
      ],
      ['build-next', ['build-next / build']],
      ['unit', ['unit']],
    ])(
      'tells once more of the skipped %s, whatever names GitHub gives it once it ran',
      async (name, names) => {
        await thread('chat', [1]);
        expect(
          await isSent(reading([unit, check(name, 'skipped', 'skipped-1')])),
        ).toBe(true);
        const passed = reading([
          unit,
          ...names.map((each, at) => check(each, 'passed', `ran-${at}`)),
        ]);
        expect(await isSent(passed)).toBe(true);
        expect(await isSent(passed)).toBe(false);
      },
    );

    it('keeps the second message, and repeats neither, when the daemon dies between writing a message and its record', async () => {
      const cutOff = async (answer: PullRequestReading): Promise<void> => {
        await settle([1, answer]);
        expect((await followOf(1))?.phase).toBe('owed');
        const taken = await news.takeForTurn('chat');
        await new ItemDao(orm.em).create({
          runId: 'chat',
          seq: Date.now() - START,
          kind: 'system',
          payload: JSON.stringify(taken?.row),
        });
        const config = news.fixConfig()!;
        boot();
        await service.setConfig(config);
      };
      await thread('chat', [1]);
      await cutOff(skipped);
      expect(await isSent(skipped)).toBe(false);
      await cutOff(ran);
      expect(await isSent(ran)).toBe(false);
      expect(
        await isSent(
          reading([unit, check('e2e', 'passed'), check('lint', 'passed')]),
        ),
      ).toBe(false);
    });

    it('sends a skipped check that ran and failed as any failure, and its pass after that as the second message', async () => {
      await thread('chat', [1]);
      expect(await isSent(skipped)).toBe(true);
      expect(await isSent(reading([unit, check('e2e', 'failed')]))).toBe(true);
      expect(await followOf(1)).toMatchObject({
        phase: 'told',
        tries: 1,
        toldNames: JSON.stringify(['e2e']),
      });
      expect(await isSent(ran)).toBe(true);
      expect(await isSent(ran)).toBe(false);
    });

    it('tells nothing of a commit an update counted as told, whatever runs on it later', async () => {
      await thread('chat', [1]);
      await report([[1, skipped]]);
      await follows.patch((await followOf(1))!.id, { greenSha: 'sha-1' });
      expect(await isSent(skipped)).toBe(false);
      expect(await isSent(ran)).toBe(false);
    });
  });

  it('opens one turn for news of two pull requests that came one after the other', async () => {
    await thread('chat', [1, 2]);
    await settle([1, red()]);
    await settle([2, red()]);
    expect(published).toHaveLength(1);
    const taken = await news.takeForTurn('chat');
    expect(taken?.told).toHaveLength(2);
  });

  it('gives a pull request opened instead of a failing one the tries already spent, until a person acts', async () => {
    await thread('chat', [1]);
    await settle([1, red()]);
    await turnTakes('chat');
    minutesPass(1);
    await runDao.updateById('chat', {
      pullRequests: JSON.stringify(
        [1, 2].map((number) => ({
          owner: 'acme',
          repo: 'web',
          number,
          url: urlOf(number),
          seq: number,
        })),
      ),
    });
    await open('chat', [2]);
    expect(await followOf(2)).toMatchObject({ tries: 1 });

    approvals.track({
      runId: 'chat',
      memberId: 'agent',
      requestId: 'card',
      toolName: 'Bash',
      input: {},
      question: false,
      origin: 'geniro',
      respond: () => true,
    });
    approvals.resolve('chat', 'card', true);
    await vi.waitFor(async () =>
      expect(await followOf(2)).toMatchObject({ tries: 0 }),
    );
  });

  it('takes back news that still waits when its thread is switched off, and counts no try', async () => {
    await thread('chat', [1], { status: 'cancelled' });
    await settle([1, red()]);
    expect(await followOf(1)).toMatchObject({ waitsFor: 'stopped' });
    await service.setChatFix('chat', false);
    expect(await news.takeForTurn('chat')).toBeNull();
    expect(await followOf(1)).toMatchObject({
      phase: 'watching',
      waitsFor: 'off',
      tries: 0,
    });
    expect((await service.due()).follows).toEqual([]);
  });

  it('hands a pull request to the next thread that opened it when the first is deleted, right after a start too', async () => {
    await thread('first', [1]);
    minutesPass(1);
    await thread('second', [1]);
    boot();
    await service.fillMissing();
    expect(await followOf(1)).toMatchObject({ runId: 'first' });

    await runDao.hardDeleteById('first');
    bus.publishRunDeleted('first');
    await vi.waitFor(async () =>
      expect(await followOf(1)).toMatchObject({ runId: 'second' }),
    );
    await runDao.hardDeleteById('second');
    bus.publishRunDeleted('second');
    await vi.waitFor(async () => expect(await followOf(1)).toBeUndefined());
  });

  it('files a pull request an older build left without a record with the oldest thread, however long that one was idle', async () => {
    const row = {
      owner: 'acme',
      repo: 'web',
      number: 1,
      url: urlOf(1),
      seq: 0,
    };
    for (const [id, days] of [
      ['old', 9],
      ['new', 1],
    ] as const) {
      const at = new Date(START - days * 24 * HOUR);
      await runDao.create({
        id,
        status: 'completed',
        agentKind: 'claude',
        profileId: 'own',
        createdAt: at,
        pullRequests: JSON.stringify([row]),
      });
      await orm.em.fork().nativeUpdate(Run, { id }, { updatedAt: at });
    }
    await service.fillMissing();
    expect(await followOf(1)).toMatchObject({ runId: 'old' });
  });

  it('takes a press at once, but not on an archived thread, on another profile’s or for a pull request it did not open', async () => {
    await thread('archived', [1], { archivedAt: new Date() });
    await thread('chat', [2]);
    await runDao.updateById('chat', { profileId: 'other' });
    await expect(service.send('archived', urlOf(1))).rejects.toMatchObject({
      errorCode: 'RUN_ARCHIVED',
    });
    await expect(service.setChatFix('chat', false)).rejects.toMatchObject({
      errorCode: 'RUN_FROM_ANOTHER_PROFILE',
    });
    await runDao.updateById('chat', { profileId: 'own' });
    const [sent] = await service.send('chat', urlOf(2));
    expect(sent).toMatchObject({ phase: 'owed', waitsFor: null });
    await expect(service.send('chat', urlOf(9))).rejects.toMatchObject({
      errorCode: 'PULL_REQUEST_NOT_FOUND',
    });
  });

  it('writes the user’s merge into its thread without a turn, tells every screen, and stops following it', async () => {
    await thread('chat', [1]);
    await settle([1, red()]);
    await follows.patch((await followOf(1))!.id, { flagSeq: 4 });
    published.length = 0;
    const announced: string[] = [];
    bus.allStatuses().subscribe(({ pullRequestMerged }) => {
      if (pullRequestMerged !== undefined) {
        announced.push(pullRequestMerged);
      }
    });

    await service.merged({
      runId: 'chat',
      url: urlOf(1),
      how: 'squashed',
      base: 'main\u202e',
      skippedReview: false,
    });

    const rows = await orm.em.fork().find(Item, { runId: 'chat' });
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!.payload)).toMatchObject({
      woke: false,
      pullRequestMerged: { label: '#1', how: 'squashed', base: 'main' },
    });
    expect(announced).toEqual([urlOf(1)]);
    expect(published).toEqual([]);
    expect(await followOf(1)).toMatchObject({ phase: 'ended' });
    expect(lowered).toEqual([4]);
    expect(await news.takeForTurn('chat')).toBeNull();
  });

  it('writes no merge into a thread that did not open the pull request, or another profile’s', async () => {
    await thread('chat', [1]);
    const merge = (number: number) =>
      service.merged({
        runId: 'chat',
        url: urlOf(number),
        how: 'merged',
        base: 'main',
        skippedReview: false,
      });

    await expect(merge(9)).rejects.toMatchObject({
      errorCode: 'PULL_REQUEST_NOT_FOUND',
    });
    await runDao.updateById('chat', { profileId: 'other' });
    await expect(merge(1)).rejects.toMatchObject({
      errorCode: 'RUN_FROM_ANOTHER_PROFILE',
    });
    expect(await orm.em.fork().count(Item)).toBe(0);
  });

  it('goes on following as the author GitHub names, when that account works here', async () => {
    await thread('chat', [1, 2]);
    expect(await followOf(1)).toMatchObject({ account: 'ada' });
    await report([
      [1, red({ author: 'grace' })],
      [2, red({ author: 'a-stranger' })],
    ]);
    expect(await followOf(1)).toMatchObject({
      account: 'grace',
      phase: 'watching',
    });
    expect(await followOf(2)).not.toMatchObject({ phase: 'watching' });
  });

  it('never follows another profile’s thread', async () => {
    await runDao.create({
      id: 'copied',
      status: 'completed',
      agentKind: 'claude',
      profileId: 'other',
      pullRequests: JSON.stringify([
        { owner: 'acme', repo: 'web', number: 1, url: urlOf(1), seq: 0 },
      ]),
    });
    await service.fillMissing();
    expect(await followOf(1)).toBeUndefined();
  });

  it('keeps the Mac awake for a new commit’s checks at most an hour, and the daemon while anything is followed', async () => {
    await thread('chat', [1]);
    const running = reading([check('unit', 'running')]);
    await report([[1, running]]);
    expect(awaitsChecks()).toBe(true);
    expect((await service.due()).anyOpen).toBe(true);
    minutesPass(HOUR / MINUTE + 1);
    await report([[1, running]]);
    expect(awaitsChecks()).toBe(false);
    await report([[1, reading([], { state: 'merged' })]]);
    expect((await service.due()).anyOpen).toBe(false);
  });
});
