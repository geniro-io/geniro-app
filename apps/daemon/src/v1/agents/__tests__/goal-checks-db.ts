import { realpathSync } from 'node:fs';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { vi } from 'vitest';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { Goal } from '../../runs/entity/goal.entity';
import { GoalCheck } from '../../runs/entity/goal-check.entity';
import { Run } from '../../runs/entity/run.entity';
import {
  type CodeStampReading,
  type GoalActor,
  type GoalCheckDraft,
  type GoalEventRow,
  type GoalsWriteOutcome,
  type HostWake,
  type RunGoal,
  type RunStatusEvent,
  SINGLE_AGENT_NODE,
} from '../chat.types';
import { GoalDao } from '../dao/goal.dao';
import { GoalCheckDao } from '../dao/goal-check.dao';
import { RunDao } from '../dao/run.dao';
import { ActionCommandRegistry } from '../services/action-command.registry';
import { ActionCommandService } from '../services/action-command.service';
import { AgentEventBus } from '../services/agent-events.bus';
import type { AgentSessionRegistry } from '../services/agent-session.registry';
import type { CodeStampService } from '../services/code-stamp.service';
import { GoalCheckService } from '../services/goal-check.service';
import { GoalProofService } from '../services/goal-proof.service';
import { GoalsService } from '../services/goals.service';
import { HostWakeBus } from '../services/host-wake.bus';
import { ProcessRegistry } from '../services/process-registry';
import type { ProfileIdentityService } from '../services/profile-identity.service';
import type { RunNamedPathsService } from '../services/run-named-paths.service';
import type { RunNoticeWriter } from '../services/run-notice.writer';
import { ScriptWaits } from '../services/script-waits.registry';

export const CHECK_AGENT = {
  kind: 'agent',
  memberId: SINGLE_AGENT_NODE,
  asker: { memberId: SINGLE_AGENT_NODE, conversationId: null, caller: '' },
} as const satisfies GoalActor;

export const CHECK_USER = { kind: 'user' } as const satisfies GoalActor;

/** The code of the folder as Electron main would read it: a test moves it by naming another. */
export class FakeCode {
  tree = 'tree-1';
  sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9001122334';
  unread: CodeStampReading['note'] = null;
  touched: string[] = [];
  reads = 0;

  async read(
    _runId: string,
    folder: string,
    touchedSince?: number,
  ): Promise<CodeStampReading> {
    this.reads += 1;
    return this.unread === null
      ? {
          stamp: {
            root: folder,
            sha: this.sha,
            tree: this.tree,
            branch: 'main',
            dirty: false,
          },
          note: null,
          touched: touchedSince === undefined ? [] : this.touched,
        }
      : { stamp: null, note: this.unread, touched: [] };
  }
}

export function okGoals(
  outcome: GoalsWriteOutcome,
): Extract<GoalsWriteOutcome, { status: 'ok' }> {
  if (outcome.status !== 'ok') {
    throw new Error(`${outcome.status}: ${outcome.reason}`);
  }
  return outcome;
}

/**
 * The goals with their checks, over an in-memory database: the commands really
 * run, only the code they run on is made up. `wakes` holds what an agent would
 * be woken with; `deliver` starts the turn of the newest one.
 */
export async function goalChecksDb(cwd: string) {
  const folder = realpathSync(cwd);
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [Goal, GoalCheck, Run],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
      schemaGenerator: mikroOrmConfig.schemaGenerator,
    }),
  );
  await orm.schema.update({ safe: true });
  const em: EntityManager = orm.em;
  const bus = new AgentEventBus();
  const announced: RunStatusEvent[] = [];
  bus.allStatuses().subscribe((event) => announced.push(event));
  const notes: GoalEventRow[] = [];
  const notices = {
    info: async (
      _runId: string,
      _message: string,
      extra: { goalEvent: GoalEventRow },
    ) => {
      notes.push(extra.goalEvent);
    },
  } as unknown as RunNoticeWriter;
  const code = new FakeCode();
  const runDao = new RunDao(em);
  const checkDao = new GoalCheckDao(em);
  const goals = new GoalsService(
    em,
    runDao,
    new GoalDao(em),
    bus,
    checkDao,
    notices,
  );
  const stamps = code as unknown as CodeStampService;
  const proofs = new GoalProofService(goals, stamps, bus);
  const processes = new ProcessRegistry();
  const registry = new ActionCommandRegistry();
  const waits = new ScriptWaits(bus);
  const wakeBus = new HostWakeBus();
  const wakes: HostWake[] = [];
  wakeBus.subscribe((wake) => wakes.push(wake));
  const owed: string[] = [];
  /** What the agent's CLI and mode say as a check is about to start. */
  const rules: { verdict: { kind: 'allow' } | { kind: 'card' } } = {
    verdict: { kind: 'allow' },
  };
  /** The folders the run's own calls name, so a worktree of its repository counts as its own. */
  const named: string[] = [];
  /** What happens while the run's history is being read for them. */
  const history: { reading: () => Promise<void> } = {
    reading: async () => undefined,
  };
  const makeChecks = (): GoalCheckService => {
    const service = new GoalCheckService(
      goals,
      proofs,
      stamps,
      new ActionCommandService(em, runDao, processes),
      registry,
      waits,
      wakeBus,
      {
        oweKeyNote: (_key: string, text: string) => {
          owed.push(text);
        },
      } as unknown as AgentSessionRegistry,
      checkDao,
      runDao,
      bus,
      {
        assertOwns: () => undefined,
        ownedIdsOf: async (ids: readonly string[]) => [...ids],
      } as unknown as ProfileIdentityService,
      em,
      {
        named: async (_runId: string, paths: readonly string[]) => {
          await history.reading();
          return { named: paths.filter((path) => named.includes(path)) };
        },
      } as unknown as RunNamedPathsService,
    );
    service.useRules({
      read: async (runId, ticket, namedByRun) => ({
        folder: await service.folderRefusal(runId, ticket, namedByRun),
        rules: { status: 'fulfilled', value: null },
        hooks: { status: 'fulfilled', value: [] },
        mode: 'auto',
        refusedByMode: false,
        live: true,
        granted: false,
      }),
      judge: async () => rules.verdict,
    });
    service.onModuleInit();
    return service;
  };
  const checks = makeChecks();
  const seedRun = async (
    id: string,
    extra: Partial<Run> = {},
  ): Promise<void> => {
    const fork = em.fork();
    fork.persist(
      Object.assign(new Run(), {
        id,
        status: 'running',
        cwd: folder,
        ...extra,
      } as Run),
    );
    await fork.flush();
  };
  const goal = async (runId: string, id: string): Promise<RunGoal> => {
    const found = (await goals.list(runId))?.find((entry) => entry.id === id);
    if (found === undefined) {
      throw new Error(`run ${runId} has no goal ${id}`);
    }
    return found;
  };
  const check = (
    command: string,
    extra: Partial<GoalCheckDraft> = {},
  ): GoalCheckDraft => ({
    command,
    folder,
    timeoutMinutes: 1,
    approved: true,
    ...extra,
  });
  /** The user's Run check, on the command their screen shows now. */
  const runForUser = async (
    runId: string,
    id: string,
  ): Promise<GoalsWriteOutcome> => {
    const shown = (await goal(runId, id)).check;
    if (shown === undefined) {
      throw new Error(`${id} has no check`);
    }
    return checks.runForUser(runId, id, shown);
  };
  /** The turn the newest standing wake opens. */
  const deliver = (): void => {
    const wake = wakes.at(-1);
    if (wake === undefined || wake.withdrawn?.() === true) {
      throw new Error('no wake stands');
    }
    wake.onStarted?.();
  };
  return {
    orm,
    em,
    folder,
    bus,
    announced,
    notes,
    code,
    runDao,
    checkDao,
    goals,
    proofs,
    processes,
    registry,
    waits,
    wakeBus,
    wakes,
    owed,
    rules,
    named,
    history,
    checks,
    makeChecks,
    seedRun,
    goal,
    check,
    runForUser,
    deliver,
  };
}

/**
 * A run with one check whose process is really running and one queued behind it,
 * the agent waiting on both, beside a command of the user's own (`usersOwn`).
 */
export async function runningGoalCheck(runId: string, cwd: string) {
  const db = await goalChecksDb(cwd);
  await db.seedRun(runId);
  okGoals(
    await db.goals.add(
      runId,
      CHECK_AGENT,
      ['sleep 30', 'true'].map((command) => ({
        text: command,
        source: 'agent' as const,
        check: db.check(command),
      })),
    ),
  );
  for (const id of ['g1', 'g2']) {
    await db.checks.complete(runId, CHECK_AGENT, id, 'done', 0);
  }
  const usersOwn = db.registry.start(runId);
  await vi.waitFor(() => {
    if (db.processes.activeKeys().length !== 1) {
      throw new Error('the check has not started');
    }
  });
  return {
    db,
    /** Whether the check's process is still there. */
    processRuns: () => db.processes.activeKeys().length > 0,
    usersOwn: usersOwn.signal,
    attempts: async () =>
      (await db.goals.list(runId))!.map(({ check }) => [
        check?.activity,
        check?.lastAttempt,
      ]),
    close: async () => {
      usersOwn.release();
      db.checks.stopRun(runId);
      await db.registry.settled(runId, 5_000);
      await db.goals.deliverChecks(runId, new Set());
      await db.orm.close(true);
    },
  };
}
