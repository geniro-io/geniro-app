import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import { claudeToolCallMetric } from '../../agents/adapters/claude/utils/claude-mcp-tool-name.utils';
import { CodexAdapter } from '../../agents/adapters/codex/codex.adapter';
import { codexToolCallMetric } from '../../agents/adapters/codex/utils/codex-items.utils';
import { cursorToolCallMetric } from '../../agents/adapters/cursor-acp/utils/cursor-tool-metric.utils';
import type { ItemWire } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { Goal } from '../../runs/entity/goal.entity';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import type { AgentKind, ItemKind } from '../../runs/runs.types';
import { MetricLedgerDao } from '../dao/metric-ledger.dao';
import { UsageCounterDao } from '../dao/usage-counter.dao';
import { ToolCallEvent } from '../entity/tool-call-event.entity';
import { UsageActivity } from '../entity/usage-activity.entity';
import { UsageCounter } from '../entity/usage-counter.entity';
import { UsageCounterBackfill } from '../entity/usage-counter-backfill.entity';
import { UsageEvent } from '../entity/usage-event.entity';
import { UsageSubject } from '../entity/usage-subject.entity';
import { ThreadMetricsLedgerService } from '../services/thread-metrics-ledger.service';
import { ToolCallLogRetentionService } from '../services/tool-call-log-retention.service';
import { ToolUsageService } from '../services/tool-usage.service';
import { UsageAnalysisReconcileService } from '../services/usage-analysis-reconcile.service';
import { UsageCounterService } from '../services/usage-counter.service';
import { UsageCounterBackfillService } from '../services/usage-counter-backfill.service';
import { UsageObserverService } from '../services/usage-observer.service';
import { UsageOriginRecountService } from '../services/usage-origin-recount.service';
import { UsageRegistryService } from '../services/usage-registry.service';
import { UsageRunFactsService } from '../services/usage-run-facts.service';
import { USAGE_JOURNAL_PASSES } from '../stats.types';

/** Each CLI's own tool-name reading, as its adapter answers `toolCallMetric`. */
const METRICS: Record<
  AgentKind,
  (name: string, kind: string | null) => { tool: string; server: string | null }
> = {
  claude: claudeToolCallMetric,
  codex: codexToolCallMetric,
  'cursor-agent': cursorToolCallMetric,
  grok: (name) => ({ tool: name, server: null }),
};

/** The CLIs with a code mode of their own, asked as the daemon asks them. */
const CODE_MODE_ADAPTERS = {
  claude: new ClaudeAdapter(),
  codex: new CodexAdapter(),
} as const;

/**
 * The ledger service over an in-memory database, with helpers to feed it rows.
 * `analysisPass: 'pending'` leaves the analysis counter reconciliation to the
 * spec; by default it is done, so the observer counts analyses live.
 */
export async function metricLedgerDb(
  options: { analysisPass?: 'done' | 'pending' } = {},
) {
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [
        Run,
        Item,
        NodeState,
        Goal,
        Project,
        ToolCallEvent,
        UsageActivity,
        UsageCounter,
        UsageSubject,
        UsageCounterBackfill,
        UsageEvent,
      ],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
      schemaGenerator: mikroOrmConfig.schemaGenerator,
    }),
  );
  await orm.schema.update({ safe: true });
  const em = orm.em;
  const adapterOf = (kind: AgentKind) => ({
    toolCallMetric: (name: string, toolKind: string | null) =>
      METRICS[kind](name, toolKind),
    isCodeModeCall: (callId: string) =>
      (kind === 'claude' || kind === 'codex') &&
      CODE_MODE_ADAPTERS[kind].isCodeModeCall(callId),
  });
  const adapters = {
    for: adapterOf,
    all: () =>
      new Map(
        (Object.keys(METRICS) as AgentKind[]).map((kind) => [
          kind,
          adapterOf(kind),
        ]),
      ),
  } as unknown as AgentAdapterRegistry;
  const ledger = new MetricLedgerDao(em);
  const bus = new AgentEventBus();
  const runDao = new RunDao(em);
  const counterDao = new UsageCounterDao(em);
  const facts = new UsageRunFactsService(em, bus, runDao, new NodeStateDao(em));
  facts.onModuleInit();
  const counters = new UsageCounterService(counterDao);
  const registry = new UsageRegistryService(counterDao);
  const backfill = new UsageCounterBackfillService(em, counterDao, runDao);
  const recount = new UsageOriginRecountService(
    em,
    counterDao,
    runDao,
    adapters,
    backfill,
  );
  const service = new ThreadMetricsLedgerService(
    em,
    bus,
    new ItemDao(em),
    adapters,
    ledger,
    facts,
    counters,
    backfill,
  );
  if ((options.analysisPass ?? 'done') === 'done') {
    await counterDao.ensureBackfill(
      USAGE_JOURNAL_PASSES.analysisRuns,
      Date.now(),
    );
    await counterDao.finishBackfill(
      USAGE_JOURNAL_PASSES.analysisRuns,
      Date.now(),
    );
  }
  const reconcile = new UsageAnalysisReconcileService(
    em,
    counterDao,
    runDao,
    counters,
  );
  await reconcile.onModuleInit();
  const observer = new UsageObserverService(
    em,
    bus,
    adapters,
    facts,
    counters,
    registry,
    reconcile,
  );
  const toolUsage = new ToolUsageService(
    em,
    counterDao,
    counters,
    registry,
    backfill,
    recount,
    new ProjectDao(em),
  );
  const retention = new ToolCallLogRetentionService(
    counterDao,
    backfill,
    recount,
  );
  const seedRun = async (id: string, extra: Partial<Run> = {}) => {
    const fork = em.fork();
    fork.persist(
      Object.assign(new Run(), {
        id,
        status: 'running',
        createdAt: new Date('2026-11-01T09:00:00.000Z'),
        ...extra,
      } as Run),
    );
    await fork.flush();
  };
  const seedMember = async (
    runId: string,
    memberId: string,
    agent: AgentKind,
  ) => {
    const fork = em.fork();
    fork.persist(
      Object.assign(new NodeState(), {
        runId,
        memberId,
        status: 'completed',
        agentKind: agent,
      } as NodeState),
    );
    await fork.flush();
  };
  let next = 1;
  /** Write a row to `items` and hand it to the ledger as the bus would. */
  const row = async (
    runId: string,
    kind: ItemKind,
    payload: Record<string, unknown>,
    at: string,
    memberId: string | null = null,
    inCall: string | null = null,
    role: ItemWire['role'] = null,
  ): Promise<ItemWire> => {
    const seq = next++;
    const fork = em.fork();
    const entity = fork.create(Item, {
      runId,
      seq,
      kind,
      role,
      memberId,
      payload: JSON.stringify(payload),
      createdAt: new Date(at),
      inCall,
    } as Item);
    await fork.flush();
    return {
      id: entity.id,
      runId,
      memberId,
      seq,
      kind,
      role,
      payload,
      createdAt: at,
      inCall,
    };
  };
  const feed = async (
    runId: string,
    kind: ItemKind,
    payload: Record<string, unknown>,
    at: string,
    memberId: string | null = null,
    inCall: string | null = null,
    role: ItemWire['role'] = null,
  ): Promise<ItemWire> => {
    const item = await row(runId, kind, payload, at, memberId, inCall, role);
    await service.observe({ runId, item });
    await observer.observe({ runId, item });
    return item;
  };
  return {
    orm,
    em,
    bus,
    ledger,
    service,
    counterDao,
    counters,
    registry,
    backfill,
    recount,
    observer,
    reconcile,
    toolUsage,
    retention,
    runDao,
    adapters,
    seedRun,
    seedMember,
    row,
    feed,
  };
}
