import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import type { HostWake, RunWire, StartRunsAs } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ChatService } from '../../agents/services/chat.service';
import type { HostWakeBus } from '../../agents/services/host-wake.bus';
import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import type { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { TaskDao } from '../../tasks/dao/task.dao';
import type { TaskRunsService } from '../../tasks/services/task-runs.service';
import type { TaskWorkplaceService } from '../../tasks/services/task-workplace.service';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import { commandCenterDb } from '../__tests__/command-center-db';
import type {
  CommandCenterChangedEvent,
  StartGroupWork,
} from '../command-center.types';
import { CommandCenterRosterDao } from '../dao/command-center-roster.dao';
import { CommandCenterStartGroupDao } from '../dao/command-center-start-group.dao';
import { CommandCenterThreadStartDao } from '../dao/command-center-thread-start.dao';
import { CommandCenterService } from './command-center.service';
import type { CommandCenterEventBus } from './command-center-events.bus';
import {
  CommandCenterStartGroupsService,
  type StartGroup,
} from './command-center-start-groups.service';

const MANAGER = 'manager-1';

const GRACE: StartRunsAs = {
  kind: 'agent',
  id: 'grace',
  name: 'Grace',
  byDefault: false,
  model: null,
  members: null,
  approval: 'ask',
};

function workOf(
  runId: string,
  over: Partial<StartGroupWork> = {},
): StartGroupWork {
  return {
    kind: 'thread',
    id: `start-${runId}`,
    title: `Work ${runId}`,
    projectId: 'project-1',
    runsAs: GRACE,
    requestedAt: new Date(0).toISOString(),
    runId,
    ended: null,
    reason: null,
    ...over,
  };
}

function runWire(id: string, over: Partial<RunWire> = {}): RunWire {
  return {
    id,
    status: 'running',
    awaiting: null,
    outcome: null,
    pullRequests: [],
    flag: null,
    archivedAt: null,
    createdAt: new Date(0).toISOString(),
    lastActivityAt: new Date(1).toISOString(),
    ...over,
  } as RunWire;
}

describe('CommandCenterStartGroupsService', () => {
  let db: Awaited<ReturnType<typeof commandCenterDb>>;
  let runs: Map<string, RunWire>;
  let wakes: HostWake[];
  let changes: Subject<CommandCenterChangedEvent>;
  let service: CommandCenterStartGroupsService;
  let seq: number;

  function make(profiles?: ProfileIdentityService) {
    const itemDao = new ItemDao(db.em);
    const answers = new ThreadAnswerService(db.em, itemDao);
    const listing = {
      listChats: (_scope: string, { runIds }: { runIds: string[] }) =>
        Promise.resolve(runIds.flatMap((id) => runs.get(id) ?? [])),
      listRuns: () => Promise.resolve([]),
    };
    const taskDao = new TaskDao(db.em);
    return new CommandCenterStartGroupsService(
      db.em,
      new CommandCenterStartGroupDao(db.em),
      new CommandCenterThreadStartDao(db.em),
      new RunDao(db.em),
      itemDao,
      taskDao,
      { listAll: () => Promise.resolve([]) } as unknown as ProjectDao,
      listing as unknown as ChatService,
      listing as unknown as TeamExecutorService,
      answers,
      new CommandCenterService(
        db.em,
        new RunDao(db.em),
        itemDao,
        answers,
        {} as ChatService,
        {} as TeamExecutorService,
        {} as ThreadInboxService,
        taskDao,
        new CommandCenterRosterDao(db.em),
        new CommandCenterThreadStartDao(db.em),
        profiles,
      ),
      {
        publish: (wake: HostWake) => wakes.push(wake),
      } as unknown as HostWakeBus,
      {
        allChanges: () => changes.asObservable(),
      } as unknown as CommandCenterEventBus,
      new AgentEventBus(),
      {} as TaskRunsService,
      {} as TaskWorkplaceService,
    );
  }

  beforeEach(async () => {
    db = await commandCenterDb();
    await db.seedRun(MANAGER, { commandCenter: true, title: 'Manager' });
    runs = new Map();
    wakes = [];
    seq = 0;
    changes = new Subject();
    service = make();
    service.onModuleInit();
  });

  afterEach(async () => {
    service.onModuleDestroy();
    await db.orm.close(true);
  });

  async function group(
    works: StartGroupWork[],
    askedByUser = true,
    managerRunId = MANAGER,
  ): Promise<StartGroup> {
    const made = await service.create({
      managerRunId,
      turnKey: null,
      askedByUser,
      works,
    });
    return service.save(made, {});
  }

  async function finish(
    runId: string,
    said: string | null = `${runId} is reviewed`,
    over: Partial<RunWire> = {},
  ): Promise<void> {
    if (said !== null) {
      await db.seedRun(runId);
      await db.seedItem(
        runId,
        ++seq,
        new Date(),
        'message',
        { text: said },
        { role: 'assistant' },
      );
      await db.seedItem(runId, ++seq, new Date(), 'turn_complete');
    }
    runs.set(runId, runWire(runId, { status: 'completed', ...over }));
  }

  const told = (openedBy: number, retryOf: number | null = null) =>
    service.turnNote(MANAGER, { openedBy, retryOf });

  it('wakes the manager once every thread is back, and gives that one turn every report', async () => {
    const { id } = await group([workOf('a'), workOf('b')]);
    runs.set('b', runWire('b'));
    await finish('a');
    await service.review(id);
    expect(wakes).toEqual([]);
    expect(await told(5)).toBeNull();

    await finish('b');
    changes.next({ runIds: ['b'], reason: 'status' });

    await vi.waitFor(() => expect(wakes).toHaveLength(1));
    expect(wakes[0]).toMatchObject({
      owner: { runId: MANAGER },
      note: null,
      row: { startGroups: [id], woke: true },
    });
    const note = await told(6);
    expect(note).toContain('a is reviewed');
    expect(note).toContain('b is reviewed');
    expect(await wakes[0]!.stale!()).toBe(true);
    expect(await told(7)).toBeNull();
    await service.review(id);
    expect(wakes).toHaveLength(1);
  });

  it('gives the reports again to the turn that runs a failed one again', async () => {
    await group([workOf('a'), workOf('b')]);
    await finish('a');
    await finish('b');
    expect(await told(6)).toContain('a is reviewed');

    expect(await told(9, 6)).toContain('a is reviewed');
    expect(await told(10)).toBeNull();
  });

  it('says an answer on the Start card after the threads it was about were told of', async () => {
    const made = await group([workOf('a', { runId: null, ended: 'declined' })]);
    expect(await told(5)).toContain('chose not to start');
    expect(await told(6)).toBeNull();

    await service.save(made, { answeredAt: new Date() });

    expect(await told(7)).toContain('chose not to start');
    expect(await told(8)).toBeNull();
  });

  it('wakes nobody for a single thread, whose report goes to the next turn', async () => {
    const { id } = await group([
      workOf('a'),
      workOf('b', { runId: null, ended: 'declined' }),
      workOf('c', { runId: null, ended: 'declined' }),
    ]);
    await finish('a');

    await service.review(id);

    expect(wakes).toEqual([]);
    expect(await service.speaksFor('a')).toBe(false);
    expect(await told(6)).toContain('a is reviewed');
  });

  it('counts a thread that could not start, and says why', async () => {
    const { id } = await group([
      workOf('a'),
      workOf('b', { runId: null, ended: 'failed', reason: 'no such folder' }),
    ]);
    await finish('a');

    await service.review(id);

    expect(wakes).toHaveLength(1);
    expect(await told(6)).toContain('no such folder');
  });

  it('wakes nobody when the user stopped, put away or deleted every thread', async () => {
    const { id } = await group([workOf('a'), workOf('b'), workOf('c')]);
    await finish('a', null, { status: 'cancelled' });
    await finish('b', null, { archivedAt: new Date().toISOString() });

    await service.review(id);

    expect(wakes).toEqual([]);
  });

  it('wakes nobody for threads nobody asked for, until their Start was pressed', async () => {
    const made = await group([workOf('a'), workOf('b')], false);
    await finish('a');
    await finish('b');
    await service.review(made.id);
    expect(wakes).toEqual([]);

    await service.save(made, { answeredAt: new Date() });
    await service.review(made.id);

    expect(wakes).toHaveLength(1);
  });

  it('drops the turn when a thread goes on before it started', async () => {
    const { id } = await group([workOf('a'), workOf('b')]);
    await finish('a');
    await finish('b');
    await service.review(id);
    expect(await wakes[0]!.stale!()).toBe(false);

    runs.set('b', runWire('b'));

    expect(await wakes[0]!.stale!()).toBe(true);
  });

  it('never comes back by itself after a Stop: the reports wait for the next turn', async () => {
    const { id } = await group([workOf('a'), workOf('b')]);
    await finish('a');
    await finish('b');
    await service.review(id);

    wakes[0]!.onDropped!();

    await vi.waitFor(async () =>
      expect((await service.read(id))!.wakeDropped).toBe(true),
    );
    await service.review(id);
    expect(wakes).toHaveLength(1);
    expect(await told(6)).toContain('a is reviewed');
  });

  it('starts no turn at launch for a thread Geniro’s own stop cut off, and one for a request that was back before it', async () => {
    const cut = await group([workOf('a'), workOf('b')]);
    await group([workOf('c'), workOf('d')]);
    for (const runId of ['a', 'c', 'd']) {
      await finish(runId);
    }
    await db.seedItem('b', ++seq, new Date(), 'error', {
      message: 'run interrupted',
      interrupted: true,
      interruptCause: 'quit',
    });
    runs.set('b', runWire('b', { status: 'failed' }));

    const next = make();
    next.onApplicationBootstrap();

    await vi.waitFor(() => expect(wakes).toHaveLength(1));
    expect(wakes[0]!.row.startGroups).not.toContain(cut.id);
    expect(
      await next.turnNote(MANAGER, { openedBy: 6, retryOf: null }),
    ).toContain('Work b');
  });

  it('wakes nobody in a chat copied from another profile', async () => {
    await group([workOf('a'), workOf('b')]);
    await finish('a');
    await finish('b');
    const foreign = make(profileOwning('own', new RunDao(db.em)));

    await (foreign as unknown as { boot(): Promise<void> }).boot();

    expect(wakes).toEqual([]);
  });

  it('tells a project’s own chat what started, never how it ended, and wakes it for nothing', async () => {
    await db.seedRun('project-chat', { editsProjectId: 'project-1' });
    const made = await group([workOf('a'), workOf('b')], true, 'project-chat');
    await service.save(made, { answeredAt: new Date() });
    await finish('a');
    await finish('b');

    await service.review(made.id);
    const note = await service.turnNote('project-chat', {
      openedBy: 3,
      retryOf: null,
    });

    expect(wakes).toEqual([]);
    expect(note).toContain('started');
    expect(note).not.toContain('is reviewed');
  });

  it('answers where each thread is, with the last report of an archived one', async () => {
    const { id } = await group([
      workOf('a'),
      workOf('b'),
      workOf('gone'),
      workOf('d', { runId: null, ended: 'failed', reason: 'no folder' }),
    ]);
    runs.set('a', runWire('a'));
    await finish('b', 'All checked', { archivedAt: new Date(2).toISOString() });

    expect((await service.wireOf(id)).works).toMatchObject([
      { state: 'started', place: 'open', returnedAt: null },
      { state: 'started', place: 'archived', report: 'All checked' },
      { state: 'started', place: 'deleted', runId: 'gone' },
      { state: 'failed', place: null, reason: 'no folder' },
    ]);
  });
});
