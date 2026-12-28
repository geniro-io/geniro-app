import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { stringify } from 'yaml';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type { RunDao } from '../../agents/dao/run.dao';
import { ProcessRegistry } from '../../agents/services/process-registry';
import type { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import {
  type ManagedCommandOptions,
  type ManagedCommandResult,
  runManagedCommand,
} from '../../agents/utils/managed-command';
import type { AnswerForUserService } from '../../command-center/services/answer-for-user.service';
import type { CommandCenterService } from '../../command-center/services/command-center.service';
import type {
  CommandCenterChatService,
  PluginMessagesSource,
} from '../../command-center/services/command-center-chat.service';
import type { CommandCenterStartsService } from '../../command-center/services/command-center-starts.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { PluginInstallDao } from '../dao/plugin-install.dao';
import { PluginMessageDao } from '../dao/plugin-message.dao';
import { PluginPlaceDao } from '../dao/plugin-place.dao';
import { PluginRecordDao } from '../dao/plugin-record.dao';
import { PluginInstall } from '../entity/plugin-install.entity';
import { PluginMessage } from '../entity/plugin-message.entity';
import { PluginPlaceState } from '../entity/plugin-place.entity';
import { PluginRecord } from '../entity/plugin-record.entity';
import type { PluginsChangedEvent } from '../plugins.types';
import { PluginButtonRunService } from '../services/plugin-button-run.service';
import { PluginEventBus } from '../services/plugin-events.bus';
import { PluginInstallsService } from '../services/plugin-installs.service';
import { PluginItemsService } from '../services/plugin-items.service';
import { PluginMessagesService } from '../services/plugin-messages.service';
import { PluginPagesService } from '../services/plugin-pages.service';
import { PluginRunnerService } from '../services/plugin-runner.service';
import { PluginScheduleService } from '../services/plugin-schedule.service';
import type {
  PluginStepOutcome,
  PluginStepsService,
} from '../services/plugin-steps.service';
import { PluginStoreService } from '../services/plugin-store.service';
import { pluginFiles } from './plugin-files';

export const MANAGER = 'manager-1';

/** The plugin tables on an in-memory database with the production schema generator. */
export async function pluginsDb() {
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [PluginInstall, PluginMessage, PluginPlaceState, PluginRecord],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
      schemaGenerator: mikroOrmConfig.schemaGenerator,
    }),
  );
  await orm.schema.update({ safe: true });
  return {
    orm,
    installs: new PluginInstallDao(orm.em),
    messages: new PluginMessageDao(orm.em),
    places: new PluginPlaceDao(orm.em),
    records: new PluginRecordDao(orm.em),
  };
}

/**
 * The plugin services over a real store, database and command runner, with the
 * agent step, the projects and the manager's chat as doubles the test sets.
 */
export async function pluginsWorld(root: string) {
  const dir = realpathSync(root);
  const db = await pluginsDb();
  const projects = new Map<
    string,
    { id: string; name: string; folder: string }
  >();
  const runs = new Map<string, { cwd: string; projectId: string | null }>();
  const manager = {
    runId: MANAGER as string | null,
    rows: [] as { runId: string; message: string; fields: unknown }[],
    said: [] as { text: string; saidAt: number; asked?: string }[],
    source: null as PluginMessagesSource | null,
  };
  const starts: {
    id: string;
    projectId: string;
    title: string;
    brief: string;
    failure: string | null;
    runId: string | null;
  }[] = [];
  const steps = {
    asked: [] as { step: string; records: readonly unknown[] }[],
    answer: async (_step: string): Promise<PluginStepOutcome> => ({
      data: { items: [] },
    }),
  };
  const commands: ManagedCommandOptions[] = [];
  const announced: PluginsChangedEvent[] = [];

  const events = new PluginEventBus();
  events.allChanges().subscribe((event) => announced.push(event));
  const store = new PluginStoreService(
    { pluginsDir: join(dir, 'plugins') },
    events,
  );
  const installs = new PluginInstallsService(
    store,
    db.installs,
    db.records,
    db.places,
    db.messages,
  );
  const projectDao = {
    getById: async (id: string) => projects.get(id) ?? null,
    isLive: async (id: string) => projects.has(id),
    listRefs: async () =>
      [...projects.values()].map((project) => ({ ...project, taskKey: null })),
  } as unknown as ProjectDao;
  const board = {
    ownedManagerRunId: async () => manager.runId,
    ownsManager: async (id: string) => id === manager.runId,
  } as unknown as CommandCenterService;
  const startsService = {
    startFromPlugin: async (
      input: Pick<(typeof starts)[number], 'projectId' | 'title' | 'brief'>,
      keep: (startId: string, tx: EntityManager) => Promise<void>,
    ) => {
      const id = `start-${starts.length + 1}`;
      await db.orm.em.fork().transactional((tx) => keep(id, tx));
      starts.push({ ...input, id, failure: null, runId: null });
    },
    threadStartState: async (id: string) => {
      const start = starts.find((entry) => entry.id === id)!;
      return {
        startId: id,
        state: start.failure !== null ? 'failed' : 'approved',
        runId: start.runId,
        failure: start.failure,
      };
    },
  } as unknown as CommandCenterStartsService;
  const writer = {
    info: async (runId: string, message: string, fields: unknown) => {
      manager.rows.push({ runId, message, fields });
      return true;
    },
  } as unknown as RunNoticeWriter;
  const messages = new PluginMessagesService(
    db.messages,
    db.places,
    installs,
    store,
    projectDao,
    board,
    {
      usePluginMessages: (source: PluginMessagesSource) => {
        manager.source = source;
      },
    } as unknown as CommandCenterChatService,
    startsService,
    writer,
    events,
  );
  messages.onModuleInit();
  const buttons = new PluginButtonRunService(
    db.orm.em,
    store,
    installs,
    db.records,
    db.places,
    {
      run: async ({
        step,
        records,
      }: Parameters<PluginStepsService['run']>[0]) => {
        steps.asked.push({ step: step.id, records });
        return steps.answer(step.id);
      },
    } as unknown as PluginStepsService,
    messages,
    events,
  );
  const runner = new PluginRunnerService(
    store,
    new ProcessRegistry(),
    {
      getById: async (id: string) => runs.get(id) ?? null,
    } as unknown as RunDao,
    {
      rootsOf: async (folders: Iterable<string>) =>
        new Map([...folders].map((folder) => [folder, folder])),
    } as unknown as ProjectRootsService,
    events,
    projectDao,
    new PluginPagesService(store),
    buttons,
    installs,
    db.records,
    db.places,
  );
  let respond: (
    options: ManagedCommandOptions,
  ) => Promise<ManagedCommandResult> = runManagedCommand;
  runner.useCommandRunner((options) => {
    commands.push(options);
    return respond(options);
  });
  const items = new PluginItemsService(
    messages,
    runner,
    startsService,
    board,
    {
      saidThisTurn: async () =>
        manager.said.map((words) => ({ asked: null, ...words })),
    } as unknown as AnswerForUserService,
    projectDao,
    writer,
  );

  return {
    dir,
    db,
    store,
    installs,
    messages,
    buttons,
    runner,
    items,
    events,
    projects,
    runs,
    manager,
    starts,
    steps,
    commands,
    announced,
    respondWith: (answer: typeof respond) => {
      respond = answer;
    },
    schedule: () =>
      new PluginScheduleService(
        store,
        installs,
        db.places,
        runner,
        buttons,
        events,
      ),
    /** A project with a folder of its own under the root. */
    project: (id: string, name = id): string => {
      const folder = join(dir, id);
      mkdirSync(folder, { recursive: true });
      projects.set(id, { id, name, folder });
      return folder;
    },
    /** Write a plugin and approve it. */
    approve: async (
      slug: string,
      manifest: Record<string, unknown>,
      files: Record<string, string> = {},
    ) =>
      store.write(
        slug,
        pluginFiles({ 'plugin.yaml': stringify(manifest), ...files }),
        { baseHash: (await store.get(slug))?.hash ?? null, approve: true },
      ),
    close: () => db.orm.close(true),
  };
}

export type PluginsWorld = Awaited<ReturnType<typeof pluginsWorld>>;
