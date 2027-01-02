import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { BadRequestException } from '@packages/common';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { HOST_BOARD_TOOLS } from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { RunGroupDao } from '../../agents/dao/run-group.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import type { ChatService } from '../../agents/services/chat.service';
import { ResourceCardBroker } from '../../agents/services/resource-card.broker';
import type { RunGroupsService } from '../../agents/services/run-groups.service';
import type { TurnFolderService } from '../../agents/services/turn-folder.service';
import type * as LocalMediaRoots from '../../agents/utils/local-media-roots';
import { noMachineActs } from '../../machines/__tests__/no-machine-acts';
import type { MachineActs } from '../../machines/services/machine-acts.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import {
  PROJECT_FAILURE_BREAKER_THRESHOLD,
  PROJECT_INSTRUCTIONS_MAX,
} from '../../projects/projects.types';
import { ProjectQueueService } from '../../projects/services/project-queue.service';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { RunGroup } from '../../runs/entity/run-group.entity';
import type { CliProfile } from '../../teams/services/cli-profiles.service';
import type { RunTeamService } from '../../teams/services/run-team.service';
import { TaskBoardBroker } from '../../teams/services/task-board.broker';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import type { TeamOverlayService } from '../../teams/services/team-overlay.service';
import type { TeamStoreService } from '../../teams/services/team-store.service';
import { configDirToken } from '../../teams/utils/config-dir-redaction';
import { fakeLiveWork } from '../__tests__/fake-live-work';
import { BoardReceiptDao } from '../dao/board-receipt.dao';
import { EpicCheckDao } from '../dao/epic-check.dao';
import { EpicPlanDao } from '../dao/epic-plan.dao';
import { LabelInstructionDao } from '../dao/label-instruction.dao';
import { TaskDao } from '../dao/task.dao';
import { BoardReceipt } from '../entity/board-receipt.entity';
import { EpicCheck } from '../entity/epic-check.entity';
import { EpicPlan } from '../entity/epic-plan.entity';
import { LabelInstruction } from '../entity/label-instruction.entity';
import { Task } from '../entity/task.entity';
import type { EpicWire } from '../epics.types';
import {
  TASK_DESCRIPTION_MAX,
  TASK_FILES_MAX,
  TASK_REPORT_MAX,
  type TaskChangedEvent,
  type TaskStatus,
} from '../tasks.types';
import { BOARD_TOOLS } from '../utils/board-tools';
import { MAX_REPORT_IMAGES } from '../utils/report-images';
import { EPIC_TASK_FINISH_EXAMPLE } from '../utils/task-handoff';
import { BoardReceiptsService } from './board-receipts.service';
import { EpicReaderService } from './epic-reader.service';
import type { EpicsService } from './epics.service';
import type { LabelInstructionsService } from './label-instructions.service';
import { TaskAttachmentService } from './task-attachment.service';
import { TaskBoardToolService } from './task-board-tool.service';
import { TaskBoardVocabularyService } from './task-board-vocabulary.service';
import { TaskEventBus } from './task-events.bus';
import { TaskFilesService } from './task-files.service';
import { TaskRunsService } from './task-runs.service';
import type { TaskWorkplaceService } from './task-workplace.service';
import { TasksService, type TaskUpdatePatch } from './tasks.service';

/**
 * The temp roots a copy may come from, switched off by a case that must show
 * the PROJECT's and the CARD's folders are what let a file through — every
 * scratch directory a spec can make sits under them otherwise.
 */
const tempRoots = vi.hoisted(() => ({ on: true }));
vi.mock('../../agents/utils/local-media-roots', async (importOriginal) => {
  const real = await importOriginal<typeof LocalMediaRoots>();
  return {
    ...real,
    localMediaRoots: (runFolder: string | null) =>
      tempRoots.on
        ? real.localMediaRoots(runFolder)
        : runFolder === null
          ? []
          : [runFolder],
  };
});

/** Where this spec's copied screenshots land — removed after each case. */
const ATTACHMENTS_ROOT = join(tmpdir(), 'geniro-task-board-tool-spec');

/** The JSON a board answer carries after its lead sentence. */
const jsonOf = (text: string): unknown =>
  JSON.parse(text.slice(text.indexOf('\n\n') + 2));

describe('TaskBoardToolService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let tasks: TasksService;
  let taskDao: TaskDao;
  let projectDao: ProjectDao;
  let runDao: RunDao;
  let broker: TaskBoardBroker;
  let service: TaskBoardToolService;
  let pastedIds: string[] = [];
  let pastedFolder: string | null = null;
  let changes: TaskChangedEvent[];
  let profiles: CliProfile[] = [];
  let project: Project;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [
          Project,
          Task,
          Run,
          Item,
          LabelInstruction,
          RunGroup,
          EpicPlan,
          EpicCheck,
          BoardReceipt,
        ],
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
    rmSync(ATTACHMENTS_ROOT, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await orm.schema.clear();
    em = orm.em.fork();
    taskDao = new TaskDao(em);
    projectDao = new ProjectDao(em);
    runDao = new RunDao(em);
    const labelInstructions = new LabelInstructionDao(em);
    const groups = new RunGroupDao(em);
    const resources = new ResourceCardBroker();
    const events = new TaskEventBus();
    changes = [];
    events.allChanges().subscribe((event) => changes.push(event));
    const attachments = new TaskAttachmentService(ATTACHMENTS_ROOT);
    const reader = new EpicReaderService(
      taskDao,
      new EpicPlanDao(em),
      new EpicCheckDao(em),
      runDao,
    );
    tasks = new TasksService(
      em,
      taskDao,
      projectDao,
      events,
      attachments,
      runDao,
      fakeLiveWork().liveWork,
      reader,
    );
    const teams = {
      list: async () => [
        { slug: 'dev-team', name: 'Dev Team', description: 'A team' },
      ],
    } as unknown as TeamStoreService;
    const vocabulary = new TaskBoardVocabularyService(
      em,
      taskDao,
      projectDao,
      labelInstructions,
      teams,
      {
        list: async () => ({
          agents: [
            { id: 'helper', agent: { name: 'Helper' }, projectId: null },
          ],
          unreadable: [],
        }),
      } as never,
      {
        all: () =>
          new Map([
            [
              'claude',
              {
                getConfig: () => ({
                  identity: { displayName: 'Claude Code' },
                  approval: { modes: ['auto', 'ask', 'plan'] },
                }),
              },
            ],
          ]),
      } as never,
      { resolve: async () => '2.1.300' } as never,
      { register: () => undefined } as never,
      {
        list: async (_agent: string, configDir: string | null) =>
          configDir === '/profiles/lab'
            ? [{ id: 'astra', label: 'Astra', source: 'cli' }]
            : [{ id: 'opus', label: 'Opus', source: 'cli' }],
      } as never,
      {
        list: async (_agent: string, model: string | null) => ({
          efforts:
            model === 'opus'
              ? [{ id: 'max', label: 'Max' }]
              : [{ id: 'high', label: 'High' }],
          unavailableReason: null,
          exact: true,
        }),
      } as never,
      { list: async () => [...profiles] } as never,
    );
    broker = new TaskBoardBroker();
    service = new TaskBoardToolService(
      em,
      broker,
      runDao,
      taskDao,
      projectDao,
      tasks,
      new TaskRunsService(
        em,
        taskDao,
        projectDao,
        runDao,
        tasks,
        {} as ChatService,
        new ProjectQueueService(em, projectDao, taskDao, runDao, {} as ItemDao),
        {} as TeamExecutorService,
        {} as RunGroupsService,
        {} as LabelInstructionsService,
        {} as RunTeamService,
        {} as TurnFolderService,
        {} as ItemDao,
        {} as AgentEventBus,
        {} as TaskWorkplaceService,
        {} as TeamOverlayService,
        noMachineActs(),
        {} as never,
      ),
      new TaskFilesService(em, taskDao, tasks, attachments),
      teams,
      vocabulary,
      resources,
      groups,
      labelInstructions,
      {
        pastedImageIds: async () => pastedIds,
      } as unknown as ItemDao,
      {
        folderOf: () => pastedFolder,
        pathOf: (_runId: string, id: string) => join(pastedFolder!, id),
      } as unknown as AttachmentStoreService,
      {
        factsFor: (cards: readonly Task[]) =>
          reader.factsFor(cards, orm.em.fork()),
        read: async (taskId: string): Promise<EpicWire> => ({
          taskId,
          revision: 2,
          doneWhen: [{ text: 'It works', verdict: null, evidence: null }],
          proposal: null,
          lastDeclined: null,
          check: null,
        }),
      } as unknown as EpicsService,
      undefined,
      new BoardReceiptsService(new BoardReceiptDao(em), new AgentEventBus()),
    );
    service.onModuleInit();
    project = await projectDao.create({
      name: 'Geniro',
      folder: '/tmp/geniro-task-board-tool-spec',
      taskKey: 'GEN',
      configDir: '/tmp/profiles/work',
    });
    // The conversations the tools are called from: a plain chat in `auto`,
    // and one in `ask`.
    for (const [id, approval] of [
      ['chat', 'auto'],
      ['ask-chat', 'ask'],
      ['review-chat', 'autoReview'],
    ] as const) {
      await runDao.create({
        id,
        teamId: null,
        status: 'completed',
        agentKind: 'claude',
        approval,
      });
    }
    await labelInstructions.create({
      projectId: null,
      label: 'implementation',
      instructions: 'Use the implement skill.',
    });
  });

  describe('a report its server asks again, the answer lost', () => {
    const once = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
    const SAID = { status: 'in_review', report: 'Weighed by the agent' };
    const say = (late?: Date, given: Record<string, unknown> = SAID) =>
      service.call(
        { runId: 'worker', memberId: 'chat', conversationId: null, once, late },
        'update_task',
        given,
      );
    /** This Mac started again: nothing of what it held in memory is left. */
    const restart = () =>
      Object.assign(service, {
        receipts: new BoardReceiptsService(
          new BoardReceiptDao(orm.em.fork()),
          new AgentEventBus(),
        ),
      });
    let card: string;

    beforeEach(async () => {
      ({ id: card } = await tasks.create({
        projectId: project.id,
        title: 'Weigh it',
      }));
      await tasks.moveStatus(card, { from: 'backlog', to: 'in_progress' });
      await runDao.create({
        id: 'worker',
        teamId: null,
        status: 'running',
        agentKind: 'claude',
        taskId: card,
        approval: 'ask',
        projectId: project.id,
      });
      await tasks.update(card, { runId: 'worker' });
    });

    it('leaves what the user wrote after it was written, though this Mac started again between', async () => {
      expect((await say()).isError).toBe(false);
      restart();
      await tasks.update(card, { report: 'Corrected by hand' });
      await tasks.moveStatus(card, { from: 'in_review', to: 'in_progress' });

      expect((await say(new Date())).isError).toBe(false);

      expect(await tasks.get(card)).toMatchObject({
        status: 'in_progress',
        report: 'Corrected by hand',
      });
    });

    it('writes only what was not written when this Mac stopped in the middle', async () => {
      vi.spyOn(tasks, 'moveStatus').mockRejectedValueOnce(
        new Error('the disk is full'),
      );
      await expect(
        say(undefined, { ...SAID, title: 'Weigh it twice' }),
      ).rejects.toThrow('the disk is full');
      restart();
      await tasks.update(card, { report: 'Corrected by hand' });

      await say(new Date(), { ...SAID, title: 'Weigh it twice' });

      expect(await tasks.get(card)).toMatchObject({
        title: 'Weigh it twice',
        status: 'in_review',
        report: 'Corrected by hand',
      });
      restart();
      await tasks.update(card, { title: 'Named by hand' });
      await say(new Date(), { ...SAID, title: 'Weigh it twice' });
      expect((await tasks.get(card)).title).toBe('Named by hand');
    });

    const picture = (writer: () => Promise<void>) => {
      const file = vi.fn(async (): Promise<never> => {
        await writer();
        throw new Error('no such file there');
      });
      Object.assign(service, {
        acts: { isElsewhere: () => true, file } as unknown as MachineActs,
      });
      return file;
    };
    const SHOWN = { report: 'Weighed ![it](/work/scales.png)' };
    const stopBeforeReport = () =>
      vi
        .spyOn(tasks, 'updateStanding')
        .mockRejectedValueOnce(new Error('the disk is full'));

    it('leaves what the user wrote while its picture was still on the way', async () => {
      picture(async () => undefined);
      stopBeforeReport();
      await expect(say(undefined, SHOWN)).rejects.toThrow('the disk is full');
      restart();
      const fetched = picture(async () => {
        await tasks.update(card, { report: 'Corrected by hand' });
      });

      const said = await say(new Date(), SHOWN);

      expect(fetched).toHaveBeenCalledOnce();
      expect((await tasks.get(card)).report).toBe('Corrected by hand');
      expect(said).toMatchObject({
        isError: false,
        text: expect.stringMatching(
          /^Nothing was changed on GEN-1\..*Left as somebody changed it on the board meanwhile: report\./s,
        ),
      });
    });

    describe('that was said while this Mac was away, and is heard of first now', () => {
      let named: string;
      let picked: string;
      beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
        const anEpic = async (title: string) =>
          (await tasks.create({ projectId: project.id, type: 'epic', title }))
            .id;
        named = await anEpic('Named by the agent');
        picked = await anEpic('Picked by the user');
      });
      afterEach(() => {
        vi.useRealTimers();
      });
      /** The moment the clock stands at; it goes on a second later. */
      const now = (): Date => {
        const at = new Date();
        vi.setSystemTime(at.getTime() + 1_000);
        return at;
      };
      const tell = (said: Date, given: Record<string, unknown>) =>
        service.call(
          {
            runId: 'worker',
            memberId: 'chat',
            conversationId: null,
            once: randomUUID(),
            late: said,
          },
          'update_task',
          given,
        );

      it.each<[string, () => TaskUpdatePatch, () => Record<string, unknown>]>([
        [
          'its initiative',
          () => ({ parentId: picked }),
          () => ({ epic: named }),
        ],
        ['its title', () => ({ title: 'Mine' }), () => ({ title: 'Its' })],
        [
          'its description',
          () => ({ description: 'Mine', expectedDescription: null }),
          () => ({ description: 'Its' }),
        ],
        ['its labels', () => ({ labels: ['mine'] }), () => ({ labels: [] })],
        [
          'its priority',
          () => ({ priority: 'high' }),
          () => ({ priority: 'low' }),
        ],
        [
          'its due date',
          () => ({ dueDate: '2027-01-02' }),
          () => ({ dueDate: null }),
        ],
        [
          'what it waits for',
          () => ({ blockedBy: [] }),
          () => ({ blockedBy: ['GEN-4'] }),
        ],
      ])(
        'is written, and %s stays as the user changed it since',
        async (_what, mine, its) => {
          const other = await tasks.create({
            projectId: project.id,
            title: 'Buy the scales',
          });
          await tasks.update(card, { blockedBy: [other.id] });
          const said = now();
          const left = await tasks.update(card, mine());

          const answer = await tell(said, { ...its(), report: 'Weighed' });

          expect(answer.isError, answer.text).toBe(false);
          expect(await tasks.get(card)).toEqual({
            ...left,
            report: 'Weighed',
            reportedAt: expect.any(String),
            updatedAt: expect.any(String),
          });
        },
      );

      it('changes what the user changed before it was said, and what they left alone since', async () => {
        await tasks.update(card, { parentId: picked });
        now();
        const said = now();
        await tasks.update(card, { title: 'Mine' });

        await tell(said, { epic: named, title: 'Its', priority: 'low' });

        expect(await tasks.get(card)).toMatchObject({
          parent: { id: named },
          title: 'Mine',
          priority: 'low',
        });
      });

      it('takes the newer word of the same agent, told after the older one', async () => {
        const [first, second] = [now(), now()];

        await tell(first, { report: 'Half weighed', epic: picked });
        await tell(second, { report: 'Weighed', epic: named });

        expect(await tasks.get(card)).toMatchObject({
          report: 'Weighed',
          parent: { id: named },
        });
      });

      it('is written though the initiative it names was closed since', async () => {
        const said = now();
        await tasks.moveStatus(named, { from: 'backlog', to: 'canceled' });

        const answer = await tell(said, {
          status: 'in_review',
          report: 'Weighed',
          epic: named,
        });

        expect(answer.isError, answer.text).toBe(false);
        expect(await tasks.get(card)).toMatchObject({
          report: 'Weighed',
          parent: null,
        });
      });
    });

    describe('that puts the card into an initiative', () => {
      let named: string;
      let picked: string;
      beforeEach(async () => {
        const anEpic = async (title: string) =>
          (await tasks.create({ projectId: project.id, type: 'epic', title }))
            .id;
        named = await anEpic('Named by the agent');
        picked = await anEpic('Picked by the user');
      });
      const epicNow = async () => (await tasks.get(card)).parent?.id;

      it('leaves it in the one the user moved it to since', async () => {
        const given = { epic: named, report: 'Weighed' };
        stopBeforeReport();
        await expect(say(undefined, given)).rejects.toThrow('the disk is full');
        restart();
        await tasks.update(card, { parentId: picked });

        expect((await say(new Date(), given)).isError).toBe(false);

        expect(await epicNow()).toBe(picked);
        expect((await tasks.get(card)).report).toBe('Weighed');
      });

      it('does not take what it wrote itself before this Mac stopped for a change of somebody', async () => {
        const given = { epic: named, report: 'Weighed' };
        const write = tasks.updateStanding.bind(tasks);
        vi.spyOn(tasks, 'updateStanding')
          .mockImplementationOnce(write)
          .mockRejectedValueOnce(new Error('the disk is full'));
        await expect(say(undefined, given)).rejects.toThrow('the disk is full');
        restart();

        const said = await say(new Date(), given);

        expect(await epicNow()).toBe(named);
        expect(said.text).toMatch(/^Updated GEN-1: changed report\./);
        expect(said.text).not.toContain('somebody changed it');
      });

      it('says so when the user moved it while it was being written', async () => {
        const write = tasks.updateStanding.bind(tasks);
        vi.spyOn(tasks, 'updateStanding').mockImplementationOnce(
          async (...change) => {
            await tasks.update(card, { parentId: picked });
            return write(...change);
          },
        );

        const said = await say(undefined, { epic: named });

        expect(await epicNow()).toBe(picked);
        expect(said.text).toMatch(
          /^Nothing was changed on GEN-1\..*on the board meanwhile: epic\./s,
        );
        expect(said.text).not.toContain('Named by the agent" now');
      });
    });

    it('is finished on the card it was first said of, whatever the chat works since', async () => {
      stopBeforeReport();
      await expect(say(undefined, { report: 'Weighed' })).rejects.toThrow(
        'the disk is full',
      );
      restart();
      const { id: next } = await tasks.create({
        projectId: project.id,
        title: 'Weigh the next one',
      });
      await runDao.updateById('worker', { taskId: next }, orm.em.fork());
      await tasks.update(next, { runId: 'worker' });

      await say(undefined, { report: 'Weighed' });

      expect((await tasks.get(next)).report).toBeNull();
      expect((await tasks.get(card)).report).toBe('Weighed');
    });

    it.each([
      ['refused', { ...SAID, handoff: 'none' }, 'handoff'],
      ['named no card', { ...SAID, task: 'GEN-999' }, 'UNKNOWN_TASK'],
    ])(
      'stays refused when it was %s, though this Mac started again between',
      async (_how, given, why) => {
        const refused = await say(undefined, given);
        expect(refused).toMatchObject({
          isError: true,
          text: expect.stringContaining(why),
        });
        restart();

        expect(await say(new Date(), given)).toEqual(refused);
        expect(await tasks.get(card)).toMatchObject({
          status: 'in_progress',
          report: null,
        });
      },
    );

    it.each([
      ['a number', 42],
      ['nothing', null],
      ['a list', ['GEN-1']],
    ])(
      'is refused as here when it names %s for its card, and again after a restart',
      async (_what, task) => {
        const given = { ...SAID, task };
        const here = await service.call(
          { runId: 'worker', memberId: 'chat', conversationId: null },
          'update_task',
          given,
        );
        expect(here).toMatchObject({
          isError: true,
          text: expect.stringContaining('INVALID_ARGS'),
        });

        expect(await say(undefined, given)).toEqual(here);
        restart();
        expect(await say(new Date(), given)).toEqual(here);

        expect(await tasks.get(card)).toMatchObject({
          status: 'in_progress',
          report: null,
        });
      },
    );

    it('is made once while the first is still being made', async () => {
      const move = vi.spyOn(tasks, 'moveStatus');
      const [first, second] = await Promise.all([say(), say(new Date())]);
      expect(second).toBe(first);
      expect(move).toHaveBeenCalledOnce();
    });
  });

  const call = (name: string, args: Record<string, unknown>, runId = 'chat') =>
    broker.call({ runId, memberId: 'chat', conversationId: null }, name, args);

  /** A card in `in_progress`, worked by `runId`. */
  const working = async (
    runId = 'run-1',
    approval: 'auto' | 'ask' | null = null,
  ) => {
    const task = await tasks.create({
      projectId: project.id,
      title: 'ship it',
    });
    await tasks.moveStatus(task.id, { from: 'backlog', to: 'in_progress' });
    await runDao.create({
      id: runId,
      teamId: null,
      status: 'running',
      agentKind: 'claude',
      taskId: task.id,
      taskIdentifier: 'GEN-1',
      approval,
    });
    await tasks.update(task.id, { runId });
    return task;
  };

  const fresh = async (taskId: string) =>
    taskDao.getById(taskId, orm.em.fork());

  const UPDATE_USAGE =
    'INVALID_ARGS: call update_task({task: "<card key or id>", <only the fields to change>}) — task may be left out for the card this conversation works.';

  const arm = async (intake: TaskStatus = 'todo') => {
    const row = await projectDao.getById(project.id, em);
    row!.autopilotEnabled = true;
    row!.autopilotIntakeStatus = intake;
    await em.flush();
  };

  it('lists every board tool once the board is installed, and none after it is destroyed', async () => {
    expect(broker.tools().map((tool) => tool.name)).toEqual([
      ...HOST_BOARD_TOOLS,
    ]);

    service.onModuleDestroy();

    expect(broker.tools()).toEqual([]);
    expect(await call('list_projects', {})).toEqual({
      text: 'The task board is not available.',
      isError: true,
    });
  });

  it('says when an armed project waits for its usage limit', async () => {
    await arm();
    const row = await projectDao.getById(project.id, em);
    const until = new Date(Date.now() + 60_000);
    row!.autopilotLimitUntil = until;
    await em.flush();

    const listed = await call('list_projects', {});

    expect(listed.text).toContain('waiting for its usage limit to reset');
    expect(listed.text).toContain(
      `"waitingForUsageLimitUntil": "${until.toISOString()}"`,
    );

    const filed = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'x',
      status: 'todo',
      agentKind: 'claude',
    });

    expect(filed.text).toContain(
      `usage limit to reset at ${until.toISOString()}`,
    );
  });

  it('files a card from a plain chat with its own fields set, through the service the board uses', async () => {
    const answer = await call('create_task', {
      type: 'task',
      project: 'gen',
      title: '  Board tools for every agent  ',
      description: 'So a chat can file a ticket.',
      priority: 'high',
      labels: ['implementation'],
      dueDate: '2026-10-31',
      agentKind: 'claude',
      sourceRef: 'LIN-7',
    });

    expect(answer.isError).toBe(false);
    expect(answer.text).toMatch(
      /^Created GEN-1 "Board tools for every agent" in `backlog` on project GEN \(Geniro\)\./,
    );
    // What it will run as, and what of that is the project's, so the agent
    // can report it.
    expect(answer.text).toContain(
      'It runs on claude, in folder /tmp/geniro-task-board-tool-spec (from the project), with model=(not set), effort=(not set), approval=(not set), configDir=(not set).',
    );
    const [stored] = await taskDao.listForProject(project.id, orm.em.fork());
    expect(stored).toMatchObject({
      title: 'Board tools for every agent',
      description: 'So a chat can file a ticket.',
      status: 'backlog',
      priority: 'high',
      labels: '["implementation"]',
      dueDate: '2026-10-31',
      agentKind: 'claude',
      sourceRef: 'LIN-7',
      number: 1,
    });
    expect(changes.at(-1)).toMatchObject({
      taskId: stored!.id,
      status: 'backlog',
    });
    expect(jsonOf(answer.text)).toMatchObject({
      key: 'GEN-1',
      labels: ['implementation'],
    });
  });

  it('files one card per sourceRef of a project, naming the card that has it, also for two calls at once', async () => {
    const file = (title: string, sourceRef: string, projectKey = 'GEN') =>
      call('create_task', {
        type: 'task',
        project: projectKey,
        title,
        sourceRef,
      });

    const answers = await Promise.all([
      file('First', 'ENG-142'),
      file('Second', 'eng-142'),
    ]);

    expect(answers.filter((answer) => !answer.isError)).toHaveLength(1);
    const refused = answers.find((answer) => answer.isError);
    expect(refused?.text).toMatch(
      /^TASK_SOURCE_REF_TAKEN: .*GEN-1 \(backlog\)/,
    );
    expect(
      (await file('Third', 'https://linear.app/acme/issue/ENG-142/slug'))
        .isError,
    ).toBe(true);
    expect((await file('Other', 'ENG-143')).isError).toBe(false);
    expect(
      await taskDao.listForProject(project.id, orm.em.fork()),
    ).toHaveLength(2);

    const found = await call('list_tasks', { query: 'eng-143' });
    expect(jsonOf(found.text)).toMatchObject([
      { title: 'Other', sourceRef: 'ENG-143' },
    ]);
  });

  it('says so when a card lands in an ARMED project’s intake column, and not otherwise', async () => {
    await arm();

    const intake = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'Start me',
      status: 'todo',
      agentKind: 'claude',
    });
    const parked = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'Leave me',
      agentKind: 'claude',
    });

    expect(intake.text).toContain('AUTOPILOT: project GEN (Geniro) is ARMED');
    expect(intake.text).toContain('20 seconds');
    expect(parked.text).not.toContain('AUTOPILOT');

    const moved = await call('update_task', {
      task: 'GEN-2',
      status: 'todo',
    });
    expect(moved.text).toContain('moved `backlog` → `todo`');
    expect(moved.text).toContain('AUTOPILOT');
  });

  it('names what the card inherits — the project’s agent, never the CLI settings it used to hold', async () => {
    const row = await projectDao.getById(project.id, em);
    row!.agentId = 'rosa';
    row!.agentKind = 'cursor-agent';
    row!.model = 'kimi-k3';
    await em.flush();

    const own = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'x',
      agentKind: 'claude',
    });
    const inherited = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'y',
    });

    // The lead sentence; the card's JSON still lists the project's value
    // beside its own under `runConfiguration`, which is accurate.
    const lead = own.text.split('\n\n')[0];
    expect(lead).toContain('It runs on claude,');
    expect(lead).not.toContain('kimi-k3');
    expect(inherited.text).toContain(
      'It runs as the saved agent `rosa` (from the project)',
    );
    expect(inherited.text.split('\n\n')[0]).not.toContain('kimi-k3');
  });

  it('refuses an `ask` chat a card in an ARMED intake — the autopilot would run it unattended — and changes nothing', async () => {
    await arm();
    await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'parked',
      agentKind: 'claude',
    });

    const filed = await call(
      'create_task',
      {
        type: 'task',
        project: 'GEN',
        title: 'start me',
        status: 'todo',
        agentKind: 'claude',
      },
      'ask-chat',
    );
    const moved = await call(
      'update_task',
      { task: 'GEN-1', title: 'renamed', status: 'todo' },
      'ask-chat',
    );
    const backlog = await call(
      'create_task',
      { type: 'task', project: 'GEN', title: 'fine', agentKind: 'claude' },
      'ask-chat',
    );

    for (const answer of [filed, moved]) {
      expect(answer.isError).toBe(true);
      expect(answer.text).toContain(
        'runs in `ask` approval, so it may not put a card in that intake or change existing cards on this board',
      );
    }
    expect(backlog.isError).toBe(false);
    const rows = await taskDao.listAll(orm.em.fork());
    expect(rows.map((row) => [row.title, row.status]).sort()).toEqual([
      ['fine', 'backlog'],
      ['parked', 'backlog'],
    ]);
  });

  it.each([
    ['a field', { description: 'rm -rf the world' }],
    ['the report', { report: 'Done.' }],
  ] as const)(
    'refuses an `ask` chat a change to %s of a card already WAITING in an armed intake',
    async (_what, change) => {
      await call('create_task', {
        type: 'task',
        project: 'GEN',
        title: 'waiting',
        status: 'todo',
        agentKind: 'claude',
      });
      await arm();

      const answer = await call(
        'update_task',
        { task: 'GEN-1', ...change },
        'ask-chat',
      );

      expect(answer.isError).toBe(true);
      expect(answer.text).toContain(
        'may not put a card in that intake or change existing cards on this board',
      );
      const [stored] = await taskDao.listAll(orm.em.fork());
      expect(stored).toMatchObject({ description: null, report: null });
    },
  );

  it('refuses an `ask` chat setting a card’s approval to `auto`, and allows the rest', async () => {
    const auto = await call(
      'create_task',
      { type: 'task', project: 'GEN', title: 'x', approval: 'auto' },
      'ask-chat',
    );
    const ask = await call(
      'create_task',
      { type: 'task', project: 'GEN', title: 'y', approval: 'ask' },
      'ask-chat',
    );

    expect(auto.isError).toBe(true);
    expect(auto.text).toContain("may not set a card's approval to `auto`");
    expect(ask.isError).toBe(false);
    const rows = await taskDao.listAll(orm.em.fork());
    expect(rows.map((row) => row.title)).toEqual(['y']);

    const raised = await call(
      'update_task',
      { task: 'GEN-1', approval: 'auto' },
      'ask-chat',
    );
    expect(raised.isError).toBe(true);
    expect(raised.text).toContain("may not set a card's approval to `auto`");
    const [stored] = await taskDao.listAll(orm.em.fork());
    expect(stored?.approval).toBe('ask');
  });

  it('refuses a review chat setting a card’s approval to `auto`, and allows `ask`', async () => {
    const auto = await call(
      'create_task',
      { type: 'task', project: 'GEN', title: 'x', approval: 'auto' },
      'review-chat',
    );
    const ask = await call(
      'create_task',
      { type: 'task', project: 'GEN', title: 'y', approval: 'ask' },
      'review-chat',
    );

    expect(auto.isError).toBe(true);
    expect(auto.text).toContain('runs in `autoReview` approval');
    expect(auto.text).toContain("may not set a card's approval to `auto`");
    expect(ask.isError).toBe(false);
    const rows = await taskDao.listAll(orm.em.fork());
    expect(rows.map((row) => row.title)).toEqual(['y']);

    const raised = await call(
      'update_task',
      { task: 'GEN-1', approval: 'auto' },
      'review-chat',
    );
    expect(raised.isError).toBe(true);
    expect(raised.text).toContain("may not set a card's approval to `auto`");
    const [stored] = await taskDao.listAll(orm.em.fork());
    expect(stored?.approval).toBe('ask');
  });

  it.each([
    ['agentKind', { agentKind: 'cursor-agent' }],
    ['approval', { approval: null }],
    ['teamSlug', { teamSlug: 'dev-team' }],
    ['folder', { folder: null }],
  ] as const)(
    'refuses an `ask` chat a change to an existing card’s run configuration (%s)',
    async (_field, change) => {
      await call('create_task', {
        type: 'task',
        project: 'GEN',
        title: 'x',
        agentKind: 'claude',
        approval: 'ask',
      });

      const answer = await call(
        'update_task',
        { task: 'GEN-1', ...change },
        'ask-chat',
      );

      expect(answer.isError).toBe(true);
      expect(answer.text).toContain(
        "may not change an existing card's run configuration",
      );
      const [stored] = await taskDao.listAll(orm.em.fork());
      expect(stored).toMatchObject({
        agentKind: 'claude',
        approval: 'ask',
        teamSlug: null,
      });
    },
  );

  it('lets an `ask` chat file a card that inherits an `auto` project’s approval — the user’s own policy', async () => {
    const row = await projectDao.getById(project.id, em);
    row!.agentKind = 'claude';
    row!.approval = 'auto';
    await em.flush();

    const answer = await call(
      'create_task',
      { type: 'task', project: 'GEN', title: 'x' },
      'ask-chat',
    );

    expect(answer.isError).toBe(false);
  });

  it.each([
    ['a disarmed project', true, 'ask-chat', false, false],
    ['an armed project paused by its breaker', false, 'ask-chat', true, true],
    ['a team run', true, 'team-run', true, false],
    ['an unknown run', false, 'no-such-run', true, false],
  ] as const)(
    'into the intake from %s: allowed=%s',
    async (_case, allowed, runId, armed, breaker) => {
      await runDao.create({
        id: 'team-run',
        teamId: 'dev-team',
        status: 'running',
        agentKind: 'claude',
      });
      if (armed) {
        await arm();
      }
      if (breaker) {
        const row = await projectDao.getById(project.id, em);
        row!.autopilotFailureStreak = PROJECT_FAILURE_BREAKER_THRESHOLD;
        await em.flush();
      }

      const answer = await call(
        'create_task',
        {
          type: 'task',
          project: 'GEN',
          title: 'x',
          status: 'todo',
          agentKind: 'claude',
        },
        runId,
      );

      expect(answer.isError).toBe(!allowed);
      expect(
        (await taskDao.listAll(orm.em.fork() as EntityManager)).length,
      ).toBe(allowed ? 1 : 0);
      if (runId === 'no-such-run') {
        expect(answer.text).toContain('is not running in `auto` approval');
      }
    },
  );

  it('files a card with no column named in `todo` where `backlog` itself is the armed intake, and refuses an `ask` chat the intake', async () => {
    await arm('backlog');
    const file = (args: object) =>
      call(
        'create_task',
        { type: 'task', project: 'GEN', title: 'x', ...args },
        'ask-chat',
      );

    const refused = await file({ status: 'backlog' });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('File new cards in `todo`');
    expect((await file({})).isError).toBe(false);

    expect(
      (await taskDao.listAll(orm.em.fork())).map(({ status }) => status),
    ).toEqual(['todo']);
  });

  it('refuses a bad enum by naming the values it allows, and writes nothing', async () => {
    const answer = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'x',
      priority: 'critical',
    });

    expect(answer.isError).toBe(true);
    expect(answer.text).toMatch(/^INVALID_ARGS: 'priority':/);
    expect(answer.text).toContain('urgent');
    expect(await taskDao.listAll(orm.em.fork() as EntityManager)).toEqual([]);
  });

  it('names the projects when the one asked for does not exist', async () => {
    const answer = await call('create_task', {
      type: 'task',
      project: 'NOPE',
      title: 'x',
    });

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('UNKNOWN_PROJECT');
    expect(answer.text).toContain(`GEN (Geniro) (id ${project.id})`);
  });

  it('refuses a team the library does not hold, naming the ones it does', async () => {
    const answer = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'x',
      teamSlug: 'ghost',
    });

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('dev-team');
  });

  it('changes any card by key — fields and column together', async () => {
    await call('create_task', { type: 'task', project: 'GEN', title: 'old' });

    const answer = await call('update_task', {
      task: 'gen-1',
      title: 'new',
      labels: ['crash'],
      priority: 'low',
      model: null,
      status: 'in_review',
    });

    expect(answer.isError).toBe(false);
    expect(answer.text).toMatch(
      /^Updated GEN-1: changed title, priority, labels, model; moved `backlog` → `in_review`\./,
    );
    const [stored] = await taskDao.listAll(orm.em.fork());
    expect(stored).toMatchObject({
      title: 'new',
      labels: '["crash"]',
      priority: 'low',
      status: 'in_review',
    });
  });

  it('refuses the run-owned fields and leaves the card alone', async () => {
    await call('create_task', { type: 'task', project: 'GEN', title: 'x' });

    const answer = await call('update_task', {
      task: 'GEN-1',
      title: 'y',
      runId: 'stolen',
    });

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain("'runId' cannot be set by a tool");
    const [stored] = await taskDao.listAll(orm.em.fork());
    expect(stored).toMatchObject({ title: 'x', runId: null });
  });

  it('changes nothing when the card moved since the agent read it', async () => {
    await call('create_task', { type: 'task', project: 'GEN', title: 'x' });

    const answer = await call('update_task', {
      task: 'GEN-1',
      title: 'y',
      status: 'done',
      fromStatus: 'todo',
    });

    expect(answer.isError).toBe(false);
    expect(answer.text).toContain('is in `backlog`, not `todo`');
    const [stored] = await taskDao.listAll(orm.em.fork());
    expect(stored).toMatchObject({ title: 'x', status: 'backlog' });
  });

  it('refuses a blank or oversized report and leaves the card’s report alone', async () => {
    const task = await working();

    for (const report of ['   ', 'x'.repeat(TASK_REPORT_MAX + 1)]) {
      const answer = await call('update_task', { report }, 'run-1');
      expect(answer.isError).toBe(true);
      expect(answer.text).toMatch(/^INVALID_ARGS: 'report'/);
      expect(answer.text).not.toContain('call update_task(');
    }
    expect((await fresh(task.id))?.report).toBeNull();
  });

  it('answers a refusal from the board’s own service with its code — and copies no screenshot first', async () => {
    const task = await working('run-1', 'auto');
    const scratch = mkdtempSync(join(tmpdir(), 'geniro-board-shots-'));
    const shot = join(scratch, 'panel.png');
    writeFileSync(shot, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    try {
      const answer = await call(
        'update_task',
        { folder: '/nope/not/a/folder', report: `Done ![p](${shot})` },
        'run-1',
      );

      expect(answer.isError).toBe(true);
      expect(answer.text).toMatch(/^[A-Z_]+: /);
      expect(answer.text).toContain('/nope/not/a/folder');
      expect((await tasks.get(task.id)).attachments).toEqual([]);
      expect((await fresh(task.id))?.report).toBeNull();
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('says what was saved when the move then loses its compare-and-set', async () => {
    await call('create_task', { type: 'task', project: 'GEN', title: 'x' });
    const moveStatus = tasks.moveStatus.bind(tasks);
    tasks.moveStatus = async () => {
      throw new BadRequestException(
        'TASK_STATUS_CONFLICT',
        'it moved meanwhile',
      );
    };
    try {
      const answer = await call('update_task', {
        task: 'GEN-1',
        title: 'y',
        status: 'done',
      });

      expect(answer.isError).toBe(false);
      expect(answer.text).toBe(
        'Saved title, but did not move GEN-1: it moved meanwhile.',
      );
      const [stored] = await taskDao.listAll(orm.em.fork());
      expect(stored).toMatchObject({ title: 'y', status: 'backlog' });
    } finally {
      tasks.moveStatus = moveStatus;
    }
  });

  it('refuses a key two projects share, changing neither card', async () => {
    const twin = await projectDao.create({
      name: 'Twin',
      folder: '/tmp/geniro-task-board-tool-spec-twin',
      taskKey: 'GEN',
    });
    await call('create_task', {
      type: 'task',
      project: project.id,
      title: 'mine',
    });
    await call('create_task', {
      type: 'task',
      project: twin.id,
      title: 'theirs',
    });

    const answer = await call('update_task', { task: 'GEN-1', title: 'z' });

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('names a card in 2 projects');
    const titles = (await taskDao.listAll(orm.em.fork() as EntityManager))
      .map((row) => row.title)
      .sort();
    expect(titles).toEqual(['mine', 'theirs']);
  });

  it('finds a card whose project key starts with a digit', async () => {
    const digits = await projectDao.create({
      name: '2048 Game',
      folder: '/tmp/geniro-task-board-tool-spec-2g',
      taskKey: '2G',
    });
    await call('create_task', {
      type: 'task',
      project: digits.id,
      title: 'tile',
    });

    const answer = await call('get_task', { task: '2g-1' });

    expect(answer.isError).toBe(false);
    expect(jsonOf(answer.text)).toMatchObject({ key: '2G-1', title: 'tile' });
  });

  it('leads an update_task refusal about the call’s shape with the neutral usage line', async () => {
    await call('create_task', { type: 'task', project: 'GEN', title: 'x' });

    const unknown = await call('update_task', { task: 'GEN-1', colour: 'red' });
    expect(unknown.text.split('\n')[0]).toBe(UPDATE_USAGE);
    expect(unknown.text.split('\n')[1]).toMatch(/^unknown argument 'colour'/);

    const noCard = await call('update_task', { title: 'y' });
    expect(noCard.text.split('\n')[0]).toBe(UPDATE_USAGE);

    const badTask = await call('update_task', { task: 5, title: 'y' });
    expect(badTask.text.split('\n')[0]).toBe(UPDATE_USAGE);
  });

  it.each<[string, Record<string, unknown>]>([
    ['key', { key: 'gen-1' }],
    ['task_id', { task_id: 'GEN-1' }],
    ['id', { id: 'GEN-1' }],
    ['taskId', { taskId: 'GEN-1' }],
  ])('reads a card named by its %s as its task', async (_name, ref) => {
    await call('create_task', { type: 'task', project: 'GEN', title: 'x' });

    const answer = await call('get_task', ref);

    expect(answer.isError).toBe(false);
    expect(jsonOf(answer.text)).toMatchObject({ key: 'GEN-1', title: 'x' });
  });

  it.each<[string, Record<string, unknown>]>([
    ['task_id', { task_id: 'GEN-1' }],
    ['id', { id: 'GEN-1' }],
    ['taskId', { taskId: 'GEN-1' }],
  ])('changes a card named by its %s', async (_name, ref) => {
    await call('create_task', { type: 'task', project: 'GEN', title: 'old' });

    const answer = await call('update_task', { ...ref, title: 'new' });

    expect(answer.isError).toBe(false);
    expect(answer.text).toMatch(/^Updated GEN-1: changed title/);
    const [stored] = await taskDao.listAll(orm.em.fork());
    expect(stored).toMatchObject({ title: 'new' });
  });

  it('refuses a card named under two names that disagree, changing neither', async () => {
    await call('create_task', { type: 'task', project: 'GEN', title: 'x' });

    const answer = await call('update_task', {
      task: 'GEN-1',
      key: 'GEN-2',
      title: 'y',
    });

    expect(answer.isError).toBe(true);
    expect(answer.text.split('\n')[0]).toBe(UPDATE_USAGE);
    expect(answer.text.split('\n')[1]).toBe(
      'send task once — task and key name the same argument and disagree',
    );
    const [stored] = await taskDao.listAll(orm.em.fork());
    expect(stored).toMatchObject({ title: 'x' });
  });

  it('reads the card its run works when no card is named', async () => {
    await working();

    const answer = await call('get_task', {}, 'run-1');

    expect(answer.text).toContain(
      'it is the card this conversation is working',
    );
    expect(jsonOf(answer.text)).toMatchObject({
      key: 'GEN-1',
      title: 'ship it',
      status: 'in_progress',
      workedByThisConversation: true,
    });
  });

  it('asks a conversation that works no card to name one', async () => {
    const answer = await call('get_task', {});

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain("pass 'task'");
  });

  it('writes its own card’s report and moves it, in that order', async () => {
    const task = await working();

    const answer = await call(
      'update_task',
      { report: '## Done\n\nShipped it.', status: 'in_review' },
      'run-1',
    );

    expect(answer.isError).toBe(false);
    const stored = await fresh(task.id);
    expect(stored?.status).toBe('in_review');
    expect(stored?.report).toBe('## Done\n\nShipped it.');
    expect(stored?.reportedAt).toBeInstanceOf(Date);
    // The card lands in its new column already carrying the report.
    expect(changes.slice(-2).map((event) => event.status)).toEqual([
      'in_progress',
      'in_review',
    ]);
  });

  it.each([
    ['backlog', 'a disarmed board', null],
    ['todo', 'a disarmed board', null],
    ['backlog', 'a board armed on `todo`', 'todo'],
    ['todo', 'a board armed on `backlog`', 'backlog'],
  ] as const)(
    'puts its own card back in `%s` on %s, with its report',
    async (status, _board, armedOn) => {
      const task = await working('run-1', 'ask');
      if (armedOn !== null) {
        await arm(armedOn);
      }

      const answer = await call(
        'update_task',
        { report: 'Put off until the API lands.', status },
        'run-1',
      );

      expect(answer.isError).toBe(false);
      expect(answer.text).toContain(`moved \`in_progress\` → \`${status}\``);
      expect(answer.text).not.toContain('AUTOPILOT:');
      expect(await fresh(task.id)).toMatchObject({
        status,
        report: 'Put off until the API lands.',
        runId: 'run-1',
        stoppedAt: null,
      });
    },
  );

  it.each([
    ['backlog', 'todo', {}],
    ['todo', 'backlog', {}],
    ['todo', 'backlog', { task: 'GEN-1' }],
  ] as const)(
    'refuses its own card the `%s` an armed autopilot starts from, names `%s` instead, and saves nothing',
    async (intake, quiet, named) => {
      const task = await working('run-1', 'auto');
      await arm(intake);

      const answer = await call(
        'update_task',
        { ...named, title: 'renamed', report: 'Later.', status: intake },
        'run-1',
      );

      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('autopilot is ARMED');
      expect(answer.text).toContain('would start this card again');
      expect(answer.text).toContain(`Move it to \`${quiet}\` instead`);
      expect(await fresh(task.id)).toMatchObject({
        status: 'in_progress',
        title: 'ship it',
        report: null,
      });
    },
  );

  it.each([
    ['its failure breaker', { autopilotFailureStreak: 99 }],
    [
      'a usage limit',
      { autopilotLimitUntil: new Date(Date.now() + 3_600_000) },
    ],
  ])(
    'refuses its own card the armed intake while %s only pauses the autopilot',
    async (_case, pause) => {
      const task = await working('run-1', 'auto');
      await arm('backlog');
      Object.assign((await projectDao.getById(project.id, em))!, pause);
      await em.flush();

      const answer = await call('update_task', { status: 'backlog' }, 'run-1');

      expect(answer.isError).toBe(true);
      expect((await fresh(task.id))?.status).toBe('in_progress');
    },
  );

  it('still finishes its own card in `in_review` when that is the armed intake — a finished card is left alone there', async () => {
    const task = await working('run-1', 'auto');
    await arm('in_review');

    const answer = await call('update_task', { status: 'in_review' }, 'run-1');

    expect(answer.isError).toBe(false);
    expect((await fresh(task.id))?.status).toBe('in_review');
  });

  it('lets a run in `ask` finish its OWN card while that card sits in an armed intake', async () => {
    const task = await working('run-1', 'ask');
    await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });
    await arm();

    const report = await call('update_task', { report: 'Done.' }, 'run-1');
    const edit = await call('update_task', { title: 'renamed' }, 'run-1');

    expect(report.isError).toBe(false);
    expect((await fresh(task.id))?.report).toBe('Done.');
    expect(edit.isError).toBe(true);
    expect((await fresh(task.id))?.title).toBe('ship it');
  });

  it('refuses a run in `ask` moving its OWN card into an armed intake, even a finishing column', async () => {
    const task = await working('run-1', 'ask');
    const row = await projectDao.getById(project.id, em);
    row!.autopilotEnabled = true;
    row!.autopilotIntakeStatus = 'in_review';
    await em.flush();

    const answer = await call(
      'update_task',
      { report: 'Done.', status: 'in_review' },
      'run-1',
    );

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain(
      'may not put a card in that intake or change existing cards on this board',
    );
    expect((await fresh(task.id))?.status).toBe('in_progress');
  });

  it('refuses an `ask` chat any change to a WORKING card on an armed board — an interrupted run sends it back to the intake', async () => {
    const task = await working();
    await arm();

    const answer = await call(
      'update_task',
      { task: 'GEN-1', description: 'agent-written brief' },
      'ask-chat',
    );

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain(
      'returns there by itself if its run is interrupted',
    );
    expect((await fresh(task.id))?.description).toBeNull();
  });

  it('lets a run in `ask` finish its OWN card on an armed board — report and a column that is not the intake', async () => {
    const task = await working('run-1', 'ask');
    await arm();

    const answer = await call(
      'update_task',
      { report: 'Done.', status: 'in_review' },
      'run-1',
    );

    expect(answer.isError).toBe(false);
    expect(await fresh(task.id)).toMatchObject({
      status: 'in_review',
      report: 'Done.',
    });
  });

  it('copies referenced screenshots onto the card and points the report at the copies', async () => {
    const task = await working();
    const scratch = mkdtempSync(join(tmpdir(), 'geniro-board-shots-'));
    const shot = join(scratch, 'panel.png');
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    writeFileSync(shot, bytes);
    try {
      const report = `Done.\n\n![the panel](${shot})\n![gone](/nope/missing.png)`;

      const answer = await call('update_task', { report }, 'run-1');

      expect(answer.text).toContain('1 image copied onto the card.');
      expect(answer.text).toContain(
        'Not copied: /nope/missing.png is outside the folders a card may draw files from.',
      );
      expect(answer.text).toContain(`copied only from: /tmp, ${tmpdir()}`);
      const files = (await tasks.get(task.id)).attachments;
      expect(files.map((file) => file.name)).toEqual(['panel.png']);
      const copy = files[0]!.path;
      expect(copy.startsWith(join(ATTACHMENTS_ROOT, task.id))).toBe(true);
      expect(readFileSync(copy)).toEqual(bytes);
      const stored = (await fresh(task.id))?.report ?? '';
      expect(stored).toContain(`![the panel](${copy})`);
      expect(stored).not.toContain(shot);
      expect(stored).toContain('![gone](/nope/missing.png)');

      // Every report replaces the last, so the same screenshot sent again must
      // not be listed on the card twice.
      await call('update_task', { report }, 'run-1');
      expect((await tasks.get(task.id)).attachments).toHaveLength(1);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('create_task writes a label that differs from a board label only in case or plural as that label, and says so', async () => {
    await tasks.create({
      projectId: project.id,
      title: 'old',
      labels: ['Crawler'],
    });

    const answer = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'New one',
      labels: ['crawlers', 'perf'],
    });

    expect(answer.isError).toBe(false);
    expect(answer.text).toContain(
      'Used the board\'s existing label "Crawler" for "crawlers".',
    );
    const created = jsonOf(answer.text) as { id: string };
    expect((await tasks.get(created.id)).labels).toEqual(['Crawler', 'perf']);
  });

  it('create_task attaches a picture pasted into the conversation, named pasted:1, from the run’s own attachments, shown as pasted-image', async () => {
    pastedFolder = mkdtempSync(join(tmpdir(), 'geniro-pasted-'));
    writeFileSync(join(pastedFolder, 'older.png'), Buffer.from([1]));
    writeFileSync(join(pastedFolder, 'newest.png'), Buffer.from([2, 2]));
    pastedIds = ['newest.png', 'older.png'];
    try {
      const answer = await call('create_task', {
        type: 'task',
        project: 'GEN',
        title: 'Fix the header',
        files: ['pasted:1'],
      });

      expect(answer.isError).toBe(false);
      const created = jsonOf(answer.text) as { id: string };
      const files = (await tasks.get(created.id)).attachments;
      expect(files.map((file) => file.name)).toEqual(['pasted-image.png']);
    } finally {
      rmSync(pastedFolder, { recursive: true, force: true });
      pastedFolder = null;
      pastedIds = [];
    }
  });

  it('create_task numbers several pasted pictures in the order the call names them', async () => {
    pastedFolder = mkdtempSync(join(tmpdir(), 'geniro-pasted-'));
    writeFileSync(join(pastedFolder, 'older.jpeg'), Buffer.from([1]));
    writeFileSync(join(pastedFolder, 'newest.png'), Buffer.from([2, 2]));
    pastedIds = ['newest.png', 'older.jpeg'];
    try {
      const answer = await call('create_task', {
        type: 'task',
        project: 'GEN',
        title: 'Two shots',
        files: ['pasted:2', 'pasted:1'],
      });

      expect(answer.isError).toBe(false);
      const created = jsonOf(answer.text) as { id: string };
      const files = (await tasks.get(created.id)).attachments;
      expect(files.map((file) => file.name)).toEqual([
        'pasted-image-1.jpeg',
        'pasted-image-2.png',
      ]);
    } finally {
      rmSync(pastedFolder, { recursive: true, force: true });
      pastedFolder = null;
      pastedIds = [];
    }
  });

  it('create_task COPIES the files it is given onto the new card, and get_task lists each with its size', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'geniro-board-files-'));
    const shots = ['a.png', 'b.png', 'c.png'].map((name) => {
      const path = join(scratch, name);
      writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      return path;
    });
    const spec = join(scratch, 'spec.md');
    writeFileSync(spec, '# Spec\n' + 'x'.repeat(100_000));
    try {
      const answer = await call('create_task', {
        type: 'task',
        project: 'GEN',
        title: 'Redesign',
        description: 'Read spec.md, attached.',
        files: [...shots, spec],
      });

      expect(answer.isError).toBe(false);
      expect(answer.text).toContain('4 files copied onto the card.');
      const created = jsonOf(answer.text) as { id: string };
      const files = (await tasks.get(created.id)).attachments;
      expect(files.map((file) => file.name)).toEqual([
        'a.png',
        'b.png',
        'c.png',
        'spec.md',
      ]);
      for (const file of files) {
        expect(file.path.startsWith(join(ATTACHMENTS_ROOT, created.id))).toBe(
          true,
        );
      }
      rmSync(scratch, { recursive: true, force: true });
      expect(readFileSync(files[3]!.path, 'utf8')).toHaveLength(100_007);

      const read = jsonOf((await call('get_task', { task: 'GEN-1' })).text) as {
        attachments: { name: string; path: string; bytes: number }[];
      };
      expect(read.attachments[3]).toEqual({
        name: 'spec.md',
        path: files[3]!.path,
        bytes: 100_007,
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('refuses a brief over the limit on either writer, saying to attach the long text as a Markdown file', async () => {
    const task = await working();
    const long = 'x'.repeat(TASK_DESCRIPTION_MAX + 1);
    const hint = `over the ${TASK_DESCRIPTION_MAX} a brief may hold — write the long text to a Markdown file, attach it through \`files\``;

    const created = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'Long',
      description: long,
    });
    const updated = await call('update_task', { description: long }, 'run-1');

    expect(created.isError).toBe(true);
    expect(created.text).toContain(hint);
    expect(updated.isError).toBe(true);
    expect(updated.text).toContain(hint);
    expect((await taskDao.listAll(orm.em.fork())).map((row) => row.id)).toEqual(
      [task.id],
    );
    expect((await fresh(task.id))?.description ?? null).not.toBe(long);
  });

  it('update_task ADDS files to the card it is working, and the same file sent twice is attached once', async () => {
    const task = await working();
    const scratch = mkdtempSync(join(tmpdir(), 'geniro-board-files-'));
    const notes = join(scratch, 'notes.md');
    writeFileSync(notes, 'notes');
    try {
      await call('update_task', { files: [notes] }, 'run-1');
      const answer = await call('update_task', { files: [notes] }, 'run-1');

      expect(answer.isError).toBe(false);
      expect(answer.text).toContain('changed files');
      expect((await tasks.get(task.id)).attachments).toHaveLength(1);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('refuses a file outside the allowed folders with the reason and the folders, attaching the rest', async () => {
    const task = await working();
    await em.nativeUpdate(
      Task,
      { id: task.id },
      { folder: '/srv/card-folder' },
    );
    const scratch = mkdtempSync(join(tmpdir(), 'geniro-board-files-'));
    const kept = join(scratch, 'kept.md');
    writeFileSync(kept, 'kept');
    try {
      const answer = await call(
        'update_task',
        { files: ['/etc/hosts', kept] },
        'run-1',
      );

      expect(answer.isError).toBe(false);
      expect(answer.text).toContain(
        'Not copied: /etc/hosts is outside the folders a card may draw files from.',
      );
      expect(answer.text).toContain(
        `A card's files are copied only from: /tmp, `,
      );
      expect(answer.text).toContain(project.folder);
      expect(answer.text).toContain('/srv/card-folder');
      expect(
        (await tasks.get(task.id)).attachments.map((file) => file.name),
      ).toEqual(['kept.md']);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  describe('with the temp folders out of the way', () => {
    let projectDir: string;
    let cardDir: string;
    let outside: string;

    beforeEach(async () => {
      tempRoots.on = false;
      projectDir = mkdtempSync(join(tmpdir(), 'geniro-board-project-'));
      cardDir = mkdtempSync(join(tmpdir(), 'geniro-board-card-'));
      outside = mkdtempSync(join(tmpdir(), 'geniro-board-outside-'));
      await em.nativeUpdate(
        Project,
        { id: project.id },
        { folder: projectDir },
      );
    });

    afterEach(() => {
      tempRoots.on = true;
      for (const dir of [projectDir, cardDir, outside]) {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    const shotIn = (dir: string, name: string): string => {
      const path = join(dir, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      return path;
    };

    it('copies a report image from the project’s .geniro/ folder and a file from the card’s folder, refusing one beside them', async () => {
      const task = await working();
      await em.nativeUpdate(Task, { id: task.id }, { folder: cardDir });
      const planned = shotIn(projectDir, '.geniro/planning/redesign/shot.png');
      const brief = shotIn(cardDir, 'brief.md');
      const stray = shotIn(outside, 'stray.png');

      const answer = await call(
        'update_task',
        {
          files: [brief],
          report: `Done.\n\n![planned](${planned})\n![stray](${stray})`,
        },
        'run-1',
      );

      expect(answer.text).toContain(`Not copied: ${stray} is outside`);
      const files = (await tasks.get(task.id)).attachments;
      expect(files.map((file) => file.name)).toEqual(['brief.md', 'shot.png']);
      const report = (await fresh(task.id))?.report ?? '';
      expect(report).toContain(files[1]!.path);
      expect(report).toContain(`![stray](${stray})`);
    });

    it('judges files by the folders the card had BEFORE the call — a folder sent beside them widens nothing, and the refusal says so', async () => {
      const task = await working('run-1', 'auto');
      const secret = shotIn(outside, 'id_rsa.png');
      const elsewhere = shotIn(cardDir, 'elsewhere.png');

      const answer = await call(
        'update_task',
        { folder: outside, files: [secret, elsewhere] },
        'run-1',
      );

      expect(answer.text).toContain(
        `Not copied: ${secret} is outside the folders a card may draw files from — the card's own folder counts ` +
          `as it was before this call, so ${outside}, set in this same call, applies from the next one: attach the file again with update_task`,
      );
      expect(answer.text).toContain(
        `${elsewhere} is outside the folders a card may draw files from.`,
      );
      expect((await tasks.get(task.id)).attachments).toEqual([]);

      const again = await call(
        'update_task',
        { files: [realpathSync(secret)] },
        'run-1',
      );

      expect(again.text).toContain('1 file copied onto the card.');
      expect(
        (await tasks.get(task.id)).attachments.map((file) => file.name),
      ).toEqual(['id_rsa.png']);
    });

    it('create_task keeps the card when a file is refused, naming the reason', async () => {
      const kept = shotIn(projectDir, 'docs/kept.md');
      const stray = shotIn(outside, 'stray.md');

      const answer = await call('create_task', {
        type: 'task',
        project: 'GEN',
        title: 'With files',
        folder: outside,
        files: [kept, stray],
      });

      expect(answer.isError).toBe(false);
      expect(answer.text).toContain('1 file copied onto the card.');
      expect(answer.text).toContain(
        `Not copied: ${stray} is outside the folders a card may draw files from — the card's own folder counts ` +
          `as it was before this call, so ${outside}, set in this same call, applies from the next one: attach the file again with update_task`,
      );
      const created = jsonOf(answer.text) as { id: string };
      expect(
        (await tasks.get(created.id)).attachments.map((file) => file.name),
      ).toEqual(['kept.md']);
    });
  });

  it('attaches two different files that share a name and size, keeping each one’s own bytes', async () => {
    const task = await working();
    const one = mkdtempSync(join(tmpdir(), 'geniro-board-one-'));
    const two = mkdtempSync(join(tmpdir(), 'geniro-board-two-'));
    writeFileSync(join(one, 'README.md'), 'first');
    writeFileSync(join(two, 'README.md'), 'other');
    try {
      await call(
        'update_task',
        { files: [join(one, 'README.md'), join(two, 'README.md')] },
        'run-1',
      );

      const files = (await tasks.get(task.id)).attachments;
      expect(files.map((file) => readFileSync(file.path, 'utf8'))).toEqual([
        'first',
        'other',
      ]);
    } finally {
      rmSync(one, { recursive: true, force: true });
      rmSync(two, { recursive: true, force: true });
    }
  });

  it('refuses a report image a FULL card cannot take before copying it, so nothing is left on disk', async () => {
    const task = await working();
    const full = Array.from({ length: TASK_FILES_MAX }, (_, i) => ({
      id: `f${i}`,
      name: `${i}.txt`,
      path: `/u/${i}.txt`,
      bytes: 1,
    }));
    await em.nativeUpdate(
      Task,
      { id: task.id },
      { attachments: JSON.stringify(full) },
    );
    const scratch = mkdtempSync(join(tmpdir(), 'geniro-board-shots-'));
    const shot = join(scratch, 'panel.png');
    writeFileSync(shot, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    try {
      const answer = await call(
        'update_task',
        { report: `Done ![p](${shot})` },
        'run-1',
      );

      expect(answer.text).toContain(
        `Not copied: ${shot} — the card already carries ${TASK_FILES_MAX} files, the most one card may.`,
      );
      expect(answer.text).toContain('The report still points at those paths');
      expect(existsSync(join(ATTACHMENTS_ROOT, task.id))).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('names the report images past the per-report limit instead of dropping them silently', async () => {
    const task = await working();
    const scratch = mkdtempSync(join(tmpdir(), 'geniro-board-shots-'));
    const shots = Array.from({ length: MAX_REPORT_IMAGES + 1 }, (_, i) => {
      const path = join(scratch, `${i}.png`);
      writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47, i]));
      return path;
    });
    try {
      const answer = await call(
        'update_task',
        { report: shots.map((path) => `![s](${path})`).join('\n') },
        'run-1',
      );

      expect(answer.text).toContain(
        `${MAX_REPORT_IMAGES} images copied onto the card.`,
      );
      expect(answer.text).toContain(
        `${shots.at(-1)} — past the ${MAX_REPORT_IMAGES} images one report may copy onto the card`,
      );
      expect((await tasks.get(task.id)).attachments).toHaveLength(
        MAX_REPORT_IMAGES,
      );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('keeps a report that already names the CARD’s own copy as it is, attaching nothing again', async () => {
    const task = await working();
    const scratch = mkdtempSync(join(tmpdir(), 'geniro-board-shots-'));
    const shot = join(scratch, 'panel.png');
    writeFileSync(shot, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    try {
      await call(
        'update_task',
        { report: `Done.\n\n![panel](${shot})` },
        'run-1',
      );
      const firstReport = (await fresh(task.id))?.report ?? '';
      const copy = (await tasks.get(task.id)).attachments[0]!.path;

      await call('update_task', { report: firstReport }, 'run-1');

      const files = (await tasks.get(task.id)).attachments;
      expect(files.map((file) => file.path)).toEqual([copy]);
      expect((await fresh(task.id))?.report).toBe(firstReport);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('does not treat a card restarted on another run as the old run’s own', async () => {
    const task = await working('run-old');
    await tasks.update(task.id, { runId: 'run-new' });

    const answer = await call('update_task', { status: 'done' }, 'run-old');

    expect(answer.isError).toBe(true);
    expect((await fresh(task.id))?.status).toBe('in_progress');
  });

  it('finds cards by column, label and words', async () => {
    await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'Fix the parser',
      labels: ['crash'],
    });
    await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'Write docs',
      status: 'todo',
    });
    await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'Parser docs',
      labels: ['Crash'],
    });

    const byLabel = await call('list_tasks', {
      label: 'CRASH',
      query: 'parser',
    });
    const byStatus = await call('list_tasks', {
      project: 'GEN',
      status: ['todo'],
    });

    expect(
      (jsonOf(byLabel.text) as { key: string }[]).map((row) => row.key),
    ).toEqual(['GEN-1', 'GEN-3']);
    expect(
      (jsonOf(byStatus.text) as { title: string }[]).map((row) => row.title),
    ).toEqual(['Write docs']);
  });

  it('reads one project with its instruction blocks, their revision and the size limit when asked for it', async () => {
    const row = await projectDao.getById(project.id, em);
    row!.description = 'The desktop app';
    row!.instructionBlocks = JSON.stringify([
      { id: 'repo', title: 'Repo', text: 'Use pnpm.' },
      { id: 'stand', title: 'Stand', text: 'Boot it.' },
    ]);
    row!.instructionsRevision = 7;
    await em.flush();

    const answer = await call('list_projects', { project: 'gen' });

    expect(answer.isError).toBe(false);
    expect(answer.text).toMatch(
      /^Project GEN \(Geniro\), at instructions revision 7\./,
    );
    expect(jsonOf(answer.text)).toMatchObject({
      id: project.id,
      key: 'GEN',
      description: 'The desktop app',
      instructionBlocks: [
        { id: 'repo', title: 'Repo', text: 'Use pnpm.' },
        { id: 'stand', title: 'Stand', text: 'Boot it.' },
      ],
      instructionsRevision: 7,
      instructionsChars: 'Use pnpm.\n\nBoot it.'.length,
      instructionsMaxChars: PROJECT_INSTRUCTIONS_MAX,
    });
    expect(await call('list_projects', { project: 'nope' })).toMatchObject({
      isError: true,
    });
  });

  it('says a project saved with Done as its intake starts nothing, and lets an `ask` chat file there', async () => {
    await arm('done');

    expect((await call('list_projects', {})).text).toContain(
      'GEN (Geniro) (starts nothing until a person picks an intake column other than `done`)',
    );
    const filed = await call(
      'create_task',
      { type: 'task', project: 'GEN', title: 'already closed', status: 'done' },
      'ask-chat',
    );
    expect(filed.isError).toBeFalsy();
    expect(filed.text).not.toContain('AUTOPILOT');
  });

  it('lists the projects with their armed autopilot and card counts', async () => {
    await arm();
    await call('create_task', { type: 'task', project: 'GEN', title: 'x' });

    const answer = await call('list_projects', {});

    expect(answer.text).toContain(
      'Autopilot ARMED on: GEN (Geniro) (starts an agent on cards in `todo`)',
    );
    expect(jsonOf(answer.text)).toEqual([
      expect.objectContaining({
        key: 'GEN',
        autopilot: expect.objectContaining({
          armed: true,
          intakeColumn: 'todo',
        }),
        cards: expect.objectContaining({ backlog: 1, todo: 0 }),
      }),
    ]);
  });

  it('adds the sidebar groups and the global label instructions only when asked, and refuses an unknown extra', async () => {
    await new RunGroupDao(em).create({ name: 'Boards', position: 0 });
    await new LabelInstructionDao(em).create({
      projectId: null,
      label: 'urgent',
      instructions: 'drop everything',
    });

    const plain = await call('list_projects', {});
    const extra = await call('list_projects', {
      include: ['groups', 'label_instructions'],
    });

    expect(plain.text).not.toContain('The sidebar groups');
    expect(extra.text).toContain('The sidebar groups');
    expect(extra.text).toContain('Boards');
    expect(extra.text).toContain('drop everything');
    expect(await call('list_projects', { include: ['nope'] })).toMatchObject({
      isError: true,
    });
  });

  it('shows a project’s configDir as its token, never the path', async () => {
    const answer = await call('list_projects', {});

    expect(answer.text).not.toContain('/tmp/profiles/work');
    expect(jsonOf(answer.text)).toEqual([
      expect.objectContaining({
        runConfiguration: expect.objectContaining({
          configDir: configDirToken('/tmp/profiles/work'),
        }),
      }),
    ]);
  });

  describe('types and epics', () => {
    const NOTE = {
      changed: 'The rounding lives in one place',
      follow: 'Read totals from the new service',
      left_plan: 'Nothing',
    };
    const anEpic = () =>
      tasks.create({ projectId: project.id, type: 'epic', title: 'Checkout' });
    const childOf = async (epicId: string, runId: string | null = null) => {
      const child = await tasks.create({
        projectId: project.id,
        parentId: epicId,
        title: 'Pay in place',
      });
      await tasks.moveStatus(child.id, { from: 'backlog', to: 'in_progress' });
      if (runId !== null) {
        await runDao.create({
          id: runId,
          teamId: null,
          status: 'running',
          agentKind: 'claude',
          taskId: child.id,
          approval: 'ask',
          projectId: project.id,
        });
        await tasks.update(child.id, { runId });
      }
      return child;
    };

    it('refuses to finish a task of an epic with no note for the next ones, and moves nothing', async () => {
      const child = await childOf((await anEpic()).id, 'worker');

      for (const status of ['in_review', 'done']) {
        const answer = await call('update_task', { status }, 'worker');
        expect(answer.isError).toBe(true);
        expect(answer.text).toMatch(/^HANDOFF_REQUIRED/);
      }

      expect((await fresh(child.id))?.status).toBe('in_progress');
    });

    it('saves the note and the move together, and never one without the other', async () => {
      const child = await childOf((await anEpic()).id, 'worker');

      const late = await call(
        'update_task',
        { status: 'in_review', fromStatus: 'todo', handoff: NOTE },
        'worker',
      );
      expect(late.text).toMatch(/^Nothing changed/);
      expect((await tasks.get(child.id)).handoff).toBeNull();

      const moved = await call(
        'update_task',
        { status: 'in_review', handoff: NOTE },
        'worker',
      );
      expect(moved.isError).toBe(false);
      expect(await tasks.get(child.id)).toMatchObject({
        status: 'in_review',
        handoff: {
          changed: NOTE.changed,
          follow: NOTE.follow,
          leftPlan: NOTE.left_plan,
        },
      });
      expect(
        (await call('update_task', { status: 'done' }, 'worker')).isError,
      ).toBe(false);
    });

    it('takes at the first try the call its agent is shown', async () => {
      const child = await childOf((await anEpic()).id, 'worker');
      const shown = EPIC_TASK_FINISH_EXAMPLE.slice('update_task('.length, -1);

      const answer = await call(
        'update_task',
        JSON.parse(shown) as Record<string, unknown>,
        'worker',
      );

      expect(answer.isError).toBe(false);
      expect((await tasks.get(child.id)).status).toBe('in_review');
      const { inputSchema } = BOARD_TOOLS.find(
        ({ name }) => name === 'update_task',
      )!;
      expect(inputSchema).toHaveProperty(
        'properties.handoff.description',
        expect.stringContaining(EPIC_TASK_FINISH_EXAMPLE),
      );
    });

    it('asks no note of a task outside an epic', async () => {
      await working('run-1', 'ask');
      expect(
        (await call('update_task', { status: 'in_review' }, 'run-1')).isError,
      ).toBe(false);
    });

    describe('a card put into an epic by an agent', () => {
      const loose = (over: object = {}) =>
        tasks.create({ projectId: project.id, title: 'Potions', ...over });
      const epicWorkedBy = async (agentKind: 'claude' | 'codex') =>
        tasks.create({
          projectId: project.id,
          type: 'epic',
          title: 'Shop',
          agentKind,
        });

      it('is filed there by key, in a column nothing starts from', async () => {
        await arm();
        const epic = await anEpic();

        const answer = await call('create_task', {
          type: 'feature',
          project: 'GEN',
          title: 'Potions',
          epic: 'gen-1',
        });

        expect(answer.isError).toBe(false);
        expect(answer.text.split('\n')[0]).toContain('GEN-1 "Checkout"');
        expect(jsonOf(answer.text)).toMatchObject({
          status: 'backlog',
          epic: { id: epic.id },
        });
      });

      it('moves in, over and out with nothing else of it changed', async () => {
        const first = await anEpic();
        const second = await anEpic();
        const before = await loose();
        const card = await loose({ blockedBy: [before.id] });
        await tasks.update(card.id, { report: 'Half done', branch: 'b' });
        const rest = async () => {
          const wire = await tasks.get(card.id);
          return { ...wire, parent: null, step: null, updatedAt: null };
        };
        const was = await rest();

        for (const [epic, parentId] of [
          [first.id, first.id],
          ['GEN-2', second.id],
          [null, null],
        ]) {
          const answer = await call('update_task', { task: card.id, epic });
          expect(answer.isError).toBe(false);
          expect((await fresh(card.id))?.parentId).toBe(parentId);
        }

        expect(await rest()).toEqual(was);
      });

      it('is refused, with nothing of the call saved, where the epic cannot hold it', async () => {
        const other = await projectDao.create({
          name: 'Other',
          folder: '/tmp/geniro-task-board-tool-other',
          taskKey: 'OTH',
        });
        const card = await loose();
        const inner = await anEpic();
        const closed = await anEpic();
        await tasks.moveStatus(closed.id, { from: 'backlog', to: 'done' });
        const far = await tasks.create({
          projectId: other.id,
          type: 'epic',
          title: 'Far',
        });
        const open = await anEpic();

        for (const [task, epic, code] of [
          [card.id, closed.id, 'EPIC_INVALID'],
          [card.id, far.id, 'EPIC_INVALID'],
          [card.id, (await loose()).id, 'EPIC_INVALID'],
          [card.id, 'GEN-99', 'UNKNOWN_TASK'],
          [inner.id, open.id, 'EPIC_NO_PARENT'],
        ]) {
          const answer = await call('update_task', {
            task,
            epic,
            title: 'Renamed',
          });
          expect(answer.isError).toBe(true);
          expect(answer.text).toMatch(new RegExp(`^${code}`));
          expect(await fresh(task!)).toMatchObject({ parentId: null });
          expect((await fresh(task!))?.title).not.toBe('Renamed');
        }

        const made = await call('create_task', {
          type: 'task',
          project: 'GEN',
          title: 'Never filed',
          epic: closed.id,
        });
        expect(made.text).toMatch(/^EPIC_INVALID/);
        expect(
          (await taskDao.listBoard(project.id, orm.em.fork())).map(
            ({ title }) => title,
          ),
        ).not.toContain('Never filed');
      });

      it('stays where it was when an `ask` chat moves it on an armed board', async () => {
        const epic = await anEpic();
        const card = await loose();
        const move = () =>
          call('update_task', { task: card.id, epic: epic.id }, 'ask-chat');

        await arm();
        expect((await move()).isError).toBe(true);
        expect((await fresh(card.id))?.parentId).toBeNull();

        const row = await projectDao.getById(project.id, em);
        row!.autopilotEnabled = false;
        await em.flush();
        expect((await move()).isError).toBe(false);
      });

      it('is refused to an `ask` chat when the move changes who works it, in or out', async () => {
        const epic = await epicWorkedBy('codex');
        const card = await loose();
        const own = await loose({ agentKind: 'claude' });
        const inside = await loose({ parentId: epic.id });
        const move = (task: string, to: string | null, run = 'ask-chat') =>
          call('update_task', { task, epic: to }, run);

        expect((await move(card.id, epic.id)).isError).toBe(true);
        expect((await move(inside.id, null)).isError).toBe(true);
        expect((await fresh(card.id))?.parentId).toBeNull();
        expect((await fresh(inside.id))?.parentId).toBe(epic.id);

        expect((await move(own.id, epic.id)).isError).toBe(false);
        expect((await move(card.id, epic.id, 'chat')).isError).toBe(false);
        expect(
          (
            await call(
              'create_task',
              {
                type: 'task',
                project: 'GEN',
                title: 'New',
                epic: epic.id,
              },
              'ask-chat',
            )
          ).text,
        ).toContain('It runs on codex (from the initiative)');
      });

      it('owes its note once it is in, when the same call finishes it', async () => {
        const epic = await anEpic();
        const card = await loose();
        const finish = (to: string | null) =>
          call('update_task', { task: card.id, epic: to, status: 'in_review' });

        expect((await finish(epic.id)).text).toMatch(/^HANDOFF_REQUIRED/);
        expect(await fresh(card.id)).toMatchObject({
          parentId: null,
          status: 'backlog',
        });

        await tasks.update(card.id, { parentId: epic.id });
        expect((await finish(null)).isError).toBe(false);
      });

      it('leaves behind an epic whose check is due, and the answer says so', async () => {
        await arm();
        const epic = await anEpic();
        const finished = await loose({ parentId: epic.id });
        await tasks.moveStatus(finished.id, { from: 'backlog', to: 'done' });
        const last = await loose({ parentId: epic.id });
        const take = (task: string) =>
          call('update_task', { task, epic: null });

        expect((await take(last.id)).text).toContain(
          'AUTOPILOT starts an agent on that check',
        );
        expect((await take(finished.id)).text).not.toContain('AUTOPILOT');
      });
    });

    it('files no card without a type, and never lets an agent close an epic', async () => {
      const untyped = await call('create_task', { project: 'GEN', title: 'x' });
      expect(untyped.isError).toBe(true);
      expect(await taskDao.listBoard(project.id, orm.em.fork())).toEqual([]);

      const epic = await anEpic();
      const closed = await call('update_task', {
        task: epic.id,
        status: 'done',
      });
      expect(closed.text).toMatch(/^EPIC_USER_CLOSES/);
      expect((await fresh(epic.id))?.status).toBe('backlog');
    });

    it('drops a label that only repeats a type, and keeps one that carries instructions', async () => {
      await new LabelInstructionDao(em).create({
        projectId: null,
        label: 'research',
        instructions: 'Read first.',
      });
      const answer = await call('create_task', {
        type: 'feature',
        project: 'GEN',
        title: 'x',
        labels: ['bug', 'research', 'ui'],
      });
      const { id } = jsonOf(answer.text) as { id: string };
      expect(await tasks.get(id)).toMatchObject({
        type: 'feature',
        labels: ['research', 'ui'],
      });
    });

    it.each([
      ['improvement', 'Improvement'],
      ['FEATURES', 'Feature'],
    ])(
      'writes %s as the label "%s" the instructions are for, on a card nobody labelled so before',
      async (asked, label) => {
        await new LabelInstructionDao(em).create({
          projectId: project.id,
          label,
          instructions: 'Ask first.',
        });
        const answer = await call('create_task', {
          type: 'task',
          project: 'GEN',
          title: 'x',
          labels: [asked, 'ui'],
        });
        const { id } = jsonOf(answer.text) as { id: string };
        expect((await tasks.get(id)).labels).toEqual([label, 'ui']);

        await tasks.update(id, { labels: [asked] });
        await call('update_task', { task: id, labels: [asked, 'ui'] });
        expect((await tasks.get(id)).labels).toEqual([label, 'ui']);
      },
    );

    it('leaves out a type whose instructions belong to another project', async () => {
      const other = await projectDao.create({
        name: 'Other',
        folder: '/tmp/geniro-task-board-tool-elsewhere',
        taskKey: 'ELS',
      });
      await new LabelInstructionDao(em).create({
        projectId: other.id,
        label: 'Improvement',
        instructions: 'Ask first.',
      });
      const answer = await call('create_task', {
        type: 'task',
        project: 'GEN',
        title: 'x',
        labels: ['improvement', 'ui'],
      });
      const { id } = jsonOf(answer.text) as { id: string };
      expect((await tasks.get(id)).labels).toEqual(['ui']);
    });

    it('lists the board of the project the conversation belongs to, narrowed by type and by epic', async () => {
      const other = await projectDao.create({
        name: 'Other',
        folder: '/tmp/geniro-task-board-tool-other',
        taskKey: 'OTH',
      });
      await tasks.create({ projectId: other.id, title: 'far' });
      const epic = await anEpic();
      const child = await childOf(epic.id, 'worker');
      const titles = async (args: object, runId: string) =>
        (
          jsonOf((await call('list_tasks', { ...args }, runId)).text) as {
            title: string;
          }[]
        ).map(({ title }) => title);

      expect(await titles({}, 'worker')).toEqual(['Checkout', 'Pay in place']);
      expect(await titles({}, 'chat')).toContain('far');
      expect(await titles({ type: 'epic' }, 'worker')).toEqual(['Checkout']);
      expect(await titles({ epic: 'gen-1' }, 'chat')).toEqual([child.title]);
    });

    it('reads an epic with what plan_epic starts from', async () => {
      const epic = await anEpic();
      await childOf(epic.id);

      expect(
        jsonOf((await call('get_task', { task: epic.id })).text),
      ).toMatchObject({
        type: 'epic',
        base_revision: 2,
        tasks: [{ title: 'Pay in place', type: 'task' }],
      });
    });

    it('names a type’s instructions with the types, never among the labels', async () => {
      await new LabelInstructionDao(em).create({
        projectId: null,
        kind: 'type',
        label: 'bug',
        instructions: 'Write the failing test first.',
      });

      const { labels, types } = jsonOf(
        (await call('board_vocabulary', {})).text,
      ) as {
        labels: { label: string }[];
        types: { type: string; instructionsFor: string[] }[];
      };

      expect(labels.map(({ label }) => label)).toEqual(['implementation']);
      expect(
        types.flatMap(({ type, instructionsFor }) =>
          instructionsFor.length === 0 ? [] : [[type, instructionsFor]],
        ),
      ).toEqual([['bug', ['every project']]]);
    });
  });

  it('takes project on board_vocabulary, and says it does not narrow the answer', async () => {
    const plain = await call('board_vocabulary', {});
    const answer = await call('board_vocabulary', { project: 'GEN' });

    expect(answer.isError).toBe(false);
    expect(answer.text).toContain('`project` does not narrow this answer');
    expect(jsonOf(answer.text)).toEqual(jsonOf(plain.text));
  });

  it('lists the machine’s vocabulary, and a CLI’s models when asked', async () => {
    await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'x',
      labels: ['implementation', 'ui'],
    });

    const answer = await call('board_vocabulary', { agentKind: 'claude' });
    const forModel = await call('board_vocabulary', {
      agentKind: 'claude',
      model: 'opus',
    });

    expect(jsonOf(forModel.text)).toMatchObject({
      models: { effortsFor: 'opus', efforts: [{ id: 'max', label: 'Max' }] },
    });
    expect(jsonOf(answer.text)).toMatchObject({
      configDirs: ['/tmp/profiles/work'],
      labels: expect.arrayContaining([
        {
          label: 'implementation',
          cards: 1,
          projects: ['GEN'],
          instructionsFor: ['every project'],
        },
        { label: 'ui', cards: 1, projects: ['GEN'], instructionsFor: [] },
      ]),
      teams: [{ slug: 'dev-team', name: 'Dev Team', description: 'A team' }],
      savedAgents: [
        { id: 'helper', name: 'Helper', role: null, project: null },
      ],
      agents: [
        {
          agentKind: 'claude',
          name: 'Claude Code',
          version: '2.1.300',
          approvalModes: ['auto', 'ask', 'plan'],
        },
      ],
      models: {
        agentKind: 'claude',
        models: [{ id: 'opus', label: 'Opus' }],
        efforts: [{ id: 'high', label: 'High' }],
      },
    });
  });

  it('lists the profiles a card or a member can run on, and the models of one that has its own', async () => {
    profiles = [
      { agentKind: 'claude', configDir: '/profiles/lab', name: 'Lab' },
      { agentKind: 'claude', configDir: '/profiles/same', name: 'Same' },
      { agentKind: 'codex', configDir: '/profiles/other', name: 'Other' },
    ];

    const answer = jsonOf(
      (await call('board_vocabulary', { agentKind: 'claude' })).text,
    ) as { profiles: object[]; models: object };

    expect(answer).toMatchObject({
      profiles: [
        {
          agentKind: 'claude',
          configDir: configDirToken('/profiles/lab'),
          name: 'Lab',
        },
        { agentKind: 'claude', name: 'Same' },
        { agentKind: 'codex', name: 'Other' },
      ],
      models: {
        models: [{ id: 'opus', label: 'Opus' }],
        profiles: [
          { name: 'Lab', models: [{ id: 'astra', label: 'Astra' }] },
          { name: 'Same' },
        ],
      },
    });
    expect(JSON.stringify([answer.profiles, answer.models])).not.toContain(
      '/profiles/',
    );
    profiles = [];
  });

  it('deletes a card by key through the board’s own delete — chats released, card gone, change announced', async () => {
    const task = await working('run-1');
    await tasks.moveStatus(task.id, { from: 'in_progress', to: 'in_review' });
    await runDao.updateById('run-1', { status: 'completed' });
    changes.length = 0;

    const answer = await call('delete_task', { task: 'gen-1' });

    expect(answer.isError).toBe(false);
    expect(answer.text).toMatch(
      /^Deleted GEN-1 "ship it" from `in_review` on project GEN \(Geniro\)\. The chats that worked it and its branch are kept\./,
    );
    expect(jsonOf(answer.text)).toMatchObject({
      key: 'GEN-1',
      id: task.id,
      status: 'in_review',
      runId: 'run-1',
    });
    expect(await fresh(task.id)).toBeNull();
    const run = await runDao.getById('run-1', orm.em.fork());
    expect(run).toMatchObject({ id: 'run-1', taskId: null });
    expect(changes).toEqual([
      {
        taskId: task.id,
        projectId: project.id,
        status: 'in_review',
        reason: 'deleted',
      },
    ]);
  });

  it('refuses a card another agent works, in whatever column, and leaves it as it was', async () => {
    const task = await working('run-1');
    await tasks.moveStatus(task.id, { from: 'in_progress', to: 'in_review' });
    changes.length = 0;

    const answer = await call('delete_task', { task: 'GEN-1' });

    expect(answer).toMatchObject({ isError: true });
    expect(answer.text).toMatch(/^TASK_AGENT_WORKING: /);
    expect(await fresh(task.id)).not.toBeNull();
    expect(changes).toEqual([]);
  });

  it('refuses the card this conversation is working — its run works in that worktree', async () => {
    const task = await working('run-1');
    changes.length = 0;

    const answer = await call('delete_task', { task: 'GEN-1' }, 'run-1');

    expect(answer).toMatchObject({ isError: true });
    expect(answer.text).toMatch(
      /^Refused: GEN-1 is the card this conversation is working/,
    );
    expect(await fresh(task.id)).not.toBeNull();
    expect(changes).toEqual([]);
  });

  it('never defaults to the card this conversation works — a delete names its card', async () => {
    const task = await working('run-1');

    const answer = await call('delete_task', {}, 'run-1');

    expect(answer).toMatchObject({ isError: true });
    expect(answer.text).toContain("INVALID_ARGS: pass 'task'");
    expect(await fresh(task.id)).not.toBeNull();
  });

  it('lets an `ask` chat delete a card in an ARMED intake — a delete starts nothing, and the user approved the call', async () => {
    await arm();
    const created = await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'queued',
      status: 'todo',
    });
    const { id } = jsonOf(created.text) as { id: string };

    const answer = await call('delete_task', { task: 'GEN-1' }, 'ask-chat');

    expect(answer.isError).toBe(false);
    expect(await fresh(id)).toBeNull();
  });

  it('refuses an unknown card and deletes nothing', async () => {
    await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'keep me',
    });
    changes.length = 0;

    const answer = await call('delete_task', { task: 'GEN-9' });

    expect(answer).toMatchObject({ isError: true });
    expect(answer.text).toContain('UNKNOWN_TASK: there is no card "GEN-9"');
    expect(await taskDao.listAll(orm.em.fork() as EntityManager)).toHaveLength(
      1,
    );
    expect(changes).toEqual([]);
  });

  it('refuses a key two projects share, deleting neither card', async () => {
    const twin = await projectDao.create({
      name: 'Twin',
      folder: '/tmp/geniro-task-board-tool-spec-twin',
      taskKey: 'GEN',
    });
    await call('create_task', {
      type: 'task',
      project: project.id,
      title: 'a',
    });
    await call('create_task', { type: 'task', project: twin.id, title: 'b' });

    const answer = await call('delete_task', { task: 'GEN-1' });

    expect(answer).toMatchObject({ isError: true });
    expect(answer.text).toContain('pass the card id instead');
    expect(await taskDao.listAll(orm.em.fork() as EntityManager)).toHaveLength(
      2,
    );
  });

  it('refuses an argument delete_task does not take, and deletes nothing', async () => {
    await call('create_task', {
      type: 'task',
      project: 'GEN',
      title: 'keep me',
    });

    const answer = await call('delete_task', { task: 'GEN-1', force: true });

    expect(answer).toMatchObject({ isError: true });
    expect(answer.text).toContain("unknown argument 'force'");
    expect(await taskDao.listAll(orm.em.fork() as EntityManager)).toHaveLength(
      1,
    );
  });

  it('refuses arguments a tool does not take, naming the ones it does', async () => {
    const answer = await call('list_tasks', { columns: ['todo'] });

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain("unknown argument 'columns'");
    expect(answer.text).toContain(
      'project, type, epic, status, label, query, limit',
    );
  });
  describe('blockedBy', () => {
    it('sets blockers by key on create and reads them back with get_task', async () => {
      const design = await tasks.create({
        projectId: project.id,
        title: 'design system',
      });

      const created = await call('create_task', {
        type: 'task',
        project: 'GEN',
        title: 'part 1',
        blockedBy: ['gen-1'],
      });
      expect(created.isError).toBeFalsy();

      const read = jsonOf((await call('get_task', { task: 'GEN-2' })).text) as {
        blockedBy: unknown;
        waitingOnBlockers: boolean;
      };
      expect(read.blockedBy).toEqual([
        {
          key: 'GEN-1',
          id: design.id,
          title: 'design system',
          status: 'backlog',
        },
      ]);
      expect(read.waitingOnBlockers).toBe(true);
    });

    it('replaces the list with update_task and marks waiting cards in list_tasks', async () => {
      const a = await tasks.create({ projectId: project.id, title: 'a' });
      const b = await tasks.create({ projectId: project.id, title: 'b' });
      const card = await tasks.create({
        projectId: project.id,
        title: 'card',
        blockedBy: [a.id],
      });
      await tasks.moveStatus(a.id, { from: 'backlog', to: 'done' });

      await call('update_task', { task: 'GEN-3', blockedBy: [b.id] });
      expect((await tasks.get(card.id)).blockedBy.map((x) => x.id)).toEqual([
        b.id,
      ]);

      const listed = jsonOf((await call('list_tasks', {})).text) as {
        key: string;
        waitingOn: string[];
      }[];
      expect(listed.find((row) => row.key === 'GEN-3')?.waitingOn).toEqual([
        'GEN-2',
      ]);
      expect(listed.find((row) => row.key === 'GEN-2')?.waitingOn).toEqual([]);

      await call('update_task', { task: 'GEN-3', blockedBy: [] });
      expect((await tasks.get(card.id)).blockedBy).toEqual([]);
    });

    it('answers a loop with the reason and saves nothing', async () => {
      const a = await tasks.create({ projectId: project.id, title: 'a' });
      await tasks.create({
        projectId: project.id,
        title: 'b',
        blockedBy: [a.id],
      });

      const answer = await call('update_task', {
        task: 'GEN-1',
        title: 'renamed',
        blockedBy: ['GEN-2'],
      });

      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('TASK_BLOCKED_BY_INVALID');
      expect(answer.text).toContain('GEN-2 already waits on this card');
      expect((await tasks.get(a.id)).title).toBe('a');
    });

    const unknownBlockerRefusal =
      "TASK_BLOCKED_BY_INVALID: blockedBy refused: there is no card GEN-99 on this project's board. Nothing was saved.";

    it.each([[['GEN-99']], [['GEN-1', 'GEN-99']]])(
      'refuses an unknown blocker on create_task with the REST refusal and creates nothing (%j)',
      async (blockedBy) => {
        const a = await tasks.create({ projectId: project.id, title: 'a' });

        const answer = await call('create_task', {
          type: 'task',
          project: 'GEN',
          title: 'card',
          blockedBy,
        });

        expect(answer).toEqual({ text: unknownBlockerRefusal, isError: true });
        expect(
          (await tasks.listForProject(project.id)).map((card) => card.id),
        ).toEqual([a.id]);
      },
    );

    it.each([[['GEN-99']], [['GEN-1', 'GEN-99']]])(
      'refuses an unknown blocker on update_task with the REST refusal and saves nothing (%j)',
      async (blockedBy) => {
        await tasks.create({ projectId: project.id, title: 'a' });
        const card = await tasks.create({
          projectId: project.id,
          title: 'card',
        });

        const answer = await call('update_task', {
          task: 'GEN-2',
          title: 'renamed',
          blockedBy,
        });

        expect(answer).toEqual({ text: unknownBlockerRefusal, isError: true });
        const after = await tasks.get(card.id);
        expect(after.title).toBe('card');
        expect(after.blockedBy).toEqual([]);
      },
    );
  });
});
