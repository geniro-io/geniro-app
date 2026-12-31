import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { tempDir } from '../../agents/__tests__/temp-dir';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import { CodexAdapter } from '../../agents/adapters/codex/codex.adapter';
import { ItemDao } from '../../agents/dao/item.dao';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { PullRequestFollowDao } from '../../agents/dao/pull-request-follow.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AccountConnections } from '../../agents/services/account-connections.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ApprovalRegistry } from '../../agents/services/approval-registry';
import { CodeAccountService } from '../../agents/services/code-account.service';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type { NotifyBroker } from '../../agents/services/notify.broker';
import { PullRequestNewsService } from '../../agents/services/pull-request-news.service';
import { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import { KnowledgeDocumentDao } from '../../knowledge/dao/knowledge-document.dao';
import { KnowledgeRevisionDao } from '../../knowledge/dao/knowledge-revision.dao';
import { KnowledgeAddress } from '../../knowledge/entity/knowledge-address.entity';
import { KnowledgeDocument } from '../../knowledge/entity/knowledge-document.entity';
import { KnowledgeRevision } from '../../knowledge/entity/knowledge-revision.entity';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { KnowledgeEventBus } from '../../knowledge/services/knowledge-events.bus';
import { KnowledgeReturns } from '../../knowledge/services/knowledge-returns.service';
import { KnowledgeTextIndexService } from '../../knowledge/services/knowledge-text-index.service';
import type {
  SyncedMachine,
  SyncedPart,
} from '../../machines/adapters/synced-part';
import { RunHomes } from '../../machines/services/run-homes.registry';
import { registryOf } from '../../mcp-registry/__tests__/registry-of';
import { MemoryDao } from '../../memory/dao/memory.dao';
import { MemoryMarkDao } from '../../memory/dao/memory-mark.dao';
import { MemoryReviewFindingDao } from '../../memory/dao/memory-review-finding.dao';
import { MemoryUsageDao } from '../../memory/dao/memory-usage.dao';
import { Memory } from '../../memory/entity/memory.entity';
import { MemoryHandleBlock } from '../../memory/entity/memory-handle-block.entity';
import { MemoryMark } from '../../memory/entity/memory-mark.entity';
import { MemoryReviewFinding } from '../../memory/entity/memory-review-finding.entity';
import { MemoryUsageDay } from '../../memory/entity/memory-usage-day.entity';
import {
  DEFAULT_MEMORY_CONFIG,
  type MemoryActor,
} from '../../memory/memory.types';
import { MemoryService } from '../../memory/services/memory.service';
import { MemoryEventBus } from '../../memory/services/memory-events.bus';
import { MemoryFindingsService } from '../../memory/services/memory-findings.service';
import { MemoryMarksService } from '../../memory/services/memory-marks.service';
import { MemoryReturns } from '../../memory/services/memory-returns.service';
import { MemoryTextIndexService } from '../../memory/services/memory-text-index.service';
import { MemoryUsageService } from '../../memory/services/memory-usage.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import type { ShareService } from '../../shares/services/share.service';
import { SuggestedRepliesConfigService } from '../../suggested-replies/services/suggested-replies-config.service';
import { TaskDao } from '../../tasks/dao/task.dao';
import { Task } from '../../tasks/entity/task.entity';
import { MachineReturn } from '../entity/machine-return.entity';
import { AccountRulesPart } from '../parts/account-rules.part';
import { AppSettingsPart } from '../parts/app-settings.part';
import { KnowledgePart } from '../parts/knowledge.part';
import { McpServersPart } from '../parts/mcp-servers.part';
import { MemoryPart } from '../parts/memory.part';
import { HomeStores } from '../services/home-stores.service';
import { SettledReturns } from '../services/settled-returns.service';

export const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950e';
export const OTHER_PROJECT = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

/** One Geniro with its memory and its knowledge, as the app boots them. */
/** Whether agents may share pages here, as `ShareService` says it. */
function shareSwitch() {
  const heard = new Set<() => void>();
  let on = false;
  let homeOf: (runId: string) => boolean | null = () => null;
  return {
    agentsMayShare: (runId?: string) =>
      (runId === undefined ? null : homeOf(runId)) ?? on,
    useHomes: (next: typeof homeOf) => {
      homeOf = next;
    },
    onConfig: (listener: () => void) => {
      heard.add(listener);
      return () => heard.delete(listener);
    },
    set: (next: boolean) => {
      on = next;
      heard.forEach((listener) => listener());
    },
  };
}

export async function geniro(projects = [PROJECT, OTHER_PROJECT]) {
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [
        Memory,
        MemoryMark,
        MemoryUsageDay,
        MemoryHandleBlock,
        MemoryReviewFinding,
        KnowledgeDocument,
        KnowledgeRevision,
        KnowledgeAddress,
        Run,
        Item,
        NodeState,
        Task,
        Project,
        MachineReturn,
      ],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
      schemaGenerator: mikroOrmConfig.schemaGenerator,
    }),
  );
  await orm.schema.update({ safe: true });
  const em = orm.em;
  await new MemoryTextIndexService(new MemoryDao(em)).ensure();
  await new KnowledgeTextIndexService(new KnowledgeDocumentDao(em)).ensure();
  for (const id of projects) {
    await em
      .fork()
      .insert(
        Project,
        Object.assign(new Project(), { id, name: id, folder: `/${id}` }),
      );
  }
  const scope = new ProjectScopeService(
    em,
    new TaskDao(em),
    new ProjectDao(em),
    { rootsOf: async () => new Map() } as unknown as ProjectRootsService,
  );
  const memoryEvents = new MemoryEventBus();
  const knowledgeEvents = new KnowledgeEventBus();
  const marks = new MemoryMarksService(
    new MemoryMarkDao(em),
    new MemoryUsageDao(em),
    new RunDao(em),
    new ItemDao(em),
  );
  const memory = new MemoryService(
    em,
    new MemoryDao(em),
    new RunDao(em),
    new NodeStateDao(em),
    new ProjectDao(em),
    scope,
    memoryEvents,
    new MemoryUsageService(new MemoryUsageDao(em)),
    new MemoryReviewFindingDao(em),
    marks,
  );
  memory.setConfig(DEFAULT_MEMORY_CONFIG);
  const knowledge = new KnowledgeService(
    em,
    new KnowledgeDocumentDao(em),
    new KnowledgeRevisionDao(em),
    new ProjectDao(em),
    scope,
    memory,
    knowledgeEvents,
  );
  knowledge.setConfig({ enabled: true, agentWrites: 'direct' });
  const homes = new RunHomes(em);
  const appSettings = new AppSettingsSnapshotService();
  const tools = new GeniroToolsModeService();
  const suggestions = new SuggestedRepliesConfigService();
  const pullRequests = new PullRequestNewsService(
    em,
    new PullRequestFollowDao(em),
    new RunDao(em),
    new AgentEventBus(),
    {} as NotifyBroker,
    { onAnswered: () => undefined } as unknown as ApprovalRegistry,
  );
  const connections = new AccountConnections(
    new AgentAdapterRegistry([new ClaudeAdapter(), new CodexAdapter()]),
    { file: join(tempDir('connections-'), 'off.json') },
  );
  const codeAccounts = new CodeAccountService(
    em,
    new RunDao(em),
    scope,
    new PullRequestFollowDao(em),
  );
  /** What is chosen on this Geniro: the default, then by project. */
  const github = {
    default: null as string | null,
    projects: {} as Record<string, string>,
  };
  codeAccounts.use({
    chosenFor: async (id) => github.projects[id ?? ''] ?? github.default,
    anyChosen: async () =>
      github.default !== null || Object.keys(github.projects).length > 0,
    prepare: async (login) => ({ login, folder: `/${login}`, problem: null }),
  });
  const projectEvents = new ProjectEventBus();
  const sharing = shareSwitch();
  const stores = new HomeStores(
    em,
    homes,
    memory,
    knowledge,
    appSettings,
    tools,
    connections,
    codeAccounts,
    suggestions,
    tempDir('homes-'),
  );
  await stores.load();
  const mcp = registryOf(homes, projects, new RunDao(em));
  return {
    em,
    memory,
    knowledge,
    homes,
    stores,
    appSettings,
    tools,
    suggestions,
    connections,
    codeAccounts,
    github,
    projectEvents,
    sharing,
    pullRequests,
    appSettingsPart: new AppSettingsPart(
      stores,
      appSettings,
      tools,
      sharing as unknown as ShareService,
      suggestions,
      pullRequests,
    ),
    accountRulesPart: new AccountRulesPart(
      stores,
      connections,
      codeAccounts,
      projectEvents,
    ),
    findings: new MemoryFindingsService(
      em,
      new MemoryDao(em),
      new MemoryReviewFindingDao(em),
      memoryEvents,
    ),
    memoryPart: new MemoryPart(
      stores,
      memory,
      new MemoryReturns(
        em,
        new MemoryDao(em),
        new MemoryReviewFindingDao(em),
        marks,
        memory,
        memoryEvents,
      ),
      memoryEvents,
      new SettledReturns(em),
    ),
    knowledgePart: new KnowledgePart(
      stores,
      knowledge,
      new KnowledgeReturns(
        em,
        new KnowledgeDocumentDao(em),
        new KnowledgeRevisionDao(em),
        knowledge,
      ),
      knowledgeEvents,
      new SettledReturns(em),
    ),
    mcp,
    mcpPart: new McpServersPart(stores, mcp.travel),
    close: async () => {
      mcp.close();
      await stores.onModuleDestroy();
      await orm.close(true);
    },
  };
}
export type Geniro = Awaited<ReturnType<typeof geniro>>;

export const MACHINE: SyncedMachine = {
  id: 'dev-server',
  geniroId: randomUUID(),
  name: 'Dev server',
  projects: [{ id: PROJECT, name: 'Shop' }],
  teams: [],
  known: { projectIds: [PROJECT], teams: [] },
  chats: 1,
};

/** What passes between the two, as JSON does. */
const passed = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** One look of a Mac at the server, in its steps: `give` may be left out, as when its answer is lost. */
export async function look<There, Given>(
  mac: SyncedPart<There, Given>,
  server: SyncedPart<There, Given>,
  home: string,
  machine: SyncedMachine = MACHINE,
) {
  const there = mac.thereSchema.parse(passed(await server.read(home)));
  const { gives } = await mac.answer(there, machine);
  return {
    gives,
    give: async () => {
      for (const given of gives) {
        await server.take(home, server.givenSchema.parse(passed(given)));
      }
    },
  };
}

/** Until neither has anything new for the other. */
export async function inStep<There, Given>(
  mac: SyncedPart<There, Given>,
  server: SyncedPart<There, Given>,
  home: string,
  machine: SyncedMachine = MACHINE,
): Promise<number> {
  for (let looks = 0; looks < 5; looks += 1) {
    const { gives, give } = await look(mac, server, home, machine);
    if (gives.length === 0) {
      return looks;
    }
    await give();
  }
  throw new Error('the two never agree');
}

/** A chat of the Mac `home` on the server, as its row there says it. */
export async function chatThere(
  server: Geniro,
  home: string,
  projectId: string | null = PROJECT,
): Promise<string> {
  const id = randomUUID();
  await server.stores.open(home);
  server.homes.add(id, { geniroId: home, projectId });
  await server.em.fork().insert(
    Run,
    Object.assign(new Run(), {
      id,
      status: 'running',
      cwd: '/srv/shop',
      agentKind: 'claude',
      model: 'opus',
      home: JSON.stringify({ geniroId: home, projectId }),
    }),
  );
  return id;
}

export const agentOf = (runId: string): MemoryActor => ({
  kind: 'agent',
  runId,
  agentKind: 'claude',
  model: 'opus',
});
