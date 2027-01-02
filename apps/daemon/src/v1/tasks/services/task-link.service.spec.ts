import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { ConflictException, NotFoundException } from '@packages/common';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type { TaskLinkHandler } from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { ChatService } from '../../agents/services/chat.service';
import type { ProcessRegistry } from '../../agents/services/process-registry';
import type { TaskLinkBroker } from '../../agents/services/task-link.broker';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { CallContext } from '../../runs/entity/call-context.entity';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import type {
  TeamExecutorService,
  ThreadMessageJoin,
} from '../../teams/services/team-executor.service';
import { fakeLiveWork } from '../__tests__/fake-live-work';
import { instructionParts } from '../__tests__/fixtures';
import { linkedToLinear } from '../__tests__/linked-card';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import { attachedTaskLine, tellsOfTracker } from '../utils/task-prompt';
import { taskWorktreesRoot } from '../utils/task-worktree';
import type { LabelInstructionsService } from './label-instructions.service';
import { TaskAttachmentService } from './task-attachment.service';
import { TaskEventBus } from './task-events.bus';
import { TaskLinkRefusal, TaskLinkService } from './task-link.service';
import { TasksService } from './tasks.service';

const ATTACHMENTS_ROOT = join(tmpdir(), 'geniro-task-link-spec');

/** The refusal a call made, asserted to be a TaskLinkRefusal; its message back. */
const refusedWith = async (call: Promise<unknown>): Promise<string> => {
  const error = await call.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(TaskLinkRefusal);
  return (error as TaskLinkRefusal).message;
};

/**
 * Real database and real DAOs, as `task-runs.service.spec.ts` does: the link
 * writes the card and the thread in one transaction and reads both back, so a
 * faked store would answer whatever the test told it. The doubles are the
 * chat, the team executor, the process registry, the adapter registry, the
 * label lookup and the broker — the substrate this service only calls into.
 */
describe('TaskLinkService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let tasks: TasksService;
  let taskDao: TaskDao;
  let projectDao: ProjectDao;
  let runDao: RunDao;
  let service: TaskLinkService;
  let machineRuns: MachineRuns;
  let machineActs: MachineActs;
  let projectId: string;
  let otherProjectId: string;
  /** A thread folder that is no repository. */
  let folder: string;
  let updateSettings: Mock;
  let forTask: Mock;
  let sendMessage: Mock;
  let joinThreadMessage: Mock;
  let announceChat: Mock;
  let announceTeam: Mock;
  let hasProcess: Mock;
  let followUp: { unavailableReason: string | null; interrupts: boolean };
  let install: Mock;
  let uninstall: Mock;
  let runSeq: number;

  beforeAll(async () => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-task-link-cwd-')));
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
    rmSync(folder, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await orm.schema.clear();
    em = orm.em.fork();
    taskDao = new TaskDao(em);
    projectDao = new ProjectDao(em);
    runDao = new RunDao(em);
    tasks = new TasksService(
      em,
      taskDao,
      projectDao,
      new TaskEventBus(),
      new TaskAttachmentService(ATTACHMENTS_ROOT),
      runDao,
      fakeLiveWork().liveWork,
    );
    runSeq = 0;
    updateSettings = vi.fn(async () => undefined);
    sendMessage = vi.fn(async () => undefined);
    joinThreadMessage = vi.fn(async () => 'joined');
    announceChat = vi.fn(async () => undefined);
    announceTeam = vi.fn(async () => undefined);
    hasProcess = vi.fn(() => false);
    followUp = { unavailableReason: null, interrupts: false };
    uninstall = vi.fn();
    install = vi.fn(() => uninstall);

    const chats = {
      updateSettings,
      sendMessage,
      announceRun: announceChat,
    } as unknown as ChatService;
    const executor = {
      joinThreadMessage,
      announceRun: announceTeam,
    } as unknown as TeamExecutorService;
    const adapters = {
      all: () => new Map([['claude', { getConfig: () => ({ followUp }) }]]),
    } as unknown as AgentAdapterRegistry;
    const processes = { has: hasProcess } as unknown as ProcessRegistry;
    forTask = vi.fn(async () => instructionParts([]));
    const labelInstructions = {
      forTask,
    } as unknown as LabelInstructionsService;
    const broker = { install } as unknown as TaskLinkBroker;
    machineRuns = new MachineRuns();
    machineActs = new MachineActs(machineRuns);
    service = new TaskLinkService(
      em,
      runDao,
      taskDao,
      projectDao,
      tasks,
      labelInstructions,
      chats,
      executor,
      adapters,
      processes,
      broker,
      machineActs,
    );

    projectId = (
      await projectDao.create({
        name: 'Board',
        folder: '/tmp/geniro-task-link-spec',
        taskKey: 'KEY',
      })
    ).id;
    otherProjectId = (
      await projectDao.create({
        name: 'Other',
        folder: '/tmp/geniro-task-link-spec-other',
        taskKey: 'OTH',
      })
    ).id;
  });

  /** A chat thread of this board's project, running in `folder` unless told otherwise. */
  const chatRun = async (over: Partial<Run> = {}): Promise<Run> => {
    runSeq += 1;
    return runDao.create({
      id: `run-${runSeq}`,
      teamId: null,
      status: 'running',
      agentKind: 'claude',
      cwd: folder,
      projectId,
      ...over,
    });
  };

  const readTask = (id: string) => taskDao.getById(id, orm.em.fork());
  const readRun = (id: string) => runDao.getById(id, orm.em.fork());

  const attachOwn = (taskId: string, runId: string) =>
    service.attach({ task: taskId, targetRunId: runId, callerRunId: runId });

  /** A folder that is a git checkout on `branch`, read from its files alone. */
  const checkoutOn = (branch: string): string => {
    const dir = join(folder, `repo-${branch}`);
    mkdirSync(join(dir, '.git'), { recursive: true });
    writeFileSync(join(dir, '.git', 'HEAD'), `ref: refs/heads/${branch}\n`);
    return dir;
  };

  describe('attach_task', () => {
    it('links a backlog card to a running thread and marks the link as an attach', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();

      await attachOwn(task.id, run.id);

      const card = await readTask(task.id);
      expect(card?.status).toBe('in_progress');
      expect(card?.runId).toBe(run.id);
      expect(card?.worktreePath).toBe(folder);
      expect(card?.runAttachedAt).toBeInstanceOf(Date);
      const thread = await readRun(run.id);
      expect(thread?.taskId).toBe(task.id);
      expect(thread?.taskIdentifier).toBe('KEY-1');
    });

    it.each([
      ['chat', null],
      ['team', 'dev-team'],
    ])(
      'announces a linked and an unlinked %s through the service that reads what it is doing',
      async (kind, teamId) => {
        const task = await tasks.create({ projectId, title: 'Ship it' });
        const run = await chatRun({ teamId });
        const [own, other] =
          kind === 'chat'
            ? [announceChat, announceTeam]
            : [announceTeam, announceChat];

        await attachOwn(task.id, run.id);
        expect(own.mock.calls).toEqual([[run.id]]);

        await service.detach({ targetRunId: run.id });
        expect(own.mock.calls).toEqual([[run.id], [run.id]]);
        expect(other).not.toHaveBeenCalled();
      },
    );

    it('answers the thread itself with the brief, the folder and the column it moved from', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();

      const answer = await attachOwn(task.id, run.id);

      expect(answer).toMatchObject({
        key: 'KEY-1',
        title: 'Ship it',
        from: 'backlog',
        to: 'in_progress',
        folder,
        delivery: 'answer',
      });
      expect(answer.brief).toContain('Ship it');
    });

    it('tells the thread its card first, in the instructions it reads next', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();

      await attachOwn(task.id, run.id);

      const expected = attachedTaskLine({
        identifier: 'KEY-1',
        title: 'Ship it',
      });
      const [, patch] = updateSettings.mock.calls[0] as [
        string,
        { taskInstructions: string },
      ];
      expect(patch.taskInstructions.slice(0, expected.length)).toBe(expected);
      expect(updateSettings.mock.calls[0]?.[0]).toBe(run.id);
    });

    it('tells the thread of the tracker its card is linked to', async () => {
      const linked = await tasks.create({
        projectId,
        title: 'Cart is lost',
        tracker: linkedToLinear(),
      });
      const run = await chatRun();

      await attachOwn(linked.id, run.id);

      const [, patch] = updateSettings.mock.calls[0] as [
        string,
        { taskInstructions: string },
      ];
      expect(tellsOfTracker(patch.taskInstructions)).toBe(true);
    });

    it('gives a thread no leave to touch the issue once Unlink was pressed while its card was attached', async () => {
      const linked = await tasks.create({
        projectId,
        title: 'Cart is lost',
        tracker: linkedToLinear(),
      });
      const run = await chatRun();
      forTask.mockImplementationOnce(async () => {
        await tasks.unlinkTracker(linked.id);
        return instructionParts([]);
      });

      await attachOwn(linked.id, run.id);

      const [, patch] = updateSettings.mock.calls[0] as [
        string,
        { taskInstructions: string },
      ];
      expect(tellsOfTracker(patch.taskInstructions)).toBe(false);
    });

    it('takes the branch a thread folder has checked out, read from its files', async () => {
      const repo = checkoutOn('feature-x');
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun({ cwd: repo });

      const answer = await attachOwn(task.id, run.id);

      expect(answer.branch).toBe('feature-x');
      expect((await readTask(task.id))?.branch).toBe('feature-x');
    });

    it.each([
      ['backlog', 'in_progress'],
      ['todo', 'in_progress'],
      ['done', 'in_progress'],
      ['failed', 'in_progress'],
      ['in_progress', 'in_progress'],
      ['in_review', 'in_review'],
    ] as const)('moves a card from %s to %s', async (from, to) => {
      const task = await tasks.create({
        projectId,
        title: 'Ship it',
        status: from,
      });
      const run = await chatRun();

      const answer = await attachOwn(task.id, run.id);

      expect(answer).toMatchObject({ from, to });
      expect((await readTask(task.id))?.status).toBe(to);
    });

    it('leaves a card where it is when in progress is the armed intake', async () => {
      const project = await projectDao.getById(projectId, em);
      project!.autopilotEnabled = true;
      project!.autopilotIntakeStatus = 'in_progress';
      await em.flush();
      const task = await tasks.create({
        projectId,
        title: 'Ship it',
        status: 'todo',
      });
      const run = await chatRun({ approval: 'auto' });

      const answer = await attachOwn(task.id, run.id);

      expect(answer).toMatchObject({ from: 'todo', to: 'todo' });
      expect((await readTask(task.id))?.status).toBe('todo');
      expect((await readTask(task.id))?.runId).toBe(run.id);
    });

    it("writes a team thread's card into the run's own instructions, and clears them on detach", async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun({ teamId: 'team-1' });

      await attachOwn(task.id, run.id);

      expect((await readRun(run.id))?.taskInstructions).toContain('KEY-1');
      expect(updateSettings).not.toHaveBeenCalled();

      await service.detach({ targetRunId: run.id });

      expect((await readRun(run.id))?.taskInstructions).toBeNull();
    });

    it('writes the card of a thread on a server there, and links nothing while the server is silent', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();
      machineRuns.add(run.id, 'dev');
      const ask = vi.fn(async () => {
        throw new ConflictException('MACHINE_UNREACHABLE', 'not answering');
      });
      machineActs.use({ file: vi.fn(), act: vi.fn(), ask });

      await expect(attachOwn(task.id, run.id)).rejects.toThrow('not answering');
      expect((await readTask(task.id))?.runId).toBeNull();

      ask.mockImplementation(async () => ({ written: true }) as never);
      await attachOwn(task.id, run.id);

      expect(ask).toHaveBeenLastCalledWith(run.id, {
        kind: 'taskInstructions',
        text: expect.stringContaining('KEY-1'),
      });
      expect(updateSettings).not.toHaveBeenCalled();

      ask.mockImplementation(async () => {
        throw new ConflictException('MACHINE_UNREACHABLE', 'not answering');
      });
      await service.detach({ targetRunId: run.id });

      expect((await readTask(task.id))?.runId).toBeNull();
    });

    it('records the branch a server holds the thread on, and has its brief joined there', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun({ cwd: null });
      machineRuns.add(run.id, 'dev');
      const ask = vi.fn(async (_runId: string, asked: { kind: string }) =>
        asked.kind === 'taskBrief'
          ? ({ delivery: 'joined' } as never)
          : ({ written: true, branch: 'geniro/chat-there' } as never),
      );
      machineActs.use({ file: vi.fn(), act: vi.fn(), ask });

      const answer = await service.attach({
        task: task.id,
        targetRunId: run.id,
        callerRunId: 'run-of-the-manager',
      });

      expect(answer).toMatchObject({
        branch: 'geniro/chat-there',
        delivery: 'joined',
      });
      expect((await readTask(task.id))?.branch).toBe('geniro/chat-there');
      expect(ask).toHaveBeenLastCalledWith(run.id, {
        kind: 'taskBrief',
        label: 'KEY-1 "Ship it"',
        text: expect.stringContaining('Ship it'),
      });
    });

    it('answers the Geniro that keeps a copy with the branch out here, and joins the brief it sends', async () => {
      const run = await chatRun({ cwd: checkoutOn('feature/far') });
      hasProcess.mockReturnValue(true);

      await expect(
        machineActs.perform(run.id, { kind: 'taskInstructions', text: 'x' }),
      ).resolves.toEqual({ written: true, branch: 'feature/far' });
      await expect(
        machineActs.perform(run.id, {
          kind: 'taskBrief',
          label: 'KEY-1',
          text: 'Do it',
        }),
      ).resolves.toEqual({ delivery: 'joined' });
      expect(sendMessage).toHaveBeenCalledWith(
        run.id,
        expect.stringContaining('Do it'),
        [],
        expect.objectContaining({ joinOnly: true }),
      );
    });

    it('links only one of two cards attached to one thread at the same time', async () => {
      const first = await tasks.create({ projectId, title: 'First' });
      const second = await tasks.create({ projectId, title: 'Second' });
      const run = await chatRun();

      const results = await Promise.allSettled([
        attachOwn(first.id, run.id),
        attachOwn(second.id, run.id),
      ]);

      expect(results.map((result) => result.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      const linked = [await readTask(first.id), await readTask(second.id)]
        .filter((card) => card?.runId === run.id)
        .map((card) => card?.id);
      expect(linked).toHaveLength(1);
      expect((await readRun(run.id))?.taskId).toBe(linked[0]);
    });

    it('keeps the link and names the column a card was moved to while it was being attached', async () => {
      const task = await tasks.create({
        projectId,
        title: 'Ship it',
        status: 'done',
      });
      const run = await chatRun();
      const move = tasks.moveStatus.bind(tasks);
      vi.spyOn(tasks, 'moveStatus').mockImplementationOnce(async (id, step) => {
        await move(id, { from: 'done', to: 'in_review' });
        return move(id, step);
      });

      const answer = await attachOwn(task.id, run.id);

      expect(answer).toMatchObject({ from: 'done', to: 'in_review' });
      const card = await readTask(task.id);
      expect(card?.status).toBe('in_review');
      expect(card?.runId).toBe(run.id);
      expect((await readRun(run.id))?.taskId).toBe(task.id);
    });

    it.each([
      ['failed', 'failed'],
      ['cancelled', 'cancelled'],
      ['completed', null],
    ] as const)(
      'remembers a thread that already ended %s as an ending the settle must not act on',
      async (threadStatus, remembered) => {
        const task = await tasks.create({ projectId, title: 'Ship it' });
        const run = await chatRun({ status: threadStatus });

        await attachOwn(task.id, run.id);

        expect((await readTask(task.id))?.attachedRunEnding).toBe(remembered);
      },
    );

    it("names the folder of another card's worktree, and nothing for the card's own", async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const other = join(taskWorktreesRoot(), 'some-other-card');
      const otherRun = await chatRun({ cwd: other });
      const ownRun = await chatRun({ cwd: join(taskWorktreesRoot(), task.id) });

      const fromOther = await service.attach({
        task: task.id,
        targetRunId: otherRun.id,
        callerRunId: otherRun.id,
      });
      await tasks.update(task.id, { runId: null });
      const fromOwn = await attachOwn(task.id, ownRun.id);

      expect(fromOther.otherCardWorktree).toBe(other);
      expect(fromOwn.otherCardWorktree).toBeNull();
    });

    it('refuses while the card is starting a run', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();
      tasks.claimStart(task.id);

      const message = await refusedWith(attachOwn(task.id, run.id));

      expect(message).toMatch(/starting a run right now/);
      tasks.releaseStart(task.id);
    });
  });

  describe('attach_task refusals', () => {
    it('refuses a card of another project', async () => {
      const task = await tasks.create({
        projectId: otherProjectId,
        title: 'Elsewhere',
      });
      const run = await chatRun();

      const message = await refusedWith(attachOwn(task.id, run.id));

      expect(message).toMatch(/belongs to project/);
      expect((await readTask(task.id))?.runId).toBeNull();
    });

    it('refuses a thread that already works another card', async () => {
      const held = await tasks.create({ projectId, title: 'Held' });
      const task = await tasks.create({ projectId, title: 'Wanted' });
      const run = await chatRun({ taskId: held.id });
      await tasks.update(held.id, { runId: run.id });

      const message = await refusedWith(attachOwn(task.id, run.id));

      expect(message).toMatch(/detach it first/);
      expect((await readTask(task.id))?.runId).toBeNull();
    });

    it('refuses a card another live thread works', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const holder = await chatRun({ status: 'running' });
      await tasks.update(task.id, { runId: holder.id });
      const run = await chatRun();

      const message = await refusedWith(attachOwn(task.id, run.id));

      expect(message).toMatch(/already worked by another thread/);
      expect((await readTask(task.id))?.runId).toBe(holder.id);
    });

    it('refuses a card with a start waiting for approval', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const card = await taskDao.getById(task.id, em);
      card!.startRequestedAt = new Date();
      await em.flush();
      const run = await chatRun();

      const message = await refusedWith(attachOwn(task.id, run.id));

      expect(message).toMatch(/start waiting for approval/);
    });

    it('refuses a chat that is not in auto while the board autopilot is armed', async () => {
      const project = await projectDao.getById(projectId, em);
      project!.autopilotEnabled = true;
      await em.flush();
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun({ approval: 'ask' });

      const message = await refusedWith(attachOwn(task.id, run.id));

      expect(message).toMatch(/autopilot armed/);
      expect((await readTask(task.id))?.runId).toBeNull();
    });

    it('allows a chat in auto while the board autopilot is armed', async () => {
      const project = await projectDao.getById(projectId, em);
      project!.autopilotEnabled = true;
      await em.flush();
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun({ approval: 'auto' });

      await attachOwn(task.id, run.id);

      expect((await readTask(task.id))?.runId).toBe(run.id);
    });

    it('refuses an archived thread', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun({ archivedAt: new Date() });

      const message = await refusedWith(attachOwn(task.id, run.id));

      expect(message).toMatch(/archived; restore it first/);
    });

    it.each<[string, Partial<Run>]>([
      ['an analysis', { analysisPurpose: 'system' }],
      ['the command center', { commandCenter: true }],
      ['a team builder', { editsTeamSlug: 'builder' }],
      ['a project chat', { editsProjectId: 'project-x' }],
    ])(
      "refuses %s, one of Geniro's own chats, which works no card",
      async (_name, over) => {
        const task = await tasks.create({ projectId, title: 'Ship it' });
        const run = await chatRun(over);

        const message = await refusedWith(attachOwn(task.id, run.id));

        expect(message).toMatch(/Geniro's own chats/);
        expect((await readTask(task.id))?.runId).toBeNull();
      },
    );

    it("takes over a card whose holder thread is archived, and leaves that thread's own pointer as it was", async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const holder = await chatRun({ taskId: task.id });
      await tasks.update(task.id, { runId: holder.id });
      await runDao.updateById(holder.id, { archivedAt: new Date() }, em);
      await em.flush();
      const run = await chatRun();

      await attachOwn(task.id, run.id);

      expect((await readTask(task.id))?.runId).toBe(run.id);
      expect((await readRun(holder.id))?.taskId).toBe(task.id);
    });
  });

  describe('delivery when the caller is not the thread', () => {
    it('joins the brief into a live thread whose CLI takes a message quietly', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();
      hasProcess.mockReturnValue(true);

      const answer = await service.attach({
        task: task.id,
        targetRunId: run.id,
        callerRunId: 'command-center-run',
      });

      expect(answer.delivery).toBe('joined');
      expect(answer.brief).toBeNull();
      expect(sendMessage).toHaveBeenCalledWith(
        run.id,
        expect.stringContaining('This thread now works the board card KEY-1'),
        [],
        expect.objectContaining({ joinOnly: true }),
      );
    });

    it('leaves an idle thread alone, and says the brief was not delivered', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();

      const answer = await service.attach({
        task: task.id,
        targetRunId: run.id,
        callerRunId: 'command-center-run',
      });

      expect(answer.delivery).toBe('not_delivered');
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it('does not join into a CLI whose follow-up would interrupt its turn', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();
      hasProcess.mockReturnValue(true);
      followUp = { unavailableReason: null, interrupts: true };

      const answer = await service.attach({
        task: task.id,
        targetRunId: run.id,
        callerRunId: 'command-center-run',
      });

      expect(answer.delivery).toBe('not_delivered');
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it('reports the brief not delivered when the thread refuses the message, and keeps the link', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();
      hasProcess.mockReturnValue(true);
      sendMessage.mockRejectedValueOnce(
        new ConflictException('RUN_BUSY', 'the thread is busy'),
      );

      const answer = await service.attach({
        task: task.id,
        targetRunId: run.id,
        callerRunId: 'command-center-run',
      });

      expect(answer.delivery).toBe('not_delivered');
      expect((await readTask(task.id))?.runId).toBe(run.id);
    });

    it.each([
      ['joined', 'joined'],
      ['not_joined', 'not_delivered'],
    ] as const)(
      'joins a team thread through its executor, and reads a %s join as %s',
      async (joined, delivery) => {
        const task = await tasks.create({ projectId, title: 'Ship it' });
        const run = await chatRun({ teamId: 'team-x', agentKind: null });
        joinThreadMessage.mockResolvedValueOnce(joined);

        const answer = await service.attach({
          task: task.id,
          targetRunId: run.id,
          callerRunId: 'command-center-run',
        });

        expect(answer.delivery).toBe(delivery);
        const [to, { words }] = joinThreadMessage.mock.calls[0] as [
          string,
          ThreadMessageJoin,
        ];
        expect(to).toBe(run.id);
        expect(words().prompt).toContain('KEY-1');
      },
    );
  });

  describe('detach_task', () => {
    it('clears every field the attach wrote, on the card and on the thread', async () => {
      const repo = checkoutOn('feature-y');
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun({ cwd: repo, status: 'failed' });
      await attachOwn(task.id, run.id);

      const answer = await service.detach({ targetRunId: run.id });

      expect(answer).toEqual({
        key: 'KEY-1',
        title: 'Ship it',
        status: 'in_progress',
      });
      const card = await readTask(task.id);
      expect(card).toMatchObject({
        runId: null,
        branch: null,
        worktreePath: null,
        runAttachedAt: null,
        attachedRunEnding: null,
      });
      const thread = await readRun(run.id);
      expect(thread).toMatchObject({ taskId: null, taskIdentifier: null });
      expect(updateSettings).toHaveBeenLastCalledWith(run.id, {
        taskInstructions: null,
      });
    });

    it('keeps the card in the column it is in', async () => {
      const task = await tasks.create({
        projectId,
        title: 'Ship it',
        status: 'in_review',
      });
      const run = await chatRun();
      await attachOwn(task.id, run.id);

      await service.detach({ targetRunId: run.id });

      expect((await readTask(task.id))?.status).toBe('in_review');
    });

    it('refuses a thread not in auto once the board autopilot is armed', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun({ approval: 'ask' });
      await attachOwn(task.id, run.id);
      const project = await projectDao.getById(projectId, em);
      project!.autopilotEnabled = true;
      await em.flush();

      const message = await refusedWith(
        service.detach({ targetRunId: run.id }),
      );

      expect(message).toMatch(/autopilot armed/);
      expect((await readTask(task.id))?.runId).toBe(run.id);
    });

    it('refuses to detach a card a board start made', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun({ taskId: task.id });
      await tasks.update(task.id, { runId: run.id });

      const message = await refusedWith(
        service.detach({ targetRunId: run.id }),
      );

      expect(message).toMatch(/started from the board/);
      expect((await readTask(task.id))?.runId).toBe(run.id);
    });

    it('refuses a named card that is not the card the thread holds', async () => {
      const held = await tasks.create({ projectId, title: 'Held' });
      const named = await tasks.create({ projectId, title: 'Named' });
      const run = await chatRun();
      await attachOwn(held.id, run.id);

      const message = await refusedWith(
        service.detach({ task: named.id, targetRunId: run.id }),
      );

      expect(message).toMatch(/This thread works/);
      expect((await readTask(held.id))?.runId).toBe(run.id);
    });

    it('refuses a thread that works no card', async () => {
      const run = await chatRun();

      const message = await refusedWith(
        service.detach({ targetRunId: run.id }),
      );

      expect(message).toMatch(/works no board card/);
    });

    it('detaches from a thread that has been archived since', async () => {
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const run = await chatRun();
      await attachOwn(task.id, run.id);
      await runDao.updateById(run.id, { archivedAt: new Date() }, em);
      await em.flush();

      await service.detach({ targetRunId: run.id });

      expect((await readTask(task.id))?.runId).toBeNull();
    });
  });

  describe('the broker install', () => {
    it('installs attach and detach on the broker at boot and removes them at shutdown', () => {
      service.onModuleInit();

      expect(install).toHaveBeenCalledWith({
        attach: expect.any(Function),
        detach: expect.any(Function),
      });
      service.onModuleDestroy();
      expect(uninstall).toHaveBeenCalledTimes(1);
    });

    it('answers a refusal through the installed handler as {refused}, and lets any other error through', async () => {
      service.onModuleInit();
      const handler = install.mock.calls[0]?.[0] as TaskLinkHandler;
      const task = await tasks.create({ projectId, title: 'Ship it' });
      const archived = await chatRun({ archivedAt: new Date() });

      await expect(
        handler.attach({
          task: task.id,
          targetRunId: archived.id,
          callerRunId: archived.id,
        }),
      ).resolves.toEqual({ refused: expect.stringMatching(/archived/) });
      await expect(
        handler.attach({
          task: task.id,
          targetRunId: 'no-such-run',
          callerRunId: 'no-such-run',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
