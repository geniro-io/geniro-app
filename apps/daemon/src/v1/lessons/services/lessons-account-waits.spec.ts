import { randomUUID } from 'node:crypto';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type { GoalDao } from '../../agents/dao/goal.dao';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ChatService } from '../../agents/services/chat.service';
import {
  backgroundServices,
  noPins,
} from '../../background-jobs/__tests__/background-services';
import type {
  BackgroundJobList,
  BackgroundModelChoice,
} from '../../background-jobs/background-jobs.types';
import { BackgroundStandInDao } from '../../background-jobs/dao/background-stand-in.dao';
import { BackgroundStandInRow } from '../../background-jobs/entity/background-stand-in.entity';
import type { MemoryService } from '../../memory/services/memory.service';
import type { ProjectScopeService } from '../../projects/services/project-scope.service';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { AgentKind } from '../../runs/runs.types';
import { UsageEventBus } from '../../stats/services/usage-events.bus';
import type { LessonProposalDao } from '../dao/lesson-proposal.dao';
import { LessonSegmentDao } from '../dao/lesson-segment.dao';
import { LessonSegment } from '../entity/lesson-segment.entity';
import { LESSON_SEGMENT_MAX_ATTEMPTS } from '../lessons.types';
import { LessonAutoRunner } from './lesson-auto-runner.service';
import { LessonBackgroundJobSource } from './lesson-background-jobs.source';
import type { LessonCheckService } from './lesson-check.service';
import { LessonReflectionService } from './lesson-reflection.service';
import type { LessonSpendService } from './lesson-spend.service';
import { LessonsConfigService } from './lessons-config.service';
import { LessonsEventBus } from './lessons-events.bus';

const NOW = new Date('2026-12-31T13:00:00.000Z');
const RESET = '2027-01-03T11:00:00.000Z';
const LIMIT =
  "You've hit your weekly limit · resets Jan 3, 2027 at 3pm (Asia/Tbilisi)";
const SPARE: BackgroundModelChoice = {
  agentKind: AgentKind.Claude,
  model: 'sonnet',
  effort: null,
  contextWindow: null,
  modelParameters: {},
  configDir: '/p/spare',
};
const DEFAULT = { agentKind: AgentKind.Claude, configDir: null };

describe('lessons that wait for an account (in-memory sqlite)', () => {
  let orm: MikroORM;
  let daemon: ReturnType<typeof boot>;
  /** What an account answers a reflection: an error's words, or null when it files. */
  let answers: Map<string | null, string | null>;
  /** The account of every reflection started, by the thread it read. */
  let started: { thread: string; configDir: string | null; model: string }[];

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, LessonSegment, BackgroundStandInRow],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    await orm.schema.clear();
    answers = new Map([[null, LIMIT]]);
    started = [];
    daemon = boot();
    await daemon.standIns.onModuleInit();
    return () => vi.useRealTimers();
  });

  /** One daemon launch over the same database. */
  function boot() {
    const em = orm.em.fork() as EntityManager;
    const runs = new RunDao(em);
    const items = new ItemDao(em);
    const segments = new LessonSegmentDao(em);
    const bus = new AgentEventBus();
    const signIns = new AccountSignIns();
    const { accounts, standIns, registry } = backgroundServices({
      signIns,
      em,
      rows: new BackgroundStandInDao(em),
    });
    const config = new LessonsConfigService(standIns, noPins);
    config.set({
      mode: 'auto',
      reflector: {
        agent: 'claude',
        configDir: null,
        model: 'sonnet',
        effort: null,
        contextWindow: null,
        modelParameters: {},
      },
      checker: null,
    });
    const events = new LessonsEventBus();
    const chats = {
      createChat: async (input: {
        agentKind: AgentKind;
        model?: string;
        configDir?: string;
        analysisSource: { runId: string };
      }) => {
        started.push({
          thread: input.analysisSource.runId,
          configDir: input.configDir ?? null,
          model: input.model ?? '',
        });
        return runs.create({
          id: `refl-${randomUUID()}`,
          status: 'running',
          agentKind: input.agentKind,
          model: input.model ?? null,
          configDir: input.configDir ?? null,
          analysisSourceRunId: input.analysisSource.runId,
          analysisPurpose: 'lessons',
        });
      },
      sendMessage: async (runId: string) => {
        const { configDir } = (await runs.getById(runId, orm.em.fork()))!;
        const error = answers.get(configDir) ?? null;
        const status = error === null ? 'completed' : 'failed';
        const own = orm.em.fork();
        await new RunDao(own).updateById(runId, { status }, own);
        if (error === null) {
          await own.nativeUpdate(
            LessonSegment,
            { reflectionRunId: runId },
            { status: 'empty' },
          );
        } else {
          await items.create({
            runId,
            seq: 0,
            kind: 'error',
            inCall: '',
            payload: JSON.stringify({ message: error }),
          });
        }
        bus.publishRunStatus({ runId, status });
      },
      cancel: async () => undefined,
      delete: async () => undefined,
    } as unknown as ChatService;
    const reflections = new LessonReflectionService(
      em,
      runs,
      items,
      { listByRun: async () => [] } as unknown as GoalDao,
      chats,
      bus,
      {
        enabled: false,
        forgottenLessons: async () => [],
      } as unknown as MemoryService,
      { projectOfRun: async () => null } as unknown as ProjectScopeService,
      segments,
      { rejectedIn: async () => [] } as unknown as LessonProposalDao,
      config,
      events,
      accounts,
      noPins,
    );
    reflections.onModuleInit();
    new LessonBackgroundJobSource(
      em,
      registry,
      segments,
      { ofSegments: async () => [] } as unknown as LessonProposalDao,
      runs,
      { samplesOf: async () => new Map() } as unknown as LessonSpendService,
      {
        pendingLessonProposals: async () => new Set(),
      } as unknown as MemoryService,
      events,
      new UsageEventBus(),
    ).onModuleInit();
    const runner = new LessonAutoRunner(
      em,
      runs,
      segments,
      reflections,
      {
        releaseDeleted: async () => undefined,
      } as unknown as LessonCheckService,
      events,
      config,
      accounts,
    );
    return { runner, registry, standIns, accounts, signIns, config };
  }

  async function archive(thread: string): Promise<string> {
    const em = orm.em.fork();
    await new RunDao(em).create(
      {
        id: thread,
        title: thread,
        status: 'completed',
        agentKind: AgentKind.Claude,
        archivedAt: new Date(),
      },
      em,
    );
    await new ItemDao(em).create(
      { runId: thread, seq: 0, kind: 'message', inCall: '', payload: '{}' },
      em,
    );
    const { id } = await new LessonSegmentDao(em).create(
      {
        runId: thread,
        fromSeq: -1,
        toSeq: 0,
        closedBy: 'archive',
        closedAt: new Date(),
        status: 'queued',
      },
      em,
    );
    vi.setSystemTime(Date.now() + 1_000);
    return `lessons:${id}`;
  }

  const segmentOf = (jobId: string) =>
    orm.em
      .fork()
      .findOneOrFail(LessonSegment, { id: jobId.slice('lessons:'.length) });

  /** Let the runner look until it starts nothing more. */
  async function settle(): Promise<void> {
    let before = -1;
    while (before !== started.length) {
      before = started.length;
      daemon.runner.kick();
      await daemon.runner.idle();
      await vi.waitFor(async () =>
        expect(
          await orm.em.fork().count(LessonSegment, { status: 'reflecting' }),
        ).toBe(0),
      );
    }
  }

  const list = (): Promise<BackgroundJobList> =>
    daemon.registry.list({ limit: 20 });

  it('keeps a stretch its account’s limit stopped until the named reset, at no attempt’s cost', async () => {
    const job = await archive('Integrate slack');
    await settle();

    await expect(segmentOf(job)).resolves.toMatchObject({
      status: 'queued',
      attempts: 0,
      leaseUntil: new Date(RESET),
    });
    const waiting = await list();
    expect(waiting.holds).toEqual([
      {
        hold: {
          account: DEFAULT,
          cause: 'limit',
          window: 'weekly',
          usedPercent: 100,
          resetsAt: RESET,
        },
        jobIds: [job],
        suggestedReplies: false,
        standsIn: false,
      },
    ]);
    expect(waiting.running).toBe(0);

    vi.setSystemTime(new Date(Date.parse(RESET) - 60_000));
    await settle();
    expect(started).toHaveLength(1);

    answers.set(null, null);
    vi.setSystemTime(new Date(Date.parse(RESET) + 1_000));
    await settle();
    await expect(segmentOf(job)).resolves.toMatchObject({ status: 'empty' });
  });

  it('tries again in an hour when the limit names no reset', async () => {
    answers.set(null, "You've hit your usage limit");
    const job = await archive('Integrate slack');
    await settle();
    await expect(segmentOf(job)).resolves.toMatchObject({
      status: 'queued',
      attempts: 0,
    });
    vi.setSystemTime(Date.now() + 61 * 60_000);
    await settle();
    expect(started).toHaveLength(2);
  });

  it('still fails a stretch for good after three tries of any other error, and names its account', async () => {
    answers.set(null, 'the model is not available on this plan');
    const job = await archive('Integrate slack');
    await settle();

    expect(started).toHaveLength(LESSON_SEGMENT_MAX_ATTEMPTS);
    const { failed, holds } = await list();
    expect(holds).toEqual([]);
    expect(failed).toEqual([
      expect.objectContaining({
        id: job,
        account: DEFAULT,
        error: 'the model is not available on this plan',
      }),
    ]);

    await daemon.registry.run({ jobIds: [job], choice: SPARE, later: null });
    await settle();
    await expect(segmentOf(job)).resolves.toMatchObject({ status: 'empty' });
  });

  it('runs the ticked jobs at once on the picked account and leaves the others waiting', async () => {
    const ticked = await archive('Integrate slack');
    const left = await archive('Tasks on the board');
    await settle();
    started.length = 0;

    await expect(
      daemon.registry.run({ jobIds: [ticked], choice: SPARE, later: null }),
    ).resolves.toEqual({ queued: 1, skipped: 0 });
    await settle();

    expect(started).toEqual([
      { thread: 'Integrate slack', configDir: '/p/spare', model: 'sonnet' },
    ]);
    await expect(segmentOf(left)).resolves.toMatchObject({ status: 'queued' });
    expect((await list()).holds).toMatchObject([{ jobIds: [left] }]);
  });

  it('sends later requests to the picked account until the reset, after a restart too, then to their own again', async () => {
    const job = await archive('Integrate slack');
    await settle();
    await daemon.registry.run({
      jobIds: [job],
      choice: { ...SPARE, model: 'haiku' },
      later: { account: DEFAULT, on: true },
    });
    await settle();
    expect((await list()).standIns).toMatchObject([
      { account: DEFAULT, until: RESET },
    ]);

    daemon = boot();
    await daemon.standIns.onModuleInit();
    await archive('Next chat');
    await settle();
    // The request keeps its own model: only the account is replaced.
    expect(started.at(-1)).toEqual({
      thread: 'Next chat',
      configDir: '/p/spare',
      model: 'sonnet',
    });

    answers.set(null, null);
    vi.setSystemTime(new Date(Date.parse(RESET) + 1_000));
    await archive('After the reset');
    await settle();
    expect(started.at(-1)).toMatchObject({
      thread: 'After the reset',
      configDir: null,
    });
    expect((await list()).standIns).toEqual([]);
  });

  it('leaves later requests on their own account when the user turned that off', async () => {
    const job = await archive('Integrate slack');
    await settle();
    await daemon.registry.run({
      jobIds: [job],
      choice: SPARE,
      later: { account: DEFAULT, on: false },
    });
    await settle();
    const next = await archive('Next chat');
    await settle();
    expect(started.at(-1)).toMatchObject({ configDir: null });
    await expect(segmentOf(next)).resolves.toMatchObject({ status: 'queued' });
  });

  it('names the picked account when it is spent too, and moves on from it', async () => {
    answers.set(
      '/p/spare',
      "You've hit your weekly limit · resets Jan 2, 2027 at 11am (Asia/Tbilisi)",
    );
    const job = await archive('Integrate slack');
    await settle();
    await daemon.registry.run({
      jobIds: [job],
      choice: SPARE,
      later: { account: DEFAULT, on: true },
    });
    await settle();
    const { holds } = await list();
    expect(holds).toMatchObject([
      {
        hold: {
          account: { configDir: '/p/spare' },
          resetsAt: '2027-01-02T07:00:00.000Z',
        },
        jobIds: [job],
        standsIn: true,
      },
    ]);

    await daemon.registry.run({
      jobIds: [job],
      choice: { ...SPARE, configDir: '/p/third' },
      later: { account: holds[0]!.hold.account, on: true },
    });
    await settle();
    await archive('Next chat');
    await settle();
    expect(started.at(-1)).toMatchObject({
      thread: 'Next chat',
      configDir: '/p/third',
    });
  });

  it('lets an account run its own requests again once it is picked in place of its stand-in', async () => {
    answers.set('/p/spare', LIMIT);
    const job = await archive('Integrate slack');
    await settle();
    await daemon.registry.run({
      jobIds: [job],
      choice: SPARE,
      later: { account: DEFAULT, on: true },
    });
    await settle();
    answers.set(null, null);
    await daemon.registry.run({
      jobIds: [],
      choice: { ...SPARE, configDir: null },
      later: {
        account: { ...DEFAULT, configDir: SPARE.configDir },
        on: true,
      },
    });
    await archive('Next chat');
    await settle();
    expect(started.at(-1)).toMatchObject({
      thread: 'Next chat',
      configDir: null,
    });
  });

  it('waits for a signed-out account until it is signed in, and tries it no more before that', async () => {
    answers.set(null, 'Not logged in · Please run /login');
    const job = await archive('Integrate slack');
    daemon.signIns.lapsedOn(AgentKind.Claude, null);
    await settle();
    expect((await list()).holds).toMatchObject([
      { hold: { cause: 'signed_out', resetsAt: null }, jobIds: [job] },
    ]);
    vi.setSystemTime(Date.now() + 5 * 60 * 60_000);
    await settle();
    expect(started).toHaveLength(1);

    answers.set(null, null);
    daemon.signIns.signedIn(AgentKind.Claude, null);
    await settle();
    await expect(segmentOf(job)).resolves.toMatchObject({ status: 'empty' });
  });

  it('starts no job twice: one already read is skipped', async () => {
    answers.set(null, null);
    const job = await archive('Integrate slack');
    await settle();
    await expect(
      daemon.registry.run({ jobIds: [job], choice: SPARE, later: null }),
    ).resolves.toEqual({ queued: 0, skipped: 1 });
  });
});
