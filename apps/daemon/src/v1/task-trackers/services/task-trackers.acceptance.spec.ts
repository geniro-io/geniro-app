import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { Logger } from '@nestjs/common';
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
import { z } from 'zod';

import type { RuntimeInfo } from '../../../auth/runtime';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type * as environments from '../../../environments';
import { fakeKeychain } from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import { RunDao } from '../../agents/dao/run.dao';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import {
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from '../../mcp-registry/__tests__/loopback-mcp-server';
import {
  putServer,
  rewriteServer,
  tempListsStore,
} from '../../mcp-registry/__tests__/mcp-registry-fixtures';
import { McpClientPool } from '../../mcp-registry/services/mcp-client-pool.service';
import { McpOAuthService } from '../../mcp-registry/services/mcp-oauth.service';
import { McpRegistryEventBus } from '../../mcp-registry/services/mcp-registry-events.bus';
import { McpSecretsService } from '../../mcp-registry/services/mcp-secrets.service';
import { McpServerProcesses } from '../../mcp-registry/services/mcp-server-processes.service';
import { McpServerRuntime } from '../../mcp-registry/services/mcp-server-runtime.service';
import {
  mcpServerId,
  McpServerStoreService,
} from '../../mcp-registry/services/mcp-server-store.service';
import {
  McpTrackerReadsService,
  type TrackerConnectionRef,
} from '../../mcp-registry/services/mcp-tracker-reads.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import type { ProjectsService } from '../../projects/services/projects.service';
import { Run } from '../../runs/entity/run.entity';
import { fakeLiveWork } from '../../tasks/__tests__/fake-live-work';
import { TaskDao } from '../../tasks/dao/task.dao';
import { Task } from '../../tasks/entity/task.entity';
import { TaskAttachmentService } from '../../tasks/services/task-attachment.service';
import { TaskEventBus } from '../../tasks/services/task-events.bus';
import { TasksService } from '../../tasks/services/tasks.service';
import {
  composeTaskInstructions,
  tellsOfTracker,
} from '../../tasks/utils/task-prompt';
import { fakeJira, type FakeJiraSite, jiraIssue } from '../__tests__/fake-jira';
import {
  fakeLinear,
  type FakeLinearIssue,
  linearIssue,
} from '../__tests__/fake-linear';
import { TaskTrackersController } from '../controllers/task-trackers.controller';
import { TaskTrackersService } from './task-trackers.service';

const stand = vi.hoisted(() => ({ trackers: null as string | null }));
vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      standMode: true,
      get standTrackers() {
        return stand.trackers;
      },
    },
  };
});

const LINEAR = { projectId: null, name: 'linear' };
const JIRA = { projectId: null, name: 'jira' };

describe('issues of a tracker on the board', () => {
  let orm: MikroORM;
  let oauth: McpOAuthService;
  let em: EntityManager;
  let taskDao: TaskDao;
  let tasks: TasksService;
  let store: McpServerStoreService;
  let trackers: TaskTrackersController;
  let service: TaskTrackersService;
  let web: Project;
  let linearIssues: FakeLinearIssue[];
  let sites: FakeJiraSite[];
  let linear: LoopbackMcpServer;
  let jira: LoopbackMcpServer;
  let linearOffers: LoopbackMcpOffers;
  let jiraOffers: LoopbackMcpOffers;
  let closing: (() => void)[];
  const switchedOff = new Map<string, string[]>();

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Project, Task, Run],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(() => orm.close(true));

  beforeEach(async () => {
    await orm.schema.clear();
    switchedOff.clear();
    linearIssues = [
      linearIssue('ENG-142', {
        title: 'Checkout loses the cart',
        priority: 'High',
        dueDate: '2027-01-15',
        labels: ['Bug'],
      }),
      linearIssue('ENG-147', { title: 'Delivery date in the cart' }),
      linearIssue('ENG-151', { title: 'Refund email goes out twice' }),
    ];
    sites = [
      {
        id: 'cloud-1',
        name: 'acme',
        issues: [jiraIssue('SHOP-88'), jiraIssue('SHOP-91')],
      },
    ];
    linearOffers = { answers: fakeLinear(linearIssues) };
    linear = await startLoopbackMcpServer(linearOffers);
    jiraOffers = { answers: fakeJira(sites) };
    jira = await startLoopbackMcpServer(jiraOffers);
    stand.trackers = JSON.stringify({ linear: linear.url, jira: jira.url });

    em = orm.em.fork();
    taskDao = new TaskDao(em);
    const projectDao = new ProjectDao(em);
    tasks = new TasksService(
      em,
      taskDao,
      projectDao,
      new TaskEventBus(),
      new TaskAttachmentService(tempDir('tracker-attachments-')),
      new RunDao(em),
      fakeLiveWork().liveWork,
    );
    web = await projectDao.create({
      name: 'Web',
      taskKey: 'WEB',
      folder: '/tmp/geniro-web',
    });

    store = new McpServerStoreService({ root: tempDir('tracker-registry-') });
    const projects = {
      get: (id: string) => projectDao.getById(id),
      mcpRegistryDisabled: (id: string) =>
        Promise.resolve(switchedOff.get(id) ?? []),
    } as unknown as ProjectsService;
    const events = new McpRegistryEventBus();
    const secrets = new McpSecretsService(fakeKeychain().run);
    const pool = new McpClientPool(
      new McpServerProcesses(),
      { idleMinutes: 60 } as AgentSessionRegistry,
      { version: 'test' } as RuntimeInfo,
    );
    oauth = new McpOAuthService(store, secrets, events, {
      port: 47615,
    } as RuntimeInfo);
    const runtime = new McpServerRuntime(
      store,
      secrets,
      pool,
      projects,
      events,
      oauth,
      tempListsStore(),
    );
    runtime.onModuleInit();
    closing = [
      () => runtime.onModuleDestroy(),
      () => pool.onApplicationShutdown(),
    ];
    service = new TaskTrackersService(
      em,
      new McpTrackerReadsService(store, runtime, projects, oauth),
      tasks,
      taskDao,
      projectDao,
    );
    trackers = new TaskTrackersController(service);
    await putServer(store, null, 'linear', {
      kind: 'remote',
      url: linear.url,
    });
    await putServer(store, null, 'jira', { kind: 'remote', url: jira.url });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const close of closing) {
      close();
    }
    stand.trackers = null;
    await Promise.all([linear.close(), jira.close()]);
  });

  const board = (project = web) => tasks.listForProject(project.id);
  const idOf = (key: string): string =>
    linearIssues.find((issue) => issue.identifier === key)!.id;
  const list = (query?: string, project = web) =>
    trackers.issues({ projectId: project.id, connection: LINEAR, query });
  const take = (keys: readonly string[], project = web) =>
    trackers.take({
      projectId: project.id,
      connection: LINEAR,
      issueIds: keys.map(idOf),
    });
  const cardOf = async (key: string) =>
    (await board()).find((card) => card.sourceRef === key)!;
  const change = (key: string, over: Partial<FakeLinearIssue>): void => {
    Object.assign(
      linearIssues.find((issue) => issue.identifier === key)!,
      over,
    );
  };

  it('takes two issues and a repeat adds none, from Linear and from Jira', async () => {
    const offered = await list();
    expect(offered.issues.map(({ key }) => key).sort()).toEqual([
      'ENG-142',
      'ENG-147',
      'ENG-151',
    ]);

    await take(['ENG-142', 'ENG-147']);
    const cards = await board();
    expect(cards).toHaveLength(2);
    expect(await cardOf('ENG-142')).toMatchObject({
      number: 1,
      title: 'Checkout loses the cart',
      description: 'Text of ENG-142',
      source: 'geniro',
      type: 'bug',
      priority: 'high',
      dueDate: '2027-01-15',
      runId: null,
      tracker: {
        kind: 'linear',
        key: 'ENG-142',
        url: 'https://linear.app/acme/issue/ENG-142/slug',
        status: { name: 'Todo', kind: 'open' },
        missing: false,
        cut: false,
      },
    });

    const again = await list();
    expect(
      again.issues.find(({ key }) => key === 'ENG-142')?.cards,
    ).toMatchObject([
      {
        identifier: 'WEB-1',
        projectId: web.id,
        projectName: 'Web',
        linked: true,
      },
    ]);
    const repeated = await take(['ENG-142', 'ENG-147']);
    expect(repeated.added).toEqual([]);
    expect(repeated.already).toHaveLength(2);
    expect(await board()).toHaveLength(2);

    const shop = await trackers.issues({
      projectId: web.id,
      connection: JIRA,
    });
    const request = {
      projectId: web.id,
      connection: JIRA,
      issueIds: shop.issues.map(({ id }) => id),
    };
    expect((await trackers.take(request)).added).toHaveLength(2);
    expect((await trackers.take(request)).already).toHaveLength(2);
    expect(await board()).toHaveLength(4);
    expect(await cardOf('SHOP-88')).toMatchObject({
      type: 'bug',
      priority: 'high',
      tracker: {
        kind: 'jira',
        url: 'https://acme.atlassian.net/browse/SHOP-88',
        status: { name: 'To Do', kind: 'open' },
      },
    });
  });

  it('files one card for two takes at once', async () => {
    const [first, second] = await Promise.all([
      take(['ENG-142']),
      take(['ENG-142']),
    ]);

    expect(first.added.length + second.added.length).toBe(1);
    expect(first.already.length + second.already.length).toBe(1);
    expect(await board()).toHaveLength(1);
  });

  it('files into the quiet column an armed autopilot does not take from', async () => {
    await take(['ENG-142']);
    expect((await cardOf('ENG-142')).status).toBe('backlog');

    web.autopilotEnabled = true;
    web.autopilotIntakeStatus = 'backlog';
    await em.flush();
    await take(['ENG-147']);
    expect((await cardOf('ENG-147')).status).toBe('todo');
  });

  it('refresh changes only the text, the key, the link and the tracker status', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');
    await tasks.moveStatus(id, { from: 'backlog', to: 'in_review' });
    await tasks.update(id, {
      priority: 'low',
      labels: ['mine'],
      dueDate: null,
      type: 'research',
      agentKind: 'claude',
    });
    const before = await tasks.get(id);
    change('ENG-142', {
      title: 'Cart is lost after sign-in',
      description: 'New text',
      status: 'In Progress',
      statusType: 'started',
      priority: 'Urgent',
      labels: ['Feature'],
    });

    expect(await trackers.refresh({ taskIds: [id] })).toEqual({
      updated: [id],
      unchanged: [],
      missing: [],
      failed: [],
    });
    const after = await tasks.get(id);
    expect(after).toEqual({
      ...before,
      title: 'Cart is lost after sign-in',
      description: 'New text',
      updatedAt: after.updatedAt,
      tracker: {
        ...before.tracker,
        readAt: after.tracker?.readAt,
        status: { name: 'In Progress', kind: 'started' },
      },
    });
    expect((await trackers.refresh({ taskIds: [id] })).unchanged).toEqual([id]);
  });

  it('a partly failed refresh keeps what was read and names the rest', async () => {
    await take(['ENG-142', 'ENG-147']);
    const shop = await trackers.take({
      projectId: web.id,
      connection: JIRA,
      issueIds: ['cloud-1:10088'],
    });
    const shopId = shop.added[0]!.taskId;
    change('ENG-142', { title: 'Renamed' });
    sites[0]!.refuses = 'The app is not installed on this instance (403)';
    const ids = (await board()).map((card) => card.id);

    const result = await trackers.refresh({ taskIds: ids });

    expect(result.updated).toEqual([(await cardOf('ENG-142')).id]);
    expect(result.unchanged).toEqual([(await cardOf('ENG-147')).id]);
    expect(result.failed).toEqual([
      { taskId: shopId, code: 'TRACKER_REFUSED' },
    ]);
    expect((await cardOf('ENG-142')).title).toBe('Renamed');
    expect((await cardOf('SHOP-88')).title).toBe('Issue SHOP-88');
  });

  it('leaves a card alone when a reading begun earlier arrives after a newer one', async () => {
    await take(['ENG-142']);
    const { id, tracker } = await cardOf('ENG-142');
    const reading = {
      kind: 'linear' as const,
      issueId: idOf('ENG-142'),
      connection: LINEAR,
      issue: {
        key: 'ENG-142',
        url: null,
        status: null,
        cut: false,
        title: 'Newer',
        description: null,
      },
    };
    const at = Date.parse(tracker!.readAt);
    await tasks.applyTracker(id, {
      ...reading,
      readAt: new Date(at + 2000).toISOString(),
    });

    await tasks.applyTracker(id, {
      ...reading,
      readAt: new Date(at + 1000).toISOString(),
      issue: { ...reading.issue, title: 'Older' },
    });

    expect((await tasks.get(id)).title).toBe('Newer');
  });

  it('reads only on a press', async () => {
    await putServer(store, web.id, 'own-linear', {
      kind: 'remote',
      url: linear.url,
    });
    await trackers.connections({ projectId: web.id });
    const task = await tasks.create({
      projectId: web.id,
      title: 'By hand',
      tracker: {
        kind: 'linear',
        issueId: idOf('ENG-142'),
        key: 'ENG-142',
        url: null,
        state: {
          status: null,
          readAt: new Date(0).toISOString(),
          missing: false,
          cut: false,
          connection: LINEAR,
        },
      },
    });
    await board();
    await tasks.get(task.id);
    await tasks.moveStatus(task.id, { from: 'backlog', to: 'in_progress' });
    expect([linear.connects(), linear.toolCalls()]).toEqual([0, 0]);

    await trackers.refresh({ taskIds: [task.id] });
    expect(linear.connects()).toBeGreaterThan(0);
    const calls = linear.toolCalls();
    expect(calls).toBeGreaterThan(0);

    await trackers.unlink({ taskId: task.id });
    expect(linear.toolCalls()).toBe(calls);
  });

  it('shows a card an agent filed by key or by link, and neither takes nor changes it', async () => {
    const byKey = await tasks.create({
      projectId: web.id,
      title: 'Filed by an agent',
      sourceRef: 'eng-142',
    });
    await tasks.create({
      projectId: web.id,
      title: 'Filed from a link',
      sourceRef: 'https://linear.app/acme/issue/ENG-147/slug',
    });

    const rows = (await list()).issues;
    expect(rows.find(({ key }) => key === 'ENG-142')?.cards).toMatchObject([
      { taskId: byKey.id, identifier: 'WEB-1', linked: false },
    ]);
    expect(rows.find(({ key }) => key === 'ENG-147')?.cards).toHaveLength(1);
    const taken = await take(['ENG-142', 'ENG-147']);
    expect(taken.added).toEqual([]);
    expect(taken.already).toHaveLength(2);
    expect(await tasks.get(byKey.id)).toMatchObject({
      title: 'Filed by an agent',
      tracker: null,
    });
  });

  it('takes the same key of another workspace or tracker for another issue', async () => {
    sites[0]!.issues.push(jiraIssue('ENG-142'));
    await tasks.create({
      projectId: web.id,
      title: 'Another company’s',
      sourceRef: 'https://linear.app/globex/issue/ENG-142/slug',
    });

    const row = (await list()).issues.find(({ key }) => key === 'ENG-142');
    expect(row?.cards).toEqual([]);
    expect((await take(['ENG-142'])).added).toHaveLength(1);
    const [theirs] = (
      await trackers.issues({
        projectId: web.id,
        connection: JIRA,
        query: 'ENG-142',
      })
    ).issues;
    expect(
      (
        await trackers.take({
          projectId: web.id,
          connection: JIRA,
          issueIds: [theirs!.id],
        })
      ).added,
    ).toHaveLength(1);
    await expect(
      tasks.createForRef({
        projectId: web.id,
        title: 'Again',
        sourceRef: 'https://linear.app/acme/issue/ENG-142/slug',
      }),
    ).rejects.toMatchObject({ errorCode: 'TASK_SOURCE_REF_TAKEN' });
  });

  it('answers a repeat with the card it made, without asking the tracker, though the issue is gone', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');
    change('ENG-142', { trashed: true });
    const calls = linear.toolCalls();

    expect(await take(['ENG-142'])).toMatchObject({
      added: [],
      already: [{ taskId: id, issueKey: 'ENG-142' }],
      failed: [],
    });
    expect(linear.toolCalls()).toBe(calls);
  });

  it('leaves the goal of a card that became an initiative on an older build alone', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');
    await em
      .fork()
      .nativeUpdate(Task, { id }, { type: 'epic', title: 'My own goal' });

    expect((await tasks.get(id)).tracker).toBeNull();
    expect((await trackers.refresh({ taskIds: [id] })).unchanged).toEqual([id]);
    expect((await tasks.get(id)).title).toBe('My own goal');
    await expect(
      tasks.update(id, { title: 'My better goal' }),
    ).resolves.toMatchObject({ title: 'My better goal' });
  });

  it('links no card again when an older build’s initiative becomes a task', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');
    await em
      .fork()
      .nativeUpdate(Task, { id }, { type: 'epic', title: 'My own goal' });

    const card = await tasks.update(id, { type: 'task' });

    expect(card).toMatchObject({
      type: 'task',
      title: 'My own goal',
      sourceRef: 'ENG-142',
      tracker: null,
    });
    const calls = linear.toolCalls();
    expect((await trackers.refresh({ taskIds: [id] })).unchanged).toEqual([id]);
    expect(linear.toolCalls()).toBe(calls);
    expect((await tasks.get(id)).title).toBe('My own goal');
  });

  it('asks Jira for nothing once its search takes no limit', async () => {
    const answers = fakeJira(sites);
    const { shape } = answers.searchJiraIssuesUsingJql!.input;
    const { maxResults: _, ...rest } = shape;
    answers.searchJiraIssuesUsingJql!.input = z.strictObject(rest);
    jiraOffers.answers = answers;

    await expect(
      trackers.issues({ projectId: web.id, connection: JIRA }),
    ).rejects.toMatchObject({ errorCode: 'TRACKER_TOOLS_CHANGED' });
    expect(jira.toolsCalled()).toEqual(['getAccessibleAtlassianResources']);
  });

  it('names both duplicates already on the board, oldest first', async () => {
    for (const title of ['First', 'Second']) {
      await tasks.create({
        projectId: web.id,
        title,
        sourceRef: 'ENG-142',
      });
    }

    const row = (await list()).issues.find(({ key }) => key === 'ENG-142');

    expect(row?.cards.map(({ identifier }) => identifier)).toEqual([
      'WEB-1',
      'WEB-2',
    ]);
    expect(await board()).toHaveLength(2);
  });

  it('never takes a system analysis card for an issue', async () => {
    const card = await tasks.create({
      projectId: web.id,
      title: 'Found by an analysis',
      source: 'system_analysis',
      sourceRef: 'ENG-142',
    });

    expect(card.tracker).toBeNull();
    const row = (await list()).issues.find(({ key }) => key === 'ENG-142');
    expect(row?.cards).toEqual([]);
    expect((await take(['ENG-142'])).added).toHaveLength(1);
  });

  it('takes the issue of a deleted card again as a new card, and never one that is done', async () => {
    await take(['ENG-142', 'ENG-147']);
    const deleted = await cardOf('ENG-142');
    await tasks.remove(deleted.id);
    const done = await cardOf('ENG-147');
    await tasks.moveStatus(done.id, { from: 'backlog', to: 'done' });

    const taken = await take(['ENG-142', 'ENG-147']);

    expect(taken.added).toHaveLength(1);
    expect(taken.already.map(({ taskId }) => taskId)).toEqual([done.id]);
    const fresh = await cardOf('ENG-142');
    expect([fresh.id === deleted.id, fresh.number]).toEqual([false, 3]);
  });

  it('keeps cards of one issue in two projects apart', async () => {
    const mobile = await new ProjectDao(em).create({
      name: 'Mobile',
      taskKey: 'MOB',
      folder: '/tmp/geniro-mobile',
    });
    await take(['ENG-142']);

    const seen = (await list(undefined, mobile)).issues.find(
      ({ key }) => key === 'ENG-142',
    );
    expect(seen?.cards).toMatchObject([
      { identifier: 'WEB-1', projectName: 'Web' },
    ]);
    expect((await take(['ENG-142'], mobile)).added).toHaveLength(1);
    expect(await board()).toHaveLength(1);
    expect(await board(mobile)).toHaveLength(1);
  });

  it('follows the id when the issue was moved and its key changed', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');
    const issueId = idOf('ENG-142');
    change('ENG-142', { identifier: 'CORE-9' });

    await trackers.refresh({ taskIds: [id] });

    expect(await tasks.get(id)).toMatchObject({
      sourceRef: 'CORE-9',
      tracker: {
        key: 'CORE-9',
        url: 'https://linear.app/acme/issue/CORE-9/slug',
      },
    });
    const taken = await trackers.take({
      projectId: web.id,
      connection: LINEAR,
      issueIds: [issueId],
    });
    expect(taken.already).toHaveLength(1);
  });

  it('refuses a read while the tracker is not connected, switched off or of another project, and keeps the cards', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');
    await expect(
      trackers.issues({
        projectId: web.id,
        connection: { projectId: 'other', name: 'linear' },
      }),
    ).rejects.toMatchObject({ errorCode: 'TRACKER_CONNECTION_UNKNOWN' });

    switchedOff.set(web.id, ['linear']);
    await expect(list()).rejects.toMatchObject({ errorCode: 'TRACKER_OFF' });
    expect((await trackers.refresh({ taskIds: [id] })).failed).toEqual([
      { taskId: id, code: 'TRACKER_OFF' },
    ]);

    switchedOff.clear();
    await rewriteServer(store, null, 'linear', {
      kind: 'remote',
      url: linear.url,
      auth: 'oauth',
    });
    await expect(list()).rejects.toMatchObject({
      errorCode: 'TRACKER_NOT_READY',
    });
    expect((await trackers.refresh({ taskIds: [id] })).failed).toEqual([
      { taskId: id, code: 'TRACKER_NOT_READY' },
    ]);
    expect(
      (await trackers.connections({ projectId: web.id })).connections,
    ).toContainEqual({
      ref: LINEAR,
      kind: 'linear',
      title: 'Linear',
      status: 'needs_sign_in',
    });
    expect((await tasks.get(id)).title).toBe('Checkout loses the cart');
  });

  it('marks a card whose issue is not found, and takes the mark off once it is back', async () => {
    await take(['ENG-142']);
    const { id, readAt } = {
      id: (await cardOf('ENG-142')).id,
      readAt: (await cardOf('ENG-142')).tracker!.readAt,
    };
    change('ENG-142', { trashed: true });

    expect((await trackers.refresh({ taskIds: [id] })).missing).toEqual([id]);
    const gone = await tasks.get(id);
    expect(gone).toMatchObject({
      title: 'Checkout loses the cart',
      tracker: { missing: true, status: { name: 'Todo' } },
    });
    expect(gone.tracker!.readAt > readAt).toBe(true);

    change('ENG-142', { trashed: false });
    expect((await trackers.refresh({ taskIds: [id] })).updated).toEqual([id]);
    expect((await tasks.get(id)).tracker?.missing).toBe(false);
  });

  it('says an issue is not found only when every connection of the project says so', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');
    await putServer(store, web.id, 'second', {
      kind: 'remote',
      url: linear.url,
    });
    const retrieving = linearOffers.answers!.RetrieveEntities!;
    const real = retrieving.answer;
    let blind = 1;
    retrieving.answer = (args) => {
      blind -= 1;
      return blind >= 0 ? { entities: [] } : real(args);
    };

    expect(await trackers.refresh({ taskIds: [id] })).toMatchObject({
      unchanged: [id],
      missing: [],
    });
    blind = 2;
    expect((await trackers.refresh({ taskIds: [id] })).missing).toEqual([id]);
  });

  it('never calls an issue gone while the connection it came through cannot be asked, and still reads it through another', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');
    await putServer(store, web.id, 'second', {
      kind: 'remote',
      url: linear.url,
    });
    await rewriteServer(store, null, 'linear', {
      kind: 'remote',
      url: linear.url,
      auth: 'oauth',
    });

    change('ENG-142', { trashed: true });
    expect(await trackers.refresh({ taskIds: [id] })).toMatchObject({
      missing: [],
      failed: [{ taskId: id, code: 'TRACKER_NOT_READY' }],
    });
    expect((await tasks.get(id)).tracker?.missing).toBe(false);

    change('ENG-142', { trashed: false, title: 'Renamed' });
    expect((await trackers.refresh({ taskIds: [id] })).updated).toEqual([id]);
  });

  it('keeps what one tracker answered when the other is silent past the deadline', async () => {
    await take(['ENG-142']);
    const shop = await trackers.issues({
      projectId: web.id,
      connection: JIRA,
    });
    await trackers.take({
      projectId: web.id,
      connection: JIRA,
      issueIds: [shop.issues[0]!.id],
    });
    const cards = await board();
    const linearCard = await cardOf('ENG-142');
    const jiraCard = cards.find((card) => card.tracker?.kind === 'jira')!;
    change('ENG-142', { title: 'Renamed' });
    service.pressDeadlineMs = 1_000;
    jiraOffers.hold = new Promise<void>(() => {});

    expect(
      await trackers.refresh({ taskIds: [linearCard.id, jiraCard.id] }),
    ).toMatchObject({
      updated: [linearCard.id],
      failed: [{ taskId: jiraCard.id, code: 'TRACKER_NO_ANSWER' }],
    });
    expect((await tasks.get(linearCard.id)).title).toBe('Renamed');
  });

  it('gives up at the deadline, keeps nothing half done, and a second press works', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');
    service.pressDeadlineMs = 50;
    linearOffers.hold = new Promise<void>(() => {});

    await expect(list()).rejects.toMatchObject({
      errorCode: 'TRACKER_NO_ANSWER',
    });
    expect((await trackers.refresh({ taskIds: [id] })).failed).toEqual([
      { taskId: id, code: 'TRACKER_NO_ANSWER' },
    ]);

    linearOffers.hold = undefined;
    service.pressDeadlineMs = 60_000;
    expect((await list()).issues).toHaveLength(3);
  });

  it('tells an unreadable answer from an empty list', async () => {
    const listing = linearOffers.answers!.ListIssues!;
    const real = listing.answer;
    listing.answer = () => ({ page: { hasMore: false }, items: [] });
    await expect(list()).rejects.toMatchObject({
      errorCode: 'TRACKER_TOOLS_CHANGED',
    });
    listing.answer = () => ({ issues: [{ id: 'x', title: 'No key' }] });
    await expect(list()).rejects.toMatchObject({
      errorCode: 'TRACKER_TOOLS_CHANGED',
    });

    listing.answer = real;
    linearIssues.length = 0;
    expect((await list()).issues).toEqual([]);
  });

  describe('what a press leaves on the connection’s sign-in', () => {
    const marked = (ref: TrackerConnectionRef = LINEAR) =>
      oauth.signInRefusal(mcpServerId(ref.projectId, ref.name));
    const refuse = (words = 'permission denied') => {
      const answers = linearOffers.answers!;
      const held = [
        answers.ListIssues!.answer,
        answers.RetrieveEntities!.answer,
      ] as const;
      const refused = () => {
        throw new Error(words);
      };
      answers.ListIssues!.answer = refused;
      answers.RetrieveEntities!.answer = refused;
      return () => {
        answers.ListIssues!.answer = held[0];
        answers.RetrieveEntities!.answer = held[1];
      };
    };

    it('marks a refused list, and a list that is read clears it', async () => {
      const allow = refuse();
      await expect(list()).rejects.toMatchObject({
        errorCode: 'TRACKER_REFUSED',
      });
      expect(marked()).toBe('refused');

      allow();
      await list();
      expect(marked()).toBeNull();
    });

    it('marks a Jira sign-in that sees no site', async () => {
      const seen = sites.splice(0);
      await expect(
        trackers.issues({ projectId: web.id, connection: JIRA }),
      ).rejects.toMatchObject({ errorCode: 'TRACKER_NO_SITE' });
      expect(marked(JIRA)).toBe('no_site');
      expect(marked()).toBeNull();

      sites.push(...seen);
      await trackers.issues({ projectId: web.id, connection: JIRA });
      expect(marked(JIRA)).toBeNull();
    });

    it('marks a refused Add and a refused Refresh, and a Refresh that reads clears it', async () => {
      await take(['ENG-142']);
      const { id } = await cardOf('ENG-142');
      const allow = refuse();

      await take(['ENG-147']);
      expect(marked()).toBe('refused');
      oauth.noteSignInRefusal(mcpServerId(null, 'linear'), null);

      expect((await trackers.refresh({ taskIds: [id] })).failed).toEqual([
        { taskId: id, code: 'TRACKER_REFUSED' },
      ]);
      expect(marked()).toBe('refused');

      allow();
      await trackers.refresh({ taskIds: [id] });
      expect(marked()).toBeNull();
    });

    it('keeps the mark when a press got no answer', async () => {
      refuse();
      await expect(list()).rejects.toMatchObject({
        errorCode: 'TRACKER_REFUSED',
      });
      service.pressDeadlineMs = 50;
      linearOffers.hold = new Promise<void>(() => {});

      await expect(list()).rejects.toMatchObject({
        errorCode: 'TRACKER_NO_ANSWER',
      });
      expect(marked()).toBe('refused');
    });

    it('marks no connection for a card another one of the project read', async () => {
      await take(['ENG-142']);
      const { id } = await cardOf('ENG-142');
      await putServer(store, web.id, 'second', {
        kind: 'remote',
        url: linear.url,
      });
      const retrieving = linearOffers.answers!.RetrieveEntities!;
      const real = retrieving.answer;
      let refusals = 1;
      retrieving.answer = (args) => {
        refusals -= 1;
        if (refusals >= 0) {
          throw new Error('permission denied');
        }
        return real(args);
      };

      expect((await trackers.refresh({ taskIds: [id] })).failed).toEqual([]);
      expect(marked()).toBeNull();
      expect(marked({ projectId: web.id, name: 'second' })).toBeNull();
    });
  });

  it('asks a limited tracker once and says so', async () => {
    await list();
    const calls = linear.toolCalls();
    linearOffers.refusesCalls = { status: 429 };

    await expect(list()).rejects.toMatchObject({ errorCode: 'TRACKER_BUSY' });

    expect(linear.toolCalls()).toBe(calls + 1);
  });

  it('unlink leaves the text to the user and still keeps the issue from being taken twice', async () => {
    await take(['ENG-142']);
    const { id } = await cardOf('ENG-142');

    const card = await trackers.unlink({ taskId: id });

    expect(card).toMatchObject({
      tracker: null,
      sourceRef: 'ENG-142',
      title: 'Checkout loses the cart',
    });
    await tasks.update(id, { title: 'Mine now' });
    expect((await take(['ENG-142'])).added).toEqual([]);
    expect((await trackers.refresh({ taskIds: [id] })).unchanged).toEqual([id]);
    expect((await tasks.get(id)).title).toBe('Mine now');
  });

  it('unlink takes the leave to touch the issue out of every chat the card ran in, all at once or not at all, and nothing else', async () => {
    await take(['ENG-142', 'ENG-147']);
    const mine = await cardOf('ENG-142');
    const other = await cardOf('ENG-147');
    const runs = new RunDao(em.fork());
    const told = (key: string): string =>
      composeTaskInstructions('LABEL BLOCK', 'agent', null, null, false, {
        kind: 'linear',
        issueId: idOf(key),
        key,
        url: null,
        state: {
          status: null,
          readAt: new Date(0).toISOString(),
          missing: false,
          cut: false,
          connection: LINEAR,
        },
      });
    const runOf = async (taskId: string, key: string): Promise<string> =>
      (
        await runs.create({
          taskId,
          taskInstructions: told(key),
        })
      ).id;
    const earlier = await runOf(mine.id, 'ENG-142');
    const latest = await runOf(mine.id, 'ENG-142');
    const strangers = await runOf(other.id, 'ENG-147');
    const now = async (runId: string): Promise<string | null | undefined> =>
      (await new RunDao(em.fork()).getById(runId))?.taskInstructions;

    const write = RunDao.prototype.setTaskInstructions;
    let writes = 0;
    const broken = vi
      .spyOn(RunDao.prototype, 'setTaskInstructions')
      .mockImplementation(function (this: RunDao, ...args) {
        writes += 1;
        return writes === 2
          ? Promise.reject(new Error('disk I/O error'))
          : write.apply(this, args);
      });
    await expect(trackers.unlink({ taskId: mine.id })).rejects.toThrow('disk');
    broken.mockRestore();
    expect((await tasks.get(mine.id)).tracker).not.toBeNull();
    expect([await now(earlier), await now(latest)]).toEqual([
      told('ENG-142'),
      told('ENG-142'),
    ]);

    await trackers.unlink({ taskId: mine.id });

    for (const runId of [earlier, latest]) {
      const text = await now(runId);
      expect(tellsOfTracker(text ?? null)).toBe(false);
      expect(text).not.toContain('ENG-142');
      expect(text).toContain('unlinked this card');
      expect(text?.startsWith('LABEL BLOCK')).toBe(true);
    }
    expect(await now(strangers)).toBe(told('ENG-147'));
  });

  it('shows the text of every listed issue at the press that lists them, keeps none before Add, and lists them without it when it cannot be read', async () => {
    const row = async () =>
      (await list()).issues.find(({ key }) => key === 'ENG-142')!;

    expect(await row()).toMatchObject({
      description: 'Text of ENG-142',
      priority: 'high',
      type: 'bug',
    });
    expect(await board()).toEqual([]);

    linearOffers.answers!.RetrieveEntities!.answer = () =>
      new Promise(() => {});
    service.textsDeadlineMs = 200;
    const bare = await row();
    expect(bare.title).toBe('Checkout loses the cart');
    expect(bare).not.toHaveProperty('priority');
    expect(bare).not.toHaveProperty('description');
  });

  it('finds an issue by words, by key and by link, a closed one included', async () => {
    linearIssues.push(
      linearIssue('ENG-64', {
        title: 'Cart badge',
        mine: false,
        status: 'Done',
        statusType: 'completed',
      }),
      linearIssue('ENG-98', { title: 'Cart total', mine: false }),
    );
    const keys = async (query: string): Promise<string[]> =>
      (await list(query)).issues.map(({ key }) => key).sort();

    expect(await keys('cart')).toEqual(['ENG-142', 'ENG-147', 'ENG-98']);
    expect(await keys('eng-64')).toEqual(['ENG-64']);
    expect(await keys('https://linear.app/acme/issue/ENG-64/slug')).toEqual([
      'ENG-64',
    ]);
    expect(await keys('ENG-9999')).toEqual([]);
  });

  it('logs no issue text, no search words and no key', async () => {
    const written: string[] = [];
    for (const level of ['log', 'warn', 'debug', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((line: unknown) => {
        written.push(String(line));
      });
    }
    change('ENG-142', { title: 'Secret plan', description: 'Secret words' });
    await list('secret plan');
    await take(['ENG-142']);
    change('ENG-142', { trashed: true });
    await trackers.refresh({ taskIds: [(await cardOf('ENG-142')).id] });
    linearOffers.answers!.ListIssues!.answer = () => {
      throw new Error('Secret plan could not be listed');
    };
    await expect(list()).rejects.toMatchObject({
      message: expect.not.stringContaining('Secret'),
    });

    expect(written.some((line) => line.includes('tracker take linear'))).toBe(
      true,
    );
    expect(written.join('\n')).not.toMatch(/secret|ENG-142/i);
  });
});
