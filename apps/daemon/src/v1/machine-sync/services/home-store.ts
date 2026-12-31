import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { z } from 'zod';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { ItemDao } from '../../agents/dao/item.dao';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { RunDao } from '../../agents/dao/run.dao';
import {
  type HomeAppSettings,
  HomeAppSettingsSchema,
} from '../../app-settings/app-settings.types';
import { KnowledgeDocumentDao } from '../../knowledge/dao/knowledge-document.dao';
import { KnowledgeRevisionDao } from '../../knowledge/dao/knowledge-revision.dao';
import { KnowledgeAddress } from '../../knowledge/entity/knowledge-address.entity';
import { KnowledgeDocument } from '../../knowledge/entity/knowledge-document.entity';
import { KnowledgeRevision } from '../../knowledge/entity/knowledge-revision.entity';
import { KnowledgeConfigSchema } from '../../knowledge/knowledge.types';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { KnowledgeEventBus } from '../../knowledge/services/knowledge-events.bus';
import { KnowledgeTextIndexService } from '../../knowledge/services/knowledge-text-index.service';
import { GivenFact, GivenRow } from '../../machines/given-row';
import { MemoryDao } from '../../memory/dao/memory.dao';
import { MemoryMarkDao } from '../../memory/dao/memory-mark.dao';
import { MemoryReviewFindingDao } from '../../memory/dao/memory-review-finding.dao';
import { MemoryUsageDao } from '../../memory/dao/memory-usage.dao';
import { Memory } from '../../memory/entity/memory.entity';
import { MemoryHandleBlock } from '../../memory/entity/memory-handle-block.entity';
import { MemoryMark } from '../../memory/entity/memory-mark.entity';
import { MemoryReviewFinding } from '../../memory/entity/memory-review-finding.entity';
import { MemoryUsageDay } from '../../memory/entity/memory-usage-day.entity';
import { MemoryConfigSchema } from '../../memory/memory.types';
import { MemoryService } from '../../memory/services/memory.service';
import { MemoryEventBus } from '../../memory/services/memory-events.bus';
import { MemoryMarksService } from '../../memory/services/memory-marks.service';
import { MemoryTextIndexService } from '../../memory/services/memory-text-index.service';
import { MemoryUsageService } from '../../memory/services/memory-usage.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { TaskDao } from '../../tasks/dao/task.dao';
import { HomeScope } from './home-scope';

/** Facts of a store: that Mac's settings, as JSON. */
export const MEMORY_SETTINGS = 'memory-settings';
export const KNOWLEDGE_SETTINGS = 'knowledge-settings';
export const APP_SETTINGS = 'app-settings';
export const ACCOUNT_RULES = 'account-rules';

export const HomeAccountRulesSchema = z.object({
  connectionsOff: z
    .record(
      z.string(),
      z.object({ all: z.boolean(), names: z.array(z.string()) }),
    )
    .describe(
      'By agent app, the connections of its account that are off for every agent',
    ),
  githubAccounts: z
    .object({
      default: z.string().nullable(),
      projects: z.record(z.string(), z.string()),
    })
    .nullable()
    .describe(
      'The GitHub account chosen for every project, and for those of this machine’s chats that have their own; null when the choice cannot be read',
    ),
});
export type HomeAccountRules = z.infer<typeof HomeAccountRulesSchema>;

/** The highest of that Mac's handles given to an entry here, though the entry may be gone. */
export const HANDLES_THROUGH = 'memory-handles-through';

/** What is left of the handles that Mac put aside for this machine, and how far they were given out: each is given once. */
export async function handlesOf(
  em: EntityManager,
): Promise<{ through: number; free: number[] }> {
  const [blocks, rows, fact] = await Promise.all([
    em.find(MemoryHandleBlock, {}, { orderBy: { first: 'asc' } }),
    em.find(Memory, {}, { fields: ['handle'], filters: false }),
    em.findOne(GivenFact, { name: HANDLES_THROUGH }, { refresh: true }),
  ]);
  const own = rows
    .map(({ handle }) => handle)
    .filter((handle) =>
      blocks.some(({ first, last }) => handle >= first && handle <= last),
    );
  const through = own.reduce(
    (highest, handle) => Math.max(highest, handle),
    Number(fact?.value ?? 0),
  );
  return {
    through,
    free: blocks.flatMap(({ first, last }) =>
      Array.from({ length: last - first + 1 }, (_, at) => first + at).filter(
        (handle) => handle > through,
      ),
    ),
  };
}

/** Gives entries the handles their Mac put aside for this machine, and no others. */
class HomeMemoryDao extends MemoryDao {
  override async newHandles(em: EntityManager): Promise<() => number> {
    const { free } = await handlesOf(em);
    return () => {
      const handle = free.shift();
      if (handle === undefined) {
        throw new Error(
          'the Mac this chat is of has to be open before more can be saved here',
        );
      }
      return handle;
    };
  }
}

/**
 * The memory and the knowledge one Mac shares with its chats on this machine:
 * a database of its own under the same services, so handles, numbers and
 * places are that Mac's and never meet another's or this machine's own.
 */
export class HomeStore {
  /** Null until that Mac gave them. */
  app: HomeAppSettings | null = null;
  /** Null until that Mac gave them. */
  accountRules: HomeAccountRules | null = null;

  private constructor(
    private readonly em: EntityManager,
    /** Ends the connection to the file. */
    readonly close: () => Promise<void>,
    readonly memory: MemoryService,
    readonly knowledge: KnowledgeService,
  ) {}

  /** `main` is this Geniro's own database, where the runs are. */
  static async open(
    path: string,
    name: string,
    main: EntityManager,
    changed: () => void,
  ): Promise<HomeStore> {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        contextName: name,
        dbName: path,
        entities: [
          Memory,
          MemoryMark,
          MemoryUsageDay,
          MemoryHandleBlock,
          MemoryReviewFinding,
          KnowledgeDocument,
          KnowledgeRevision,
          KnowledgeAddress,
          Project,
          GivenRow,
          GivenFact,
        ],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
        schemaGenerator: mikroOrmConfig.schemaGenerator,
      }),
    );
    await orm.schema.update({ safe: true });
    const em = orm.em;
    const memories = new HomeMemoryDao(em);
    const documents = new KnowledgeDocumentDao(em);
    await new MemoryTextIndexService(memories).ensure();
    await new KnowledgeTextIndexService(documents).ensure();
    const runs = new RunDao(main);
    const projects = new ProjectDao(em);
    const usage = new MemoryUsageDao(em);
    const scope = new HomeScope(
      em,
      new TaskDao(main),
      projects,
      NO_ROOTS as ProjectRootsService,
    );
    const said = new MemoryEventBus();
    const told = new KnowledgeEventBus();
    said.allChanges().subscribe(changed);
    told.allChanges().subscribe(changed);
    const memory = new MemoryService(
      em,
      memories,
      runs,
      new NodeStateDao(main),
      projects,
      scope,
      said,
      new MemoryUsageService(usage),
      new MemoryReviewFindingDao(em),
      new MemoryMarksService(
        new MemoryMarkDao(em),
        usage,
        runs,
        new ItemDao(main),
      ),
    );
    const store = new HomeStore(
      em,
      () => orm.close(true),
      memory,
      new KnowledgeService(
        em,
        documents,
        new KnowledgeRevisionDao(em),
        projects,
        scope,
        memory,
        told,
      ),
    );
    await store.takeSettings();
    return store;
  }

  /** That Mac's own switches, as it last gave them: until then nothing here is on. */
  private async takeSettings(): Promise<void> {
    const [memory, knowledge, app, accountRules] = await Promise.all([
      this.fact(MEMORY_SETTINGS),
      this.fact(KNOWLEDGE_SETTINGS),
      this.fact(APP_SETTINGS),
      this.fact(ACCOUNT_RULES),
    ]);
    if (accountRules !== null) {
      this.accountRules = HomeAccountRulesSchema.parse(
        JSON.parse(accountRules),
      );
    }
    if (app !== null) {
      this.app = HomeAppSettingsSchema.parse(JSON.parse(app));
    }
    if (memory !== null) {
      this.memory.setConfig(MemoryConfigSchema.parse(JSON.parse(memory)));
    }
    if (knowledge !== null) {
      this.knowledge.setConfig(
        KnowledgeConfigSchema.parse(JSON.parse(knowledge)),
      );
    }
  }

  fork(): EntityManager {
    return this.em.fork();
  }

  async fact(name: string): Promise<string | null> {
    return (await this.fork().findOne(GivenFact, { name }))?.value ?? null;
  }

  /** The projects of that Mac its chats here are of: a write names no other. */
  async setProjects(
    projects: readonly { id: string; name: string }[],
    em: EntityManager,
  ): Promise<void> {
    await em.nativeDelete(Project, {});
    for (const { id, name } of projects) {
      await em.insert(
        Project,
        Object.assign(new Project(), { id, name, folder: id }),
      );
    }
  }

  async setFact(name: string, value: string, em = this.fork()): Promise<void> {
    await em.upsert(GivenFact, { name, value });
  }
}

/** The files of a store: SQLite's own beside it go too. */
export async function eraseStore(path: string): Promise<void> {
  for (const end of ['', '-wal', '-shm', '-journal']) {
    await rm(`${path}${end}`, { force: true });
  }
}

/** A home's places come from its Mac; no folder here says anything of them. */
const NO_ROOTS: Pick<ProjectRootsService, 'rootsOf'> = {
  rootsOf: () => Promise.resolve(new Map()),
};
