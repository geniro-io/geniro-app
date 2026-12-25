import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { BadRequestException } from '@packages/common';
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
import type { CardCloser } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import type { ChatService } from '../../agents/services/chat.service';
import type { RunIdleReapService } from '../../agents/services/run-idle-reap.service';
import type { RunTeardownService } from '../../agents/services/run-teardown.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { CallContext } from '../../runs/entity/call-context.entity';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import type { RunStatus } from '../../runs/runs.types';
import { fakeLiveWork } from '../__tests__/fake-live-work';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import type { TaskChangedEvent } from '../tasks.types';
import { TaskArchiveCloseService } from './task-archive-close.service';
import { TaskAttachmentService } from './task-attachment.service';
import { TaskEventBus } from './task-events.bus';
import { TaskSettleService } from './task-settle.service';
import { TasksService } from './tasks.service';

const ATTACHMENTS_ROOT = join(tmpdir(), 'geniro-task-archive-close-spec');
const adapters = {
  for: () => ({ failureFrom: () => ({ class: 'crashed', resetsAt: null }) }),
  all: () => new Map(),
} as unknown as AgentAdapterRegistry;

/** Real database throughout: what is under test is what the card's row holds. */
describe('TaskArchiveCloseService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let taskDao: TaskDao;
  let runDao: RunDao;
  let projectDao: ProjectDao;
  let tasks: TasksService;
  let settle: TaskSettleService;
  let service: TaskArchiveCloseService;
  let useCardCloser: ReturnType<typeof vi.fn>;
  let changes: TaskChangedEvent[];
  let projectId: string;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Project, Task, Run, Item, NodeState, CallContext],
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
    await orm.schema.clear();
    em = orm.em.fork();
    taskDao = new TaskDao(em);
    projectDao = new ProjectDao(em);
    runDao = new RunDao(em);
    const taskEvents = new TaskEventBus();
    changes = [];
    taskEvents.allChanges().subscribe((event) => changes.push(event));
    const live = fakeLiveWork();
    tasks = new TasksService(
      em,
      taskDao,
      projectDao,
      taskEvents,
      new TaskAttachmentService(ATTACHMENTS_ROOT),
      runDao,
      live.liveWork,
    );
    tasks.onModuleInit();
    settle = new TaskSettleService(
      em,
      new AgentEventBus(),
      runDao,
      taskDao,
      projectDao,
      tasks,
      new ItemDao(em),
      new ProjectEventBus(),
      adapters,
      {
        closeFinishedRun: vi.fn().mockResolvedValue(true),
      } as unknown as AgentSessionRegistry,
      taskEvents,
      {
        hasEnded: vi.fn().mockReturnValue(false),
      } as unknown as RunTeardownService,
      {
        afterExitGrace: vi.fn(),
        reap: vi.fn().mockResolvedValue([]),
      } as unknown as RunIdleReapService,
    );
    useCardCloser = vi.fn();
    service = new TaskArchiveCloseService(em, runDao, taskDao, tasks, settle, {
      useCardCloser,
    } as unknown as ChatService);
    service.onModuleInit();
    projectId = (
      await projectDao.create({
        name: 'Board',
        folder: '/tmp/geniro-task-archive-close-spec',
      })
    ).id;
  });

  const linked = async (runStatus: RunStatus = 'running') => {
    const task = await tasks.create({ projectId, title: 'ship it' });
    await tasks.moveStatus(task.id, { from: 'backlog', to: 'in_progress' });
    await runDao.create({
      id: 'run-1',
      teamId: null,
      status: runStatus,
      agentKind: 'claude',
      taskId: task.id,
    });
    await tasks.update(task.id, { runId: 'run-1' });
    changes.length = 0;
    return task;
  };

  const stored = async (taskId: string) => {
    const task = await taskDao.getById(taskId, orm.em.fork());
    return {
      status: task?.status,
      position: task?.position,
      lastDoneAt: task?.lastDoneAt ?? null,
      stoppedAt: task?.stoppedAt ?? null,
      updatedAt: task?.updatedAt,
    };
  };

  const stopRun = async (from: 'event' | 'reconcile' = 'event') => {
    await runDao.updateById('run-1', { status: 'cancelled' });
    await settle.settle('run-1', 'cancelled', from);
  };

  const finished = () =>
    changes.filter((event) => event.reason === 'work-finished');

  it('hands the archive its closer', async () => {
    const task = await linked();
    const closer = useCardCloser.mock.calls[0]?.[0] as CardCloser;

    const card = await closer('run-1', task.id);
    await card.release();

    expect((await stored(task.id)).status).toBe('in_progress');
  });

  it('leaves the card’s row exactly as it was when the thread was never filed', async () => {
    const task = await linked('completed');
    const before = await stored(task.id);

    const card = await service.claim('run-1', task.id);
    await card.release();

    expect(await stored(task.id)).toEqual(before);
    expect(finished()).toEqual([]);
  });

  it('closes a running thread’s card to Done with no trace of the stop', async () => {
    const task = await linked();
    const card = await service.claim('run-1', task.id);

    await stopRun();
    expect((await stored(task.id)).status).toBe('in_progress');
    await card.close();
    await card.release();

    const after = await stored(task.id);
    expect(after.status).toBe('done');
    expect(after.stoppedAt).toBeNull();
    expect(after.lastDoneAt).not.toBeNull();
    expect(finished()).not.toEqual([]);
  });

  it('closes the card whose stop is heard only after the archive let go', async () => {
    const task = await linked();
    const card = await service.claim('run-1', task.id);
    await card.close();
    await card.release();
    expect(finished()).toEqual([]);

    await stopRun();

    expect((await stored(task.id)).status).toBe('done');
    expect((await stored(task.id)).stoppedAt).toBeNull();
    expect(finished()).toHaveLength(1);
  });

  it('settles a stopped turn as any stop when the archive was refused after stopping it', async () => {
    const task = await linked();
    const card = await service.claim('run-1', task.id);

    await stopRun();
    await stopRun('reconcile');
    await card.release();

    const after = await stored(task.id);
    expect(after.status).toBe('todo');
    expect(after.stoppedAt).not.toBeNull();
    expect(after.lastDoneAt).toBeNull();
    expect(finished()).toEqual([]);
  });

  it('keeps the live ending over a board’s reconcile heard meanwhile', () => {
    const event = { runId: 'run-1', status: 'failed', from: 'event' } as const;
    tasks.claimClose('task');

    tasks.holdSettle('task', event);
    tasks.holdSettle('task', { ...event, from: 'reconcile' });

    expect(tasks.releaseClose('task')).toEqual(event);
  });

  it('closes a card that left its column meanwhile, and leaves a Done one alone', async () => {
    const task = await linked('completed');
    const card = await service.claim('run-1', task.id);
    await tasks.moveStatus(task.id, { from: 'in_progress', to: 'in_review' });

    await card.close();
    await card.release();
    const done = await stored(task.id);
    expect(done.status).toBe('done');

    const again = await service.claim('run-1', task.id);
    await again.close();
    await again.release();
    expect(await stored(task.id)).toEqual(done);
  });

  it('moves the card again when another write takes its column first', async () => {
    const task = await linked('completed');
    const card = await service.claim('run-1', task.id);
    vi.spyOn(tasks, 'moveStatus').mockRejectedValueOnce(
      new BadRequestException('TASK_STATUS_CONFLICT', 'moved'),
    );

    await card.close();

    expect((await stored(task.id)).status).toBe('done');
    await card.release();
  });

  it('passes on a failure to move the card', async () => {
    const task = await linked('completed');
    const card = await service.claim('run-1', task.id);
    vi.spyOn(tasks, 'moveStatus').mockRejectedValueOnce(new Error('disk full'));

    await expect(card.close()).rejects.toThrow('disk full');
    await card.release();
  });

  it('refuses a card that is not the thread’s, and a second archive of one it holds', async () => {
    const task = await linked('completed');
    const other = await tasks.create({ projectId, title: 'other' });

    await expect(service.claim('run-1', other.id)).rejects.toThrow(
      'no longer linked',
    );
    await tasks.update(task.id, { runId: null });
    await expect(service.claim('run-1', task.id)).rejects.toThrow(
      'no longer linked',
    );

    await tasks.update(task.id, { runId: 'run-1' });
    const card = await service.claim('run-1', task.id);
    await expect(service.claim('run-1', task.id)).rejects.toThrow(
      'already being closed',
    );
    await card.release();
    await expect(service.claim('run-1', task.id)).resolves.toBeDefined();
  });
});
