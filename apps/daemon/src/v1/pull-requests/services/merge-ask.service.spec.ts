import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import type {
  AskAction,
  ItemWire,
  PullRequestReading,
  RunStatusEvent,
  ThreadOutcomeInput,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { PullRequestFollowDao } from '../../agents/dao/pull-request-follow.dao';
import { RunDao } from '../../agents/dao/run.dao';
import type { ThreadMessageDao } from '../../agents/dao/thread-message.dao';
import type { AgentActivityService } from '../../agents/services/agent-activity.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { ChatArtifactsService } from '../../agents/services/chat-artifacts.service';
import type { CodeAccountService } from '../../agents/services/code-account.service';
import { GoalWritersBroker } from '../../agents/services/goal-writers.broker';
import type { HostWakeBus } from '../../agents/services/host-wake.bus';
import type { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import type { MonitorRegistry } from '../../agents/services/monitor.registry';
import { NotifyBroker } from '../../agents/services/notify.broker';
import type { ProcessRegistry } from '../../agents/services/process-registry';
import type { PullRequestCaptureService } from '../../agents/services/pull-request-capture.service';
import { PullRequestNewsService } from '../../agents/services/pull-request-news.service';
import { RunOutcomeBroker } from '../../agents/services/run-outcome.broker';
import { RunOutcomeHistoryService } from '../../agents/services/run-outcome-history.service';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { readThreadOutcome } from '../../agents/utils/run-goals';
import { readUserFlag } from '../../agents/utils/user-flag';
import { Item } from '../../runs/entity/item.entity';
import { PullRequestFollow } from '../../runs/entity/pull-request-follow.entity';
import { Run } from '../../runs/entity/run.entity';
import type { ItemKind } from '../../runs/runs.types';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import type { ThreadDeliveryService } from '../../teams/services/thread-delivery.service';
import { MINUTE, reading, START } from '../__tests__/readings';
import { MergeAskService } from './merge-ask.service';
import { PullRequestFollowService } from './pull-request-follow.service';

const urlOf = (number: number): string =>
  `https://github.com/acme/web/pull/${number}`;

type Host = Record<number, PullRequestReading['state']>;

describe('A thread asking to merge', () => {
  let orm: MikroORM;
  let runDao: RunDao;
  let itemDao: ItemDao;
  let follows: PullRequestFollowDao;
  let service: PullRequestFollowService;
  let notify: NotifyBroker;
  let outcomes: RunOutcomeBroker;
  let bus: AgentEventBus;
  let announced: RunStatusEvent[];
  let seq: number;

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
    seq = 0;
    await boot();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await orm.close(true);
  });

  /** The services as a daemon that has just started holds them, auto-fix off. */
  async function boot(): Promise<void> {
    const { em } = orm;
    bus = new AgentEventBus();
    announced = [];
    bus.allStatuses().subscribe((event) => announced.push(event));
    runDao = new RunDao(em);
    itemDao = new ItemDao(em);
    follows = new PullRequestFollowDao(em);
    const approvals = new ApprovalRegistry();
    notify = new NotifyBroker(em, runDao, bus, {
      listByIds: async () => [],
    } as unknown as ThreadMessageDao);
    notify.onModuleInit();
    outcomes = new RunOutcomeBroker(
      em,
      runDao,
      new RunOutcomeHistoryService(em, itemDao, {
        all: () => new Map(),
      } as unknown as AgentAdapterRegistry),
      {
        announceOutcome: async () => undefined,
      } as unknown as PullRequestCaptureService,
      bus,
      {
        read: async () => ({ artifacts: [] }),
      } as unknown as ChatArtifactsService,
      new GoalWritersBroker(),
    );
    const profiles = profileOwning('own');
    const news = new PullRequestNewsService(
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
      itemDao,
      bus,
      notify,
      profiles,
      { stillRunning: () => [] } as unknown as MonitorRegistry,
      { has: () => false } as unknown as ProcessRegistry,
      { worksBetweenTurns: () => false } as unknown as AgentSessionRegistry,
      {} as AgentAdapterRegistry,
      {
        useAwaitedChecks: () => undefined,
      } as unknown as AgentActivityService,
      { publish: () => undefined } as unknown as HostWakeBus,
      { statusOf: () => 'idle' } as unknown as ThreadDeliveryService,
      approvals,
      {
        onConversationTurnEnded: () => () => undefined,
      } as unknown as TeamExecutorService,
      { inCallOf: async () => null } as unknown as ItemCallIndexService,
      new ItemSeqAllocator(em, itemDao),
      new MergeAskService(
        em,
        runDao,
        itemDao,
        new ThreadAnswerService(em, itemDao),
        profiles,
        news,
        notify,
        outcomes,
      ),
      { loginOfWork: async () => null } as unknown as CodeAccountService,
    );
    service.onModuleInit();
    await service.setConfig({
      autoFix: false,
      offSince: null,
      followSince: new Date(0).toISOString(),
    });
  }

  /** A finished thread of this profile that opened these pull requests. */
  async function thread(id: string, numbers: readonly number[]): Promise<void> {
    await runDao.create({
      id,
      status: 'completed',
      agentKind: 'claude',
      profileId: 'own',
      createdAt: new Date(),
      pullRequests: JSON.stringify(
        numbers.map((number, at) => ({
          owner: 'acme',
          repo: 'web',
          number,
          url: urlOf(number),
          seq: at,
        })),
      ),
    });
    bus.publishPullRequestsCaptured({
      runId: id,
      pullRequests: numbers.map((number) => ({
        owner: 'acme',
        repo: 'web',
        number,
        url: urlOf(number),
        occurredAt: new Date().toISOString(),
      })),
    });
    await vi.waitFor(async () =>
      expect(await orm.em.fork().count(PullRequestFollow, { runId: id })).toBe(
        numbers.length,
      ),
    );
  }

  async function row(
    runId: string,
    kind: ItemKind,
    role: string | null,
    payload: unknown,
  ): Promise<ItemWire> {
    seq += 1;
    await itemDao.create({
      runId,
      seq,
      kind,
      role,
      payload: JSON.stringify(payload),
    });
    return {
      id: `item-${seq}`,
      runId,
      memberId: null,
      seq,
      kind,
      role,
      payload,
      createdAt: new Date().toISOString(),
      inCall: null,
    };
  }

  const sink = (runId: string) => ({
    persistItem: (
      _memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
    ) => row(runId, kind, role, payload),
    recorder: () => ({
      memberId: 'agent',
      conversationId: null,
      callId: null,
    }),
  });

  async function record(
    runId: string,
    action: AskAction | null,
    needsYou = 'Merge the pull request.',
  ): Promise<string> {
    outcomes.register(runId, 'agent', sink(runId));
    const input: ThreadOutcomeInput = {
      kind: 'success',
      summary: 'Opened the pull request.',
      needsYou,
      mainPage: null,
      ...(action === null ? {} : { action }),
    };
    return (await outcomes.recordThread(runId, 'agent', 'agent', input)).status;
  }

  const outcomeOf = async (runId: string) =>
    readThreadOutcome(
      (await runDao.getById(runId, orm.em.fork()))!.threadOutcome,
    );

  /** The pull requests the daemon asks to have read now, by number. */
  const due = async (): Promise<number[]> =>
    (await service.due()).follows
      .map((follow) => follow.pullRequest.number)
      .sort((a, b) => a - b);

  /** Electron main reads what is due and the host answers `states`; the next ask settles it. */
  async function hostSays(states: Host): Promise<void> {
    const { follows: asked } = await service.due();
    await service.report({
      readings: asked.map((follow) => ({
        followId: follow.followId,
        reading: reading([], { state: states[follow.pullRequest.number] }),
      })),
    });
    vi.setSystemTime(Date.now() + 31 * MINUTE);
    await service.due();
  }

  it('closes only once every pull request is merged, with auto-fix off', async () => {
    await thread('chat', [1, 2]);
    await record('chat', 'merge');
    expect(await due()).toEqual([1, 2]);

    await hostSays({ 1: 'merged', 2: 'open' });
    expect((await outcomeOf('chat'))?.mergedAt).toBeUndefined();
    expect(await due()).toEqual([2]);

    await hostSays({ 2: 'merged' });
    expect((await outcomeOf('chat'))?.mergedAt).toBeDefined();
    expect(announced.at(-1)?.outcome?.mergedAt).toBeDefined();
    vi.setSystemTime(Date.now() + 31 * MINUTE);
    expect(await due()).toEqual([]);
  });

  it('keeps standing while a pull request is closed without a merge, and reads it again only now and then', async () => {
    await thread('chat', [1]);
    await record('chat', 'merge');
    await hostSays({ 1: 'closed' });

    expect((await outcomeOf('chat'))?.mergedAt).toBeUndefined();
    const { follows: again } = await service.due();
    await service.report({
      readings: again.map((follow) => ({
        followId: follow.followId,
        reading: reading([], { state: 'closed' }),
      })),
    });
    vi.setSystemTime(Date.now() + 5 * MINUTE);
    expect(await due()).toEqual([]);
  });

  it('reads nothing for a request that is not to merge, and keeps one of a thread with no pull request', async () => {
    await thread('check', [1]);
    await record('check', 'check', 'Try the page.');
    await thread('plain', [2]);
    await record('plain', null);
    await thread('none', []);
    await record('none', 'merge');

    expect(await due()).toEqual([]);
    expect((await outcomeOf('none'))?.mergedAt).toBeUndefined();
  });

  it('closes a request recorded after the merge, after a restart too', async () => {
    await thread('chat', [1]);
    await record('chat', 'merge');
    await hostSays({ 1: 'merged' });
    expect((await outcomeOf('chat'))?.mergedAt).toBeDefined();

    await boot();
    expect(await record('chat', 'merge', 'Merge it.')).toBe('recorded');
    expect((await outcomeOf('chat'))?.mergedAt).toBeUndefined();
    await hostSays({ 1: 'merged' });
    expect((await outcomeOf('chat'))?.mergedAt).toBeDefined();
  });

  it('stands again for a new request about a new pull request, the same words included', async () => {
    await thread('chat', [1]);
    await record('chat', 'merge');
    await hostSays({ 1: 'merged' });

    await runDao.updateById('chat', {
      pullRequests: JSON.stringify(
        [1, 3].map((number, at) => ({
          owner: 'acme',
          repo: 'web',
          number,
          url: urlOf(number),
          seq: at,
        })),
      ),
    });
    expect(await record('chat', 'merge')).toBe('recorded');

    expect(await due()).toEqual([3]);
    expect((await outcomeOf('chat'))?.mergedAt).toBeUndefined();
  });

  it('no longer reads for a request the user has answered', async () => {
    await thread('chat', [1]);
    await record('chat', 'merge');
    await row('chat', 'message', 'user', { text: 'not yet' });

    expect(await due()).toEqual([]);
  });

  it('lowers a flag that asked to merge, and leaves a plain one standing', async () => {
    await thread('merge', [1]);
    await thread('plain', [2]);
    notify.register('merge', 'agent', sink('merge'));
    notify.register('plain', 'agent', sink('plain'));
    await notify.notify(
      'merge',
      'agent',
      'agent',
      'Merge #1.',
      undefined,
      'merge',
    );
    await notify.notify('plain', 'agent', 'agent', 'Look at #2.');
    expect(await due()).toEqual([1]);

    await hostSays({ 1: 'merged' });

    const flagOf = async (id: string) =>
      readUserFlag(await runDao.userFlagOf(id, orm.em.fork()));
    expect(await flagOf('merge')).toBeNull();
    expect(await flagOf('plain')).toMatchObject({ action: null });
    expect(announced).toContainEqual(
      expect.objectContaining({ runId: 'merge', flag: null }),
    );
  });

  it('closes on a merge the user pressed in the app', async () => {
    await thread('chat', [1]);
    await record('chat', 'merge');

    await service.merged({
      runId: 'chat',
      url: urlOf(1),
      how: 'squashed',
      base: 'main',
      skippedReview: false,
    });
    await service.due();

    expect((await outcomeOf('chat'))?.mergedAt).toBeDefined();
  });
});
